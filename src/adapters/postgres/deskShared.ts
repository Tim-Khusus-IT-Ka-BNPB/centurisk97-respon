import type { StaffScope } from "../../domain/deskRights";
import { type Database, empty, type Query, run, sql } from "../../platform/database";
import type { StaffPrincipal } from "../../ports/identity";

// What every desk query and write shares: the region an account may read, and the log of its acts.

// The region's condition, by the BPBD the ticket is assigned to: a regency's own, a province's
// every one in it. None for a national account.
export function regionParts(scope: StaffScope): Query[] {
  if (scope.level === "national") return [];
  return [
    scope.level === "regency" ? sql`t.assigned_area = ${scope.code}` : sql`left(t.assigned_area, 2) = ${scope.code}`,
  ];
}

// The region's condition after a where clause.
export const regionCondition = (scope: StaffScope): Query =>
  regionParts(scope).reduce((joined, part) => sql`${joined} and ${part}`, empty);

// The newest version of a report (v), said as a join, which Postgres does in one pass over many thousands of them.
export const NO_NEWER = sql`not exists (
  select 1 from report_version n where n.report_id = v.report_id and n.version > v.version)`;

// What rings and nobody has opened yet, of the reports out of the folder: news of a life at risk on any report,
// emergencies and reports that rang as they came. One kept on a phone and sent late rings no more.
export const RINGING = sql`(r.news_alarm_at is not null
  or ((r.emergency is not null or r.alarm is not null) and t.status = 'new'
    and not exists (select 1 from offline_send o where o.ticket_number = r.ticket_number and o.late)))`;
// When the report rang, or its news.
export const RANG_AT = sql`coalesce(r.news_alarm_at, r.sent_at)`;
// A landslide that rings for less than a life at risk.
export const RINGS_FOR_LESS = sql`(r.news_alarm_at is null and r.emergency is null and r.alarm <> 'lifeAtRisk')`;

type LoggedAction =
  | "view"
  | "identityView"
  | "status"
  | "reply"
  | "fieldCheck"
  | "handlingAction"
  | "handlingProof"
  | "take"
  | "document"
  | "trackingLink"
  | "assign"
  | "doubt"
  | "quake";

// The act, with the region the account worked in then, so a later change of its scope moves nothing.
export const actionRow = (staff: StaffPrincipal, ticketNumber: string, action: LoggedAction, at: Date): Query =>
  sql`insert into staff_action (ticket_number, staff_id, staff_label, staff_kind, action, at, staff_scope_level,
      staff_scope_code)
    values (${ticketNumber}, ${staff.staffId}, ${staff.label}, ${staff.role}, ${action}, ${at}, ${staff.scope.level},
      ${staff.scope.level === "national" ? null : staff.scope.code})`;

// A word on the desks' channel for every process that listens, sent at once.
export const tellDesks = async (db: Database, payload: string): Promise<void> => {
  await run(db, sql`select pg_notify('desk', ${payload})`);
};
