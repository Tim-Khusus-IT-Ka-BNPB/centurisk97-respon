import { BACKED, type BackingState, type HazardGroup } from "../../domain/backing";
import type { StaffScope } from "../../domain/deskRights";
import type { DoubtKind, DoubtReason, FreshKind } from "../../domain/doubt";
import type { FieldStates } from "../../domain/fieldState";
import type { Reading } from "../../domain/level";
import type { TicketStatus } from "../../domain/stages";
import type { StrikeSubject } from "../../domain/strikes";
import type { ModelJudgement } from "../../domain/triage";
import { atomically, changedOne, type Database, type Query, row, rows, sql } from "../../platform/database";
import type { StaffPrincipal } from "../../ports/identity";
import { actionRow, regionCondition } from "./deskShared";
import { historyNotice } from "./news";
import { sentBy } from "./triage";

// The folder: reports the machine set aside as no report at all, and what an officer decides of them
// (src/domain/doubt.ts).

// An officer did something with it: took it, answered it, gave it on. Opening it, or taking a copy, is not that.
const ACTED = sql`exists (select 1 from staff_action a where a.ticket_number = t.ticket_number
    and a.action not in ('view', 'identityView', 'document'))`;
// Not worked on yet, opened or not.
const UNWORKED = sql`t.status in ('new', 'seen')`;

// Its own history row, by the system, at the status it is in.
const doubtEvent = (ticketNumber: string, event: "doubted" | "undoubted", at: Date): Query =>
  sql`insert into ticket_history (ticket_number, from_status, to_status, actor, at, event)
    select ticket_number, status, status, 'system', ${at}, ${event} from ticket where ticket_number = ${ticketNumber}`;

// Set aside by the machine, with both of the AI's readings: out of every list from now. False when an officer
// worked on it, it is an emergency, it was sent before `sentAfter`, it changed since it was read, or it was in the
// folder before: what an officer decided of a report stands.
export async function setAside(
  db: Database,
  aside: {
    readonly ticketNumber: string;
    readonly revision: number;
    readonly group: HazardGroup;
    readonly first: Reading;
    readonly second: Reading;
    readonly sentAfter: Date;
  },
  at: Date,
): Promise<boolean> {
  const { ticketNumber, revision, group, first, second, sentAfter } = aside;
  const done = await atomically(db, [
    sql`update ticket t set doubted = true, revision = revision + 1, updated_at = ${at}
      where t.ticket_number = ${ticketNumber} and t.revision = ${revision} and ${UNWORKED} and not t.doubted
        and not ${ACTED}
        and exists (select 1 from report r where r.id = t.report_id and r.emergency is null and r.sent_at > ${sentAfter})
        and not exists (select 1 from report_doubt d where d.ticket_number = t.ticket_number)`,
    changedOne,
    sql`insert into report_doubt (ticket_number, state, kind, hazard_group, first_ai, second_ai, ai_model, checked_at,
        entered_at)
      select t.ticket_number, 'in', 'misuse', ${group}, ${first}, ${second}, coalesce((
          select g.model from report_reading g where g.report_id = t.report_id and g.reading is not null
          order by g.id desc limit 1), 'unknown'), ${at}, ${at}
      from ticket t where t.ticket_number = ${ticketNumber}`,
    doubtEvent(ticketNumber, "doubted", at),
    historyNotice(ticketNumber, "status", at),
  ]);
  return done !== null;
}

// Out of the folder by itself: its level is Sampah no more, since something confirms it now. False when it is
// not in there.
export async function bringBack(db: Database, ticketNumber: string, at: Date): Promise<boolean> {
  const done = await atomically(db, [
    sql`update ticket set doubted = false, revision = revision + 1, updated_at = ${at}
      where ticket_number = ${ticketNumber} and doubted`,
    changedOne,
    sql`update report_doubt set state = 'left', decided_at = ${at} where ticket_number = ${ticketNumber} and state = 'in'`,
    changedOne,
    doubtEvent(ticketNumber, "undoubted", at),
    historyNotice(ticketNumber, "status", at),
  ]);
  return done !== null;
}

const addFresh = (kinds: readonly FreshKind[], at: Date): Query =>
  sql`fresh_at = ${at}, fresh_kinds = (
    select jsonb_agg(distinct k.value) from jsonb_array_elements(fresh_kinds || ${kinds}) k)`;

// A photo that backs a report in the folder came to it.
export const freshPhoto = (ticketNumber: string, at: Date): Query =>
  sql`update report_doubt set ${addFresh(["photo"], at)} where ticket_number = ${ticketNumber} and state = 'in'`;

// Data that backs a report came to it in the folder, or says more than when last looked up.
export const freshFromData = (reportId: string, state: BackingState, at: Date): Query =>
  sql`update report_doubt set ${addFresh(["data"], at)}
    where state = 'in' and ${BACKED.includes(state)}
      and ticket_number = (select r.ticket_number from report r where r.id = ${reportId})
      and exists (select 1 from report_backing b where b.report_id = ${reportId} and not b.state in ('data', ${state}))`;

// Another person's report of the same hazard in the same district, sent within a day after it. One already told so is
// left alone, and the rest are taken in one order, so that people who send in the same moment never wait in a circle.
export const freshFromOthers = (
  report: {
    readonly hazardType: string;
    readonly districtCode: string;
    readonly sender: StrikeSubject;
    readonly numberKey: string;
  },
  since: Date,
  at: Date,
): Query =>
  sql`update report_doubt set ${addFresh(["otherPhone"], at)}
    where ticket_number in (
      select d.ticket_number from report_doubt d join report r on r.ticket_number = d.ticket_number
      where d.state = 'in' and not d.fresh_kinds @> '["otherPhone"]' and r.hazard_type = ${report.hazardType}
        and r.district_code = ${report.districtCode} and r.sent_at > ${since} and not ${sentBy(report.sender)}
        and r.number_key <> ${report.numberKey}
      order by d.ticket_number for update of d)`;

// A life told at risk in the reporter's news: out of the folder at once.
export const leaveFolder = (ticketNumber: string, at: Date): Query[] => [
  sql`update ticket set doubted = false where ticket_number = ${ticketNumber} and doubted`,
  changedOne,
  sql`update report_doubt set state = 'left', decided_at = ${at} where ticket_number = ${ticketNumber} and state = 'in'`,
  doubtEvent(ticketNumber, "undoubted", at),
];

type Decided = {
  readonly ticketNumber: string;
  readonly revision: number;
  // None when an officer made it a report again with one tap.
  readonly reason: DoubtReason | null;
  readonly note: string | null;
};

const decidedRow = (
  staff: StaffPrincipal,
  { ticketNumber, reason, note }: Decided,
  state: "released" | "invalid",
  at: Date,
): Query =>
  sql`update report_doubt set state = ${state}, decided_at = ${at}, decided_by = ${staff.staffId},
      decided_label = ${staff.label}, reason = ${reason}, note = ${note}
    where ticket_number = ${ticketNumber} and state = 'in'`;

// "Jadikan laporan": a new report from now, at the top of its list. False when another officer was first.
export async function releaseReport(db: Database, staff: StaffPrincipal, decided: Decided, at: Date): Promise<boolean> {
  const { ticketNumber, revision, reason, note } = decided;
  const done = await atomically(db, [
    sql`update ticket set doubted = false, revision = revision + 1, updated_at = ${at}
      where ticket_number = ${ticketNumber} and revision = ${revision} and doubted`,
    changedOne,
    decidedRow(staff, decided, "released", at),
    changedOne,
    sql`insert into ticket_history (ticket_number, from_status, to_status, actor, actor_id, actor_label, note, at, event,
        detail)
      select ticket_number, status, status, 'staff', ${staff.staffId}, ${staff.label}, ${note}, ${at}, 'undoubted',
        ${reason === null ? null : { reason }}
      from ticket where ticket_number = ${ticketNumber}`,
    historyNotice(ticketNumber, "status", at),
    actionRow(staff, ticketNumber, "doubt", at),
  ]);
  return done !== null;
}

// "Tandai tidak benar": set aside with the note its reporter reads.
export async function rejectReport(
  db: Database,
  staff: StaffPrincipal,
  decided: Decided & { readonly from: TicketStatus },
  at: Date,
): Promise<boolean> {
  const { ticketNumber, revision, note, from } = decided;
  const done = await atomically(db, [
    sql`update ticket set doubted = false, status = 'invalid', revision = revision + 1, updated_at = ${at}
      where ticket_number = ${ticketNumber} and revision = ${revision} and doubted and status = ${from}`,
    changedOne,
    decidedRow(staff, decided, "invalid", at),
    changedOne,
    sql`insert into ticket_history (ticket_number, from_status, to_status, actor, actor_id, actor_label, note, at)
      values (${ticketNumber}, ${from}, 'invalid', 'staff', ${staff.staffId}, ${staff.label}, ${note}, ${at})`,
    historyNotice(ticketNumber, "status", at),
    actionRow(staff, ticketNumber, "doubt", at),
  ]);
  return done !== null;
}

export type DoubtRecord = {
  readonly state: "waiting" | "in" | "stayed" | "cleared" | "released" | "invalid" | "left";
  readonly kind: DoubtKind;
  readonly group: HazardGroup;
  // The AI's two answers: its readings, or on a row from before levels its judgements.
  readonly first: Reading | ModelJudgement;
  readonly second: Reading | ModelJudgement;
  readonly enteredAt: Date | null;
  readonly fresh: readonly FreshKind[];
  readonly decided: {
    readonly at: Date;
    readonly label: string | null;
    readonly reason: DoubtReason | null;
    readonly note: string | null;
  } | null;
};

// What was checked about a report, or null when it was not.
export async function doubtOf(db: Database, ticketNumber: string): Promise<DoubtRecord | null> {
  const found = await row<{
    state: DoubtRecord["state"];
    kind: DoubtKind;
    hazard_group: HazardGroup;
    first_ai: Reading | ModelJudgement;
    second_ai: Reading | ModelJudgement;
    entered_at: string | null;
    fresh_kinds: FreshKind[];
    decided_at: string | null;
    decided_label: string | null;
    reason: DoubtReason | null;
    note: string | null;
  }>(
    db,
    sql`select state, kind, hazard_group, first_ai, second_ai, entered_at, fresh_kinds, decided_at, decided_label,
        reason, note
      from report_doubt where ticket_number = ${ticketNumber}`,
  );
  return found === null
    ? null
    : {
        state: found.state,
        kind: found.kind,
        group: found.hazard_group,
        first: found.first_ai,
        second: found.second_ai,
        enteredAt: found.entered_at === null ? null : new Date(found.entered_at),
        fresh: found.fresh_kinds,
        decided:
          found.decided_at === null
            ? null
            : {
                at: new Date(found.decided_at),
                label: found.decided_label,
                reason: found.reason,
                note: found.note,
              },
      };
}

// The folder of one region: how many reports sit in it, and to how many of them something new came.
export type FolderState = { readonly waiting: number; readonly fresh: number };

export async function folderState(db: Database, scope: StaffScope): Promise<FolderState> {
  return (await row<FolderState>(
    db,
    sql`select count(*)::int as waiting, count(*) filter (where d.fresh_at is not null)::int as fresh
      from report_doubt d join ticket t on t.ticket_number = d.ticket_number
      where d.state = 'in'${regionCondition(scope)}`,
  )) as FolderState;
}

// What went in since a time, and how much of it turned out real: made a report again by an officer, or out by
// itself when proof came or a life was told at risk.
export async function folderWeek(db: Database, since: Date): Promise<{ entered: number; real: number }> {
  return (await row<{ entered: number; real: number }>(
    db,
    sql`select count(*)::int as entered, count(*) filter (where state in ('released', 'left'))::int as "real"
      from report_doubt where entered_at > ${since}`,
  )) as { entered: number; real: number };
}

export type DoubtStop = { readonly at: Date; readonly released: number; readonly real: number };

// The rule's own stop since it was last started, or null while it runs.
export async function stopOf(db: Database, since: Date): Promise<DoubtStop | null> {
  const found = await row<{ at: string; released: number; real: number }>(
    db,
    sql`select at, released, "real" from doubt_stop where at >= ${since} order by at desc limit 1`,
  );
  return found === null ? null : { at: new Date(found.at), released: found.released, real: found.real };
}

export async function keepStop(db: Database, stop: DoubtStop): Promise<void> {
  await atomically(db, [
    sql`insert into doubt_stop (at, released, "real") values (${stop.at}, ${stop.released}, ${stop.real})`,
  ]);
}

// Since the rule was started: the real reports that passed through the folder, and all real reports, those
// officers worked or let out of it.
export async function passedThrough(db: Database, since: Date): Promise<{ released: number; real: number }> {
  return (await row<{ released: number; real: number }>(
    db,
    sql`select
        (select count(*)::int from report_doubt where state in ('released', 'left') and entered_at >= ${since}) as released,
        (select count(*)::int from ticket t join report r on r.id = t.report_id where r.sent_at >= ${since}
          and (t.status in ('forwarded', 'in_handling', 'closed') or exists (
            select 1 from report_doubt d where d.ticket_number = t.ticket_number and d.state in ('released', 'left')))
        ) as "real"`,
  )) as { released: number; real: number };
}

type DueReport = { ticket_number: string; report_id: string; draft_id: string };

// What is left of a report's personal values once erased: marked as such, never blank by accident.
const ERASED = "Dihapus";

// Undecided reports in the folder since before a time.
export async function eraseUndecided(
  db: Database,
  before: Date,
  at: Date,
  limit: number,
  withoutWords: (states: FieldStates) => FieldStates,
): Promise<number> {
  const due = await rows<DueReport>(
    db,
    sql`select d.ticket_number, r.id as report_id, r.draft_id
      from report_doubt d join report r on r.ticket_number = d.ticket_number
      where d.state = 'in' and d.erased_at is null and d.entered_at < ${before} order by d.entered_at limit ${limit}`,
  );
  for (const one of due)
    await erase(db, one, withoutWords, [
      sql`update report_doubt set erased_at = ${at} where ticket_number = ${one.ticket_number} and state = 'in'
        and erased_at is null`,
      changedOne,
    ]);
  return due.length;
}

// Reports whose handling ended, with nothing new since before a time.
export async function eraseClosed(
  db: Database,
  before: Date,
  limit: number,
  withoutWords: (states: FieldStates) => FieldStates,
): Promise<number> {
  const due = await rows<DueReport>(
    db,
    sql`select t.ticket_number, r.id as report_id, r.draft_id from ticket t join report r on r.id = t.report_id
      where t.status in ('closed', 'invalid') and t.updated_at < ${before} and r.owner_slot <> ${ERASED}
      order by t.updated_at limit ${limit}`,
  );
  for (const one of due)
    await erase(db, one, withoutWords, [
      // Opened again since it was read, it stays.
      sql`update ticket set revision = revision + 1 where ticket_number = ${one.ticket_number}
        and status in ('closed', 'invalid') and updated_at < ${before}`,
      changedOne,
    ]);
  return due.length;
}

// The reporter's name, number, words, photos and videos go, and the report stays with its kind, place, time and
// counts. First the change that says it is still due.
async function erase(
  db: Database,
  one: DueReport,
  withoutWords: (states: FieldStates) => FieldStates,
  still: readonly Query[],
): Promise<void> {
  const versions = await rows<{ version: number; fields: unknown }>(
    db,
    sql`select version, fields from report_version where report_id = ${one.report_id}`,
  );
  const drafts = sql`(select ${one.draft_id}::text union all select d.id from report_draft d where d.follow_up_of = ${one.report_id})`;
  await atomically(db, [
    ...still,
    sql`select set_config('respon.erasing', 'on', true)`,
    ...versions.map(
      ({ version, fields }) =>
        sql`update report_version set reporter_name = ${ERASED}, reporter_number = ${ERASED}, officer_regency = null,
            officer_position = null, fields = ${withoutWords(fields as FieldStates)}
          where report_id = ${one.report_id} and version = ${version}`,
    ),
    sql`delete from draft_message where draft_id in ${drafts}`,
    sql`delete from report_reading where report_id = ${one.report_id}`,
    sql`delete from report_estimate where report_id = ${one.report_id}`,
    sql`delete from draft_photo where draft_id in ${drafts}`,
    sql`delete from draft_video where draft_id in ${drafts}`,
    sql`update report set reporter_id = null, number_key = ${ERASED}, owner_slot = ${ERASED} where id = ${one.report_id}`,
    sql`update report_draft set reporter_id = null, profile_id = null, owner_slot = ${ERASED} where id in ${drafts}`,
  ]);
}
