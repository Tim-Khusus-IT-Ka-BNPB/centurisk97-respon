import { BACKED, type BackingState, type HazardGroup } from "../../domain/backing";
import type { StaffScope } from "../../domain/deskRights";
import { CLEAR_REASONS, type DoubtKind, type DoubtReason, type FreshKind } from "../../domain/doubt";
import type { FieldStates } from "../../domain/fieldState";
import type { TicketStatus } from "../../domain/stages";
import { type StrikeSubject, strikeSubject } from "../../domain/strikes";
import type { ModelJudgement, TriageReason } from "../../domain/triage";
import { tellsAStory } from "../../domain/triageRequest";
import { atomically, changedOne, type Database, type Query, row, rows, sql } from "../../platform/database";
import type { StaffPrincipal } from "../../ports/identity";
import { actionRow, regionCondition } from "./deskShared";
import { historyNotice } from "./news";
import { sentBy } from "./triage";

// Reports the AI doubts, from the first check to what an officer decides (src/domain/doubt.ts).

const LATEST = sql`(select max(m.version) from report_version m where m.report_id = r.id)`;

// An officer did something with it: took it, answered it, gave it on. Opening it, or taking a copy, is not that.
const ACTED = sql`exists (select 1 from staff_action a where a.ticket_number = t.ticket_number
    and a.action not in ('view', 'identityView', 'document'))`;
// Not worked on yet, opened or not.
const UNWORKED = sql`t.status in ('new', 'seen')`;

// A report as the checks read it, with its newest values.
export type CheckedReport = {
  readonly ticketNumber: string;
  readonly draftId: string;
  readonly sender: StrikeSubject;
  readonly hazardType: string;
  readonly districtCode: string;
  readonly sentMs: number;
  readonly revision: number;
  readonly states: FieldStates;
  readonly reasons: readonly TriageReason[];
  // It told a story when it was sent; words added later change nothing here.
  readonly told: boolean;
};

type CheckedRow = {
  ticket_number: string;
  draft_id: string;
  owner_slot: string;
  number_key: string;
  hazard_type: string;
  district_code: string;
  sent_at: string;
  revision: number;
  fields: unknown;
  first_fields: unknown;
  triage_reasons: TriageReason[];
};

const CHECKED = sql`r.ticket_number, r.draft_id, r.owner_slot, r.number_key, r.hazard_type, r.district_code, r.sent_at,
    t.revision, t.triage_reasons, v.fields, f.fields as first_fields
  from ticket t
  join report r on r.id = t.report_id
  join report_version v on v.report_id = r.id and v.version = ${LATEST}
  join report_version f on f.report_id = r.id and f.version = 1`;

const checkedOf = (found: CheckedRow): CheckedReport => ({
  ticketNumber: found.ticket_number,
  draftId: found.draft_id,
  sender: strikeSubject({ ownerSlot: found.owner_slot, numberKey: found.number_key }),
  hazardType: found.hazard_type,
  districtCode: found.district_code,
  sentMs: Date.parse(found.sent_at),
  revision: found.revision,
  states: found.fields as FieldStates | null as FieldStates,
  reasons: found.triage_reasons,
  told: tellsAStory(found.first_fields as FieldStates | null as FieldStates),
});

// Reports sent since a time that the AI doubted and nobody touched, none checked again yet, oldest first.
export async function newlyDoubted(db: Database, since: Date, limit: number): Promise<CheckedReport[]> {
  const found = await rows<CheckedRow>(
    db,
    sql`select ${CHECKED}
      where ${UNWORKED} and not t.doubted and r.emergency is null and r.sent_at > ${since}
        and t.triage_reasons ?| array(select jsonb_array_elements_text(${CLEAR_REASONS}))
        and not ${ACTED}
        and not exists (select 1 from report_doubt d where d.ticket_number = t.ticket_number)
      order by r.sent_at limit ${limit}`,
  );
  return found.map(checkedOf);
}

export type WaitingReport = CheckedReport & {
  readonly first: ModelJudgement;
  // No officer worked on it and nobody raised it as an emergency.
  readonly untouched: boolean;
};

// Reports both AI answers doubt, not settled yet.
export async function waitingReports(db: Database): Promise<WaitingReport[]> {
  const found = await rows<CheckedRow & { first_ai: ModelJudgement; untouched: boolean }>(
    db,
    sql`select d.first_ai, (${UNWORKED} and r.emergency is null and not ${ACTED}) as untouched, ${CHECKED}
      join report_doubt d on d.ticket_number = t.ticket_number
      where d.state = 'waiting' order by r.sent_at`,
  );
  return found.map((one) => ({ ...checkedOf(one), first: one.first_ai, untouched: one.untouched }));
}

// Its own history row, by the system, at the status it is in.
const doubtEvent = (ticketNumber: string, event: "doubted" | "undoubted", at: Date): Query =>
  sql`insert into ticket_history (ticket_number, from_status, to_status, actor, at, event)
    select ticket_number, status, status, 'system', ${at}, ${event} from ticket where ticket_number = ${ticketNumber}`;

export type Check = {
  readonly kind: DoubtKind;
  readonly group: HazardGroup;
  readonly first: ModelJudgement;
  readonly second: ModelJudgement;
  readonly aiModel: string;
};

// Both answers of the AI are kept, whatever the second said: "waiting" when it doubts too.
export async function keepCheck(
  db: Database,
  ticketNumber: string,
  check: Check,
  state: "waiting" | "cleared",
  at: Date,
): Promise<boolean> {
  const done = await atomically(db, [
    sql`insert into report_doubt (ticket_number, state, kind, hazard_group, first_ai, second_ai, ai_model, checked_at)
      select t.ticket_number, ${state}, ${check.kind}, ${check.group}, ${check.first}, ${check.second},
        ${check.aiModel}, ${at}
      from ticket t where t.ticket_number = ${ticketNumber} and ${UNWORKED} and not ${ACTED}`,
    changedOne,
  ]);
  return done !== null;
}

// Something stands for it, somebody has it, or the folder takes none: it stays in the list.
export async function settleInList(db: Database, ticketNumber: string): Promise<void> {
  await atomically(db, [
    sql`update report_doubt set state = 'stayed' where ticket_number = ${ticketNumber} and state = 'waiting'`,
  ]);
}

// Into the folder, as it was read: whatever the reporter or an officer did since is seen first.
export async function settleInFolder(
  db: Database,
  report: { readonly ticketNumber: string; readonly revision: number },
  at: Date,
): Promise<boolean> {
  const { ticketNumber, revision } = report;
  const done = await atomically(db, [
    sql`update ticket t set doubted = true, revision = revision + 1, updated_at = ${at}
      where t.ticket_number = ${ticketNumber} and t.revision = ${revision} and ${UNWORKED} and not t.doubted
        and not ${ACTED}`,
    changedOne,
    sql`update report_doubt set state = 'in', entered_at = ${at} where ticket_number = ${ticketNumber} and state = 'waiting'`,
    changedOne,
    doubtEvent(ticketNumber, "doubted", at),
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

// Another sender's report of the same hazard in the same district, sent within a day after it.
export const freshFromOthers = (
  report: { readonly hazardType: string; readonly districtCode: string; readonly sender: StrikeSubject },
  since: Date,
  at: Date,
): Query =>
  sql`update report_doubt set ${addFresh(["otherPhone"], at)}
    where state = 'in' and ticket_number in (
      select r.ticket_number from report r where r.hazard_type = ${report.hazardType}
        and r.district_code = ${report.districtCode} and r.sent_at > ${since} and not ${sentBy(report.sender)})`;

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
  readonly reason: DoubtReason;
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
        ${{ reason }}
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
  readonly first: ModelJudgement;
  readonly second: ModelJudgement;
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
    first_ai: ModelJudgement;
    second_ai: ModelJudgement;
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

export type FolderState = {
  readonly waiting: number;
  readonly fresh: number;
  // Undecided for longer than an officer has.
  readonly late: number;
  readonly oldest: { readonly ticketNumber: string; readonly enteredAt: Date } | null;
};

// The folder of one region: what waits for an officer, and the one waiting longest.
export async function folderState(db: Database, scope: StaffScope, lateBefore: Date): Promise<FolderState> {
  const inFolder = sql`from report_doubt d join ticket t on t.ticket_number = d.ticket_number
    where d.state = 'in'${regionCondition(scope)}`;
  const [counted, oldest] = await Promise.all([
    row<{ waiting: number; fresh: number; late: number }>(
      db,
      sql`select count(*)::int as waiting, count(*) filter (where d.fresh_at is not null)::int as fresh,
          count(*) filter (where d.entered_at < ${lateBefore})::int as late ${inFolder}`,
    ),
    row<{ ticket_number: string; entered_at: string }>(
      db,
      sql`select d.ticket_number, d.entered_at ${inFolder} order by d.entered_at, d.ticket_number limit 1`,
    ),
  ]);
  return {
    ...(counted as { waiting: number; fresh: number; late: number }),
    oldest: oldest === null ? null : { ticketNumber: oldest.ticket_number, enteredAt: new Date(oldest.entered_at) },
  };
}

// What went in since a time, how much of it was decided within a day of entering, and how much turned out
// real: released by an officer, or left as an emergency.
export async function folderWeek(
  db: Database,
  since: Date,
): Promise<{ entered: number; inADay: number; real: number }> {
  return (await row<{ entered: number; inADay: number; real: number }>(
    db,
    sql`select count(*)::int as entered,
        count(*) filter (where decided_at <= entered_at + interval '1 day')::int as "inADay",
        count(*) filter (where state in ('released', 'left'))::int as "real"
      from report_doubt where entered_at > ${since}`,
  )) as { entered: number; inADay: number; real: number };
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

// Undecided reports in the folder since before a time: their reporter's name, number, words and photos go,
// and the report stays with its kind, place, time and counts.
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
  for (const one of due) {
    const versions = await rows<{ version: number; fields: unknown }>(
      db,
      sql`select version, fields from report_version where report_id = ${one.report_id}`,
    );
    const drafts = sql`(select ${one.draft_id}::text union all select d.id from report_draft d where d.follow_up_of = ${one.report_id})`;
    await atomically(db, [
      sql`update report_doubt set erased_at = ${at} where ticket_number = ${one.ticket_number} and state = 'in'
        and erased_at is null`,
      changedOne,
      sql`select set_config('respon.erasing', 'on', true)`,
      ...versions.map(
        ({ version, fields }) =>
          sql`update report_version set reporter_name = ${ERASED}, reporter_number = ${ERASED}, officer_regency = null,
              officer_position = null, fields = ${withoutWords(fields as FieldStates)}
            where report_id = ${one.report_id} and version = ${version}`,
      ),
      sql`delete from draft_message where draft_id in ${drafts}`,
      sql`delete from report_reading where report_id = ${one.report_id}`,
      sql`delete from draft_photo where draft_id in ${drafts}`,
      sql`delete from draft_video where draft_id in ${drafts}`,
      sql`update report set reporter_id = null, number_key = ${ERASED}, owner_slot = ${ERASED} where id = ${one.report_id}`,
      sql`update report_draft set reporter_id = null, profile_id = null, owner_slot = ${ERASED} where id in ${drafts}`,
    ]);
  }
  return due.length;
}
