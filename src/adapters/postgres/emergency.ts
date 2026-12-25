import type { Ring } from "../../domain/alarm";
import type { StaffScope } from "../../domain/deskRights";
import type { EmergencyKind, VictimAnswer } from "../../domain/emergency";
import { ONE_TAP } from "../../domain/emergency";
import type { OfflineMark } from "../../domain/offline";
import { type StrikeSubject, strikeSubject } from "../../domain/strikes";
import { DAY_MS } from "../../domain/time";
import { atomically, type Database, empty, holds, inTurn, type Query, row, rows, sql } from "../../platform/database";
import { RANG_AT, RINGING, RINGS_FOR_LESS, regionCondition } from "./deskShared";
import { insertReport, type NewReport } from "./send";
import { SENDER, sentBy } from "./triage";

// The taps one waits for. A report kept on a phone and sent late rings at no desk, and one whose time cannot be told may
// be days old: neither stands in the way of an emergency now. One of no known time waits for the others like it, and a
// late one for all.
const waitsFor = (mark: OfflineMark | null): Query => {
  if (mark?.late) return empty;
  const untimed = mark?.savedAt === null ? empty : sql` or (o.kept and o.saved_at is null)`;
  return sql` and not exists (select 1 from offline_send o
    where o.ticket_number = r.ticket_number and (o.late${untimed}))`;
};

// When this phone, whatever number is typed on it, or this signed-in number last raised an alarm by one tap.
export async function lastOneTap(
  db: Database,
  sender: StrikeSubject,
  mark: OfflineMark | null,
): Promise<number | null> {
  const found = (await row<{ at: string | null }>(
    db,
    sql`select max(sent_at) as at from report r
      where ${sentBy(sender)} and emergency = 'oneTap'${waitsFor(mark)}`,
  )) as { at: string | null };
  return found.at === null ? null : Date.parse(found.at);
}

// When this number did on this phone in the last day, oldest first. Anybody can type a number, so taps under it on
// another phone never use up its own.
export async function oneTapsOfDay(
  db: Database,
  numberKey: string,
  ownerSlot: string,
  nowMs: number,
  mark: OfflineMark | null,
): Promise<number[]> {
  const found = await rows<{ sent_at: string }>(
    db,
    sql`select sent_at from report r where number_key = ${numberKey} and owner_slot = ${ownerSlot}
      and emergency = 'oneTap' and sent_at > ${new Date(nowMs - DAY_MS)}${waitsFor(mark)} order by sent_at`,
  );
  return found.map((one) => Date.parse(one.sent_at));
}

// The report, with a draft row that is already ended: one tap has no conversation to keep. False
// when another tap of this phone got in first, or its id from the phone is taken.
export async function sendOneTap(
  db: Database,
  report: NewReport,
  profileId: string,
  // Its id from the phone, so a send repeated gives the same ticket; with what the desk is told of a
  // report kept there with no signal.
  offline: { readonly clientId: string; readonly mark: OfflineMark | null } | null = null,
): Promise<boolean> {
  const since = new Date(report.sentAt.getTime() - ONE_TAP.deviceEveryMs);
  const mark = offline?.mark ?? null;
  const sender = strikeSubject(report);
  const done = await atomically(db, [
    inTurn(`one tap ${sender.key}`),
    holds(sql`not exists (select 1 from report r
      where ${sentBy(sender)} and emergency = 'oneTap' and sent_at > ${since}${waitsFor(mark)})`),
    sql`insert into report_draft (id, reporter_id, profile_id, owner_slot, state, village_code, created_at,
        last_acted_at, ended_at, end_reason)
      values (${report.draftId}, ${report.reporterId}, ${profileId}, ${report.ownerSlot}, 'sent',
        ${report.villageCode}, ${report.sentAt}, ${report.sentAt}, ${report.sentAt}, 'sent')`,
    ...insertReport(report),
    ...(offline === null
      ? []
      : [
          sql`insert into offline_send (client_id, ticket_number, at, kept, saved_at, late)
            values (${offline.clientId}, ${report.ticketNumber}, ${report.sentAt}, ${mark !== null},
              ${mark?.savedAt == null ? null : new Date(mark.savedAt)}, ${mark?.late ?? false})`,
        ]),
  ]);
  return done !== null;
}

export type OpenEmergency = {
  readonly ticketNumber: string;
  readonly kind: EmergencyKind | null;
  readonly victims: VictimAnswer | null;
  // Why it rings; null for an emergency, which rings by itself.
  readonly alarm: Ring | null;
  readonly hazardType: string;
  readonly villageCode: string;
  readonly villageName: string;
  readonly regencyName: string;
  // The report, or the news that rings.
  readonly sentAt: Date;
};

// What rings and nobody has opened yet, a life at risk first, then landslides that ring for less, the newest first of
// each: one place for each sender, up to the limit, and how many ring in all.
export async function openEmergencies(
  db: Database,
  scope: StaffScope,
  limit: number,
): Promise<{ readonly open: OpenEmergency[]; readonly total: number; readonly lesser: number }> {
  const found = await rows<{
    ticket_number: string;
    emergency: EmergencyKind | null;
    emergency_victims: VictimAnswer | null;
    alarm: Ring | null;
    hazard_type: string;
    village_code: string;
    village_name: string;
    regency_name: string;
    rang_at: string;
    total: number;
    lesser: number;
  }>(
    db,
    sql`with ringing as (
        select r.id, r.ticket_number, r.emergency, r.emergency_victims, r.hazard_type, r.village_code,
          case when r.news_alarm_at is null then r.alarm else 'news' end as alarm,
          ${RANG_AT} as rang_at, ${RINGS_FOR_LESS} as for_less, ${SENDER} as sender
        from report r join ticket t on t.report_id = r.id
        where not t.doubted and ${RINGING}${regionCondition(scope)}
      ), placed as (
        select *, count(*) over () as total, count(*) filter (where for_less) over () as lesser,
          row_number() over (partition by sender order by for_less, rang_at desc, ticket_number desc) as place
        from ringing
      ), taken as (
        select *, row_number() over (partition by village_code order by for_less, rang_at desc, ticket_number desc) as turn
        from placed where place = 1
      ), shown as (
        select * from taken order by for_less, turn, rang_at desc, ticket_number desc limit ${limit}
      )
      select p.*, (v.fields #>> '{place,value,villageName}') as village_name,
        (v.fields #>> '{place,value,regencyName}') as regency_name
      from shown p join report_version v on v.report_id = p.id and v.version = 1
      order by p.for_less, p.rang_at desc, p.ticket_number desc`,
  );
  return {
    open: found.map((one) => ({
      ticketNumber: one.ticket_number,
      kind: one.emergency,
      victims: one.emergency_victims,
      alarm: one.alarm,
      hazardType: one.hazard_type,
      villageCode: one.village_code,
      villageName: one.village_name,
      regencyName: one.regency_name,
      sentAt: new Date(one.rang_at),
    })),
    total: found[0]?.total ?? 0,
    lesser: found[0]?.lesser ?? 0,
  };
}

// A report sent before under this id made on the phone, with the draft its photos go under, whose
// number and phone it is, and when that phone saved it; or null.
export type OfflineTicket = {
  readonly ticketNumber: string;
  readonly reportId: string;
  readonly villageCode: string;
  readonly draftId: string;
  readonly numberKey: string;
  readonly ownerSlot: string;
  readonly savedAt: number | null;
};

export const offlineTicket = async (db: Database, clientId: string): Promise<OfflineTicket | null> => {
  const found = await row<{
    ticket_number: string;
    report_id: string;
    village_code: string;
    draft_id: string;
    number_key: string;
    owner_slot: string;
    saved_at: string | null;
  }>(
    db,
    sql`select o.ticket_number, o.saved_at, r.id as report_id, r.village_code, r.draft_id, r.number_key, d.owner_slot
      from offline_send o join report r on r.ticket_number = o.ticket_number
        join report_draft d on d.id = r.draft_id
      where o.client_id = ${clientId}`,
  );
  return found === null
    ? null
    : {
        ticketNumber: found.ticket_number,
        reportId: found.report_id,
        villageCode: found.village_code,
        draftId: found.draft_id,
        numberKey: found.number_key,
        ownerSlot: found.owner_slot,
        savedAt: found.saved_at === null ? null : Date.parse(found.saved_at),
      };
};
