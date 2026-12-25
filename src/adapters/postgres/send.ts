import type { Alarm } from "../../domain/alarm";
import type { EmergencyKind, VictimAnswer } from "../../domain/emergency";
import type { Leveled, Reading } from "../../domain/level";
import { LIMITS, type SendLimitId } from "../../domain/limits";
import { strikeSubject } from "../../domain/strikes";
import { DAY_MS } from "../../domain/time";
import type { Triage } from "../../domain/triage";
import type { DraftContent } from "../../domain/turn/content";
import { type Database, empty, type Query, row, sql } from "../../platform/database";
import { freshFromOthers } from "./doubt";
import { keepReading } from "./readings";

export async function sentTicket(
  db: Database,
  draftId: string,
): Promise<{ ticketNumber: string; sentAt: Date } | null> {
  const found = await row<{ ticket_number: string; sent_at: string }>(
    db,
    sql`select ticket_number, sent_at from report where draft_id = ${draftId}`,
  );
  return found ? { ticketNumber: found.ticket_number, sentAt: new Date(found.sent_at) } : null;
}

// Its sender told of an emergency, a life at risk or someone hurt, as neverDoubted (src/domain/doubt.ts) says it.
const URGENT = sql`(r.emergency is not null or t.triage_reasons ?| array['lifeAtRisk', 'lifeHeard']
    or coalesce(v.fields #>> '{victims,value}' = 'yes', false))`;

// The sends that count against a limit: this number in this slot over the last 24 hours, urgent ones left out of the
// ordinary limit.
const sendsSince = (limitId: SendLimitId, numberKey: string, ownerSlot: string, since: Date) =>
  sql`from report r${
    limitId === "send.urgent"
      ? empty
      : sql` join ticket t on t.report_id = r.id join report_version v on v.report_id = r.id and v.version = 1`
  } where r.number_key = ${numberKey} and r.owner_slot = ${ownerSlot} and r.sent_at > ${since}${
    limitId === "send.urgent" ? empty : sql` and not ${URGENT}`
  }`;

// The oldest of the newest sends that fill the limit, which opens it again a day later; null while there is room.
export async function sendsFull(
  db: Database,
  limitId: SendLimitId,
  numberKey: string,
  ownerSlot: string,
  since: Date,
): Promise<Date | null> {
  const found = await row<{ sent_at: string }>(
    db,
    sql`select r.sent_at ${sendsSince(limitId, numberKey, ownerSlot, since)}
      order by r.sent_at desc offset ${LIMITS[limitId].max - 1} limit 1`,
  );
  return found && new Date(found.sent_at);
}

// The same count inside the send batch, so two sends of one number cannot both pass the limit.
export const sendsBelow = (limitId: SendLimitId, numberKey: string, ownerSlot: string, since: Date): Query =>
  sql`(select count(*) ${sendsSince(limitId, numberKey, ownerSlot, since)}) < ${LIMITS[limitId].max}`;

// A sequence number at least two digits long: 01, 99, 100, 1000.
const twoDigits = (n: Query): Query => sql`lpad(${n}::text, greatest(2, length(${n}::text)), '0')`;

// The day's next ticket sequence, taken on its own before the send: inside it, every send of the country would wait
// for the one before it to end. A send that fails after this leaves a gap. Nor does the next one wait until this one
// is on disk, as it is there before any report that carries it.
export async function takeSequence(db: Database, wibDate: string): Promise<number> {
  const taken = await row<{ last_n: number }>(
    db,
    sql`with unhurried as materialized (select set_config('synchronous_commit', 'off', true))
      insert into ticket_day_counter (wib_date, last_n) select ${wibDate}::date, 1 from unhurried
      on conflict (wib_date) do update set last_n = ticket_day_counter.last_n + 1 returning last_n`,
  );
  return (taken as { last_n: number }).last_n;
}

export type NewReport = {
  readonly reportId: string;
  // SHA-256 of the tracking link's secret, made from the report id.
  readonly trackingHash: string;
  readonly ticketNumber: string;
  readonly draftId: string;
  readonly reporterId: string;
  readonly numberKey: string;
  readonly ownerSlot: string;
  readonly numberUnverified: boolean;
  readonly network: string;
  readonly hazardType: string;
  readonly villageCode: string;
  readonly sentAt: Date;
  readonly content: DraftContent;
  readonly reporter: {
    readonly name: string;
    readonly number: string;
    readonly role: string;
    readonly officerRegency: string | null;
    readonly officerPosition: string | null;
  };
  readonly consent: { readonly privacyVersion: number; readonly agreedAt: Date };
  readonly completePercent: number;
  readonly emergency: { readonly kind: EmergencyKind; readonly victims: VictimAnswer } | null;
  // How sure the desk can be of it; it goes to the BPBD of its regency.
  readonly triage: Triage;
  // Why it rings there, when it does.
  readonly alarm: Alarm | null;
  // How far it is confirmed, and the AI's reading of its words when there is one.
  readonly level: Leveled;
  readonly reading: { readonly model: string | null; readonly reading: Reading | null } | null;
};

// Report, its first version, the ticket at "new" and its first history row, as one part of the send
// batch. A report of the same hazard near it that waits in the folder is told so.
export function insertReport(report: NewReport): Query[] {
  const code = report.villageCode;
  const { reportId, ticketNumber } = report;
  const who = report.reporter;
  return [
    sql`insert into report (id, ticket_number, draft_id, reporter_id, number_key, owner_slot, number_unverified, hazard_type,
        village_code, district_code, regency_code, province_code, sent_at, tracking_hash, emergency, emergency_victims,
        alarm, network)
      values (${reportId}, ${ticketNumber}, ${report.draftId}, ${report.reporterId}, ${report.numberKey},
        ${report.ownerSlot}, ${report.numberUnverified}, ${report.hazardType}, ${code}, ${code.slice(0, 8)},
        ${code.slice(0, 5)}, ${code.slice(0, 2)}, ${report.sentAt}, ${report.trackingHash},
        ${report.emergency?.kind ?? null}, ${report.emergency?.victims ?? null}, ${report.alarm},
        ${report.network})`,
    sql`insert into report_version (report_id, version, fields, reporter_name, reporter_number, reporter_role,
        officer_regency, officer_position, privacy_version, consent_agreed_at, complete_percent, created_at)
      values (${reportId}, 1, ${report.content.states}, ${who.name}, ${who.number}, ${who.role},
        ${who.officerRegency}, ${who.officerPosition}, ${report.consent.privacyVersion}, ${report.consent.agreedAt},
        ${report.completePercent}, ${report.sentAt})`,
    sql`insert into ticket (ticket_number, report_id, status, updated_at, assigned_area, triage_tier, triage_score,
        triage_base, triage_reasons, level, level_reasons, level_order)
      values (${ticketNumber}, ${reportId}, 'new', ${report.sentAt}, ${code.slice(0, 5)}, ${report.triage.tier},
        ${report.triage.score}, ${report.triage.base}, ${JSON.stringify(report.triage.reasons)}, ${report.level.level},
        ${report.level.reasons}, ${report.level.order})`,
    ...(report.reading === null
      ? []
      : [keepReading(reportId, report.reading.model, report.reading.reading, report.sentAt)]),
    sql`insert into ticket_history (ticket_number, from_status, to_status, actor, at)
      values (${ticketNumber}, null, 'new', 'system', ${report.sentAt})`,
    freshFromOthers(
      {
        hazardType: report.hazardType,
        districtCode: code.slice(0, 8),
        sender: strikeSubject(report),
        numberKey: report.numberKey,
      },
      new Date(report.sentAt.getTime() - DAY_MS),
      report.sentAt,
    ),
  ];
}

// The report just sent is of the same event as one sent before, when that one is still there. The
// event takes a code when it first holds two reports: KJ-, the first report's WIB date as ddmmyy,
// and the day's next number (`day` is that date as YYYY-MM-DD).
export function linkReport(reportId: string, sameAs: string, day: string, at: Date): Query[] {
  const ddmmyy = `${day.slice(8, 10)}${day.slice(5, 7)}${day.slice(2, 4)}`;
  const uncoded = sql`not exists (select 1 from report_event where ticket_number = ${sameAs})
    and exists (select 1 from ticket where ticket_number = ${sameAs})`;
  return [
    sql`insert into report_link (ticket_number, same_as, at)
      select r.ticket_number, ${sameAs}, ${at} from report r
      where r.id = ${reportId} and exists (select 1 from ticket t where t.ticket_number = ${sameAs})`,
    sql`insert into event_day_counter (wib_date, last_n) select ${day}, 1 where ${uncoded}
      on conflict (wib_date) do update set last_n = event_day_counter.last_n + 1`,
    sql`insert into report_event (ticket_number, code, at)
      select ${sameAs}, 'KJ-' || ${ddmmyy} || '-' || ${twoDigits(sql`(select last_n from event_day_counter where wib_date = ${day}::date)`)},
        ${at}
      where ${uncoded}`,
    sql`insert into report_event (ticket_number, code, at)
      select r.ticket_number, (select code from report_event where ticket_number = ${sameAs}), ${at} from report r
      where r.id = ${reportId} and exists (select 1 from report_event where ticket_number = ${sameAs})`,
  ];
}
