import type { Ring } from "../../domain/alarm";
import type { StaffScope } from "../../domain/deskRights";
import type { EmergencyKind, VictimAnswer } from "../../domain/emergency";
import { ONE_TAP } from "../../domain/emergency";
import type { OfflineMark } from "../../domain/offline";
import { type StrikeSubject, strikeSubject } from "../../domain/strikes";
import { DAY_MS } from "../../domain/time";
import { atomically, type Database, empty, holds, inTurn, type Query, row, rows, sql } from "../../platform/database";
import { regionCondition } from "./deskShared";
import { insertReport, type NewReport } from "./send";
import { sentBy } from "./triage";

// The taps one waits for. A report kept on a phone and sent late rings at no desk, so it never stands in the way of an
// emergency now: only another late one waits for it.
const waitsFor = (late: boolean): Query =>
  late ? empty : sql` and not exists (select 1 from offline_send o where o.ticket_number = r.ticket_number and o.late)`;

// When this phone, whatever number is typed on it, or this signed-in number last raised an alarm by one tap.
export async function lastOneTap(db: Database, sender: StrikeSubject, late: boolean): Promise<number | null> {
  const found = (await row<{ at: string | null }>(
    db,
    sql`select max(sent_at) as at from report r
      where ${sentBy(sender)} and emergency = 'oneTap'${waitsFor(late)}`,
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
  late: boolean,
): Promise<number[]> {
  const found = await rows<{ sent_at: string }>(
    db,
    sql`select sent_at from report r where number_key = ${numberKey} and owner_slot = ${ownerSlot}
      and emergency = 'oneTap' and sent_at > ${new Date(nowMs - DAY_MS)}${waitsFor(late)} order by sent_at`,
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
  const late = offline?.mark?.late ?? false;
  const sender = strikeSubject(report);
  const done = await atomically(db, [
    inTurn(`one tap ${sender.key}`),
    holds(sql`not exists (select 1 from report r
      where ${sentBy(sender)} and emergency = 'oneTap' and sent_at > ${since}${waitsFor(late)})`),
    sql`insert into report_draft (id, reporter_id, profile_id, owner_slot, state, village_code, created_at,
        last_acted_at, ended_at, end_reason)
      values (${report.draftId}, ${report.reporterId}, ${profileId}, ${report.ownerSlot}, 'sent',
        ${report.villageCode}, ${report.sentAt}, ${report.sentAt}, ${report.sentAt}, 'sent')`,
    ...insertReport(report),
    ...(offline === null
      ? []
      : [
          sql`insert into offline_send (client_id, ticket_number, at, kept, saved_at, late)
            values (${offline.clientId}, ${report.ticketNumber}, ${report.sentAt}, ${offline.mark !== null},
              ${offline.mark?.savedAt == null ? null : new Date(offline.mark.savedAt)}, ${late})`,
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

// What rings and nobody has opened yet: news of a life at risk on any report, emergencies and reports of a life at
// risk, then landslides that ring for less, the newest first of each.
export async function openEmergencies(db: Database, scope: StaffScope, limit: number): Promise<OpenEmergency[]> {
  const found = await rows<{
    ticket_number: string;
    emergency: EmergencyKind | null;
    emergency_victims: VictimAnswer | null;
    alarm: Ring | null;
    hazard_type: string;
    village_code: string;
    village_name: string;
    regency_name: string;
    sent_at: string;
  }>(
    db,
    sql`select r.ticket_number, r.emergency, r.emergency_victims, r.hazard_type, r.village_code,
        case when r.news_alarm_at is null then r.alarm else 'news' end as alarm,
        coalesce(r.news_alarm_at, r.sent_at) as sent_at,
        (v.fields #>> '{place,value,villageName}') as village_name,
        (v.fields #>> '{place,value,regencyName}') as regency_name
      from report r
      join ticket t on t.report_id = r.id
      join report_version v on v.report_id = r.id and v.version = 1
      where not t.doubted${regionCondition(scope)} and (r.news_alarm_at is not null
        or ((r.emergency is not null or r.alarm is not null) and t.status = 'new'
          and not exists (select 1 from offline_send o where o.ticket_number = r.ticket_number and o.late)))
      order by (r.news_alarm_at is null and r.emergency is null and r.alarm <> 'lifeAtRisk'),
        coalesce(r.news_alarm_at, r.sent_at) desc, r.ticket_number desc limit ${limit}`,
  );
  return found.map((one) => ({
    ticketNumber: one.ticket_number,
    kind: one.emergency,
    victims: one.emergency_victims,
    alarm: one.alarm,
    hazardType: one.hazard_type,
    villageCode: one.village_code,
    villageName: one.village_name,
    regencyName: one.regency_name,
    sentAt: new Date(one.sent_at),
  }));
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
