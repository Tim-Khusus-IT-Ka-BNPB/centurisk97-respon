import type { Alarm } from "../../domain/alarm";
import { DESK_HAS, type DeskHas, type DeskLevel } from "../../domain/deskQueue";
import type { StaffScope } from "../../domain/deskRights";
import type { DoubtReason, FreshKind } from "../../domain/doubt";
import type { EmergencyKind, VictimAnswer } from "../../domain/emergency";
import type { Change, CheckResult } from "../../domain/fieldCheck";
import type { GpsDoubt } from "../../domain/gpsDoubts";
import type { TakenAction } from "../../domain/handling";
import type { Level, Reasons } from "../../domain/level";
import type { KeptPhoto } from "../../domain/photoChecks";
import type { TicketStatus } from "../../domain/stages";
import type { TriageReason, TriageTier } from "../../domain/triage";
import { tellsAStory } from "../../domain/triageRequest";
import {
  atomically,
  changedOne,
  type Database,
  empty,
  previousChangedOne,
  type Query,
  row,
  rows,
  run,
  sql,
} from "../../platform/database";
import type { StaffPrincipal } from "../../ports/identity";
import { actionRow, regionParts } from "./deskShared";
import { CHATTER, NOT_REFUSED } from "./drafts";
import { actionRows, type Handling, handlingOf, historyEvent } from "./handling";
import { historyNotice, IF_WRITTEN, newsState, replyNotice } from "./news";

// Every read names the region it may read: a report outside it is as if it were not there (D95).
export type QueueFilters = {
  readonly scope: StaffScope;
  readonly status: TicketStatus | null;
  readonly hazardType: string | null;
  readonly sentFromMs: number | null;
  readonly ticketNumber: string | null;
  readonly has: DeskHas | null;
  readonly level: DeskLevel | null;
};

export type QueueRow = {
  readonly ticketNumber: string;
  readonly status: TicketStatus;
  readonly hazardType: string;
  readonly villageCode: string;
  readonly sentAt: Date;
  readonly states: Record<string, { state: string; value?: unknown }>;
  readonly completePercent: number;
  readonly photoCount: number;
  readonly reporterName: string;
  readonly reporterRole: "citizen" | "claimedOfficer";
  readonly numberUnverified: boolean;
  readonly emergency: { readonly kind: EmergencyKind; readonly victims: VictimAnswer } | null;
  readonly alarm: Alarm | null;
  // Kept on the reporter's phone with no signal: when it was saved there (null when the phone's clock
  // could not be believed), and whether it came more than 2 hours late (LR-09).
  readonly offline: { readonly savedAt: Date | null; readonly late: boolean } | null;
  readonly taker: string | null;
  // The reporter added news that no officer has acted on yet.
  readonly news: boolean;
  // When it came into the status it is in.
  readonly statusSince: Date;
  // The BPBD that owns it, by its code and name.
  readonly assignment: { readonly area: string; readonly name: string };
  // In the folder since then, and what has come to it since; null in any other list.
  readonly doubt: { readonly enteredAt: Date; readonly fresh: readonly FreshKind[] } | null;
  // An officer took it out of there as a real report.
  readonly confirmed: boolean;
  readonly triage: { readonly tier: TriageTier; readonly score: number; readonly reasons: readonly TriageReason[] };
  // How far it is confirmed, as the desk shows it.
  readonly level: Level;
};

type QueueRecord = {
  ticket_number: string;
  status: TicketStatus;
  hazard_type: string;
  village_code: string;
  sent_at: string;
  fields: unknown;
  complete_percent: number;
  photo_count: number;
  reporter_name: string;
  reporter_role: "citizen" | "claimedOfficer";
  number_unverified: boolean;
  emergency: EmergencyKind | null;
  emergency_victims: VictimAnswer | null;
  alarm: Alarm | null;
  offline_kept: boolean | null;
  offline_saved_at: string | null;
  offline_late: boolean | null;
  taker: string | null;
  news: boolean;
  status_since: string;
  assigned_area: string;
  assigned_name: string;
  doubt: { enteredAt: string; fresh: FreshKind[] } | null;
  confirmed: boolean;
  triage_tier: TriageTier;
  triage_score: number;
  triage_reasons: TriageReason[];
  level: Level;
};

// What the desk is told of a report kept on a phone with no signal.
const OFFLINE = sql`(select o.kept from offline_send o where o.ticket_number = r.ticket_number) as offline_kept,
    (select o.saved_at from offline_send o where o.ticket_number = r.ticket_number) as offline_saved_at,
    (select o.late from offline_send o where o.ticket_number = r.ticket_number) as offline_late`;

// The values shown are the newest version's: a field check's corrections make one.
const LATEST = sql`(select max(m.version) from report_version m where m.report_id = r.id)`;

// News from the reporter that nothing was done about since: reading a report, or taking a copy of
// it, is not acting on it.
const NEWS = sql`exists (select 1 from ticket_history n where n.ticket_number = r.ticket_number and n.event = 'followUp'
    and not exists (select 1 from staff_action a where a.ticket_number = n.ticket_number and a.at > n.at
      and a.action not in ('view', 'identityView', 'document')))`;

// When a ticket came into its status: the newest history row that moved it, not one telling work. Out of
// the folder it starts again.
const STATUS_SINCE = sql`(select max(h.at) from ticket_history h where h.ticket_number = r.ticket_number
    and (h.event is null or h.event = 'undoubted')) as status_since`;

// When a report came into its list: sent, or out of the folder.
const LISTED_AT = sql`coalesce((select d.decided_at from report_doubt d where d.ticket_number = r.ticket_number
    and d.state in ('released', 'left')), r.sent_at)`;

// The assigned BPBD's area by its name: a regency's, else a province's, from the places in use.
const AREA_NAME = sql`coalesce(
    (select a.name from place_regency a join place_snapshot s on s.id = a.snapshot_id and s.active
      where a.code = t.assigned_area),
    (select a.province_name from place_regency a join place_snapshot s on s.id = a.snapshot_id and s.active
      where a.province_code = t.assigned_area limit 1),
    t.assigned_area) as assigned_name`;

// An officer took it out of the folder as a real report.
const CONFIRMED = sql`exists (select 1 from report_doubt d where d.ticket_number = r.ticket_number and d.state = 'released')`;

const DOUBT = sql`(select jsonb_build_object('enteredAt', d.entered_at, 'fresh', d.fresh_kinds)
    from report_doubt d where d.ticket_number = r.ticket_number and d.state = 'in') as doubt`;

// The level a report shows (decision 0021). Sampah is what sits in the folder. One an officer made a report again
// goes by what else is known of it, since the AI's reading of its words no longer counts: what confirms a report
// and what doubts its sender are the rule's (src/domain/level.ts). Any other read as no report that is in a list
// all the same is a doubted one there, until it is closed as not true with no life told at risk.
const LEVEL = sql`case when t.doubted then 'sampah'
    when ${CONFIRMED} then case
      when t.level_reasons -> 'supports' ?| array['otherPhones', 'freshPhoto', 'dataSeen'] then 'terkonfirmasi'
      when t.level_reasons -> 'against' ?| array['placeDoubted', 'invalidBefore', 'struck'] then 'diragukan'
      else 'belumTerkonfirmasi' end
    when t.level = 'sampah' and (t.status <> 'invalid' or t.triage_reasons ?| array['lifeAtRisk', 'lifeHeard']) then 'diragukan'
    else t.level end`;
const ASSIGNMENT = sql`t.assigned_area, ${AREA_NAME}, ${DOUBT}, ${CONFIRMED} as confirmed, t.triage_tier, t.triage_score, t.triage_reasons, ${LEVEL} as level`;

const SELECT = sql`select r.ticket_number, t.status, r.hazard_type, r.village_code, r.sent_at, v.fields,
    v.complete_percent, v.reporter_name, v.reporter_role, r.number_unverified, r.emergency, r.emergency_victims, r.alarm, ${OFFLINE},
    (select k.label from report_taker k where k.ticket_number = r.ticket_number and k.area = t.assigned_area) as taker, ${NEWS} as news,
    (select count(*) from draft_photo p where p.draft_id = r.draft_id) as photo_count, ${STATUS_SINCE}, ${ASSIGNMENT}
  from report r
  join ticket t on t.report_id = r.id
  join report_version v on v.report_id = r.id and v.version = ${LATEST}`;

// A count above zero in the newest version's values: not known and none are both left out (HF2).
const anyAbove = (...paths: Query[]): Query =>
  sql`exists (select 1 from report_version h where h.report_id = r.id and h.version = ${LATEST} and (${paths.reduce(
    (joined, path) => sql`${joined} or ${path}`,
  )}))`;

const HAS: Readonly<Record<Exclude<DeskHas, "doubted">, Query>> = {
  victims: anyAbove(
    // A reporter's Ya counts until a figure is known: then the figures tell.
    sql`h.fields #>> '{victims,value}' = 'yes' and not (
      coalesce(h.fields #>> '{dead,state}', '') in ('value', 'none') or
      coalesce(h.fields #>> '{missing,state}', '') in ('value', 'none') or
      coalesce(h.fields #>> '{injured,state}', '') in ('value', 'none'))`,
    sql`(h.fields #>> '{dead,value}')::numeric > 0`,
    sql`(h.fields #>> '{missing,value}')::numeric > 0`,
    sql`(h.fields #>> '{injured,value}')::numeric > 0`,
  ),
  displaced: anyAbove(sql`(h.fields #>> '{displacedPeople,value}')::numeric > 0`),
  houses: anyAbove(
    sql`(h.fields #>> '{housesHeavy,value}')::numeric > 0`,
    sql`(h.fields #>> '{housesModerate,value}')::numeric > 0`,
    sql`(h.fields #>> '{housesLight,value}')::numeric > 0`,
  ),
  photos: sql`exists (select 1 from draft_photo h where h.draft_id = r.draft_id)`,
  news: NEWS,
};

const whereAll = (parts: readonly Query[]): Query =>
  parts.reduce((joined, part, index) => (index === 0 ? sql` where ${part}` : sql`${joined} and ${part}`), empty);

// The filters as a where clause, with any further conditions a query needs. A report in the folder is in
// that folder alone; a search by its number finds it wherever it is.
function where(filters: QueueFilters, ...more: Query[]): Query {
  const parts: Query[] = [...regionParts(filters.scope), ...more];
  if (filters.status !== null) parts.push(sql`t.status = ${filters.status}`);
  if (filters.hazardType !== null) parts.push(sql`r.hazard_type = ${filters.hazardType}`);
  if (filters.sentFromMs !== null) parts.push(sql`${LISTED_AT} >= ${new Date(filters.sentFromMs)}`);
  if (filters.level !== null) parts.push(sql`${LEVEL} = ${filters.level}`);
  if (filters.has === "doubted") parts.push(sql`t.doubted`);
  else if (filters.has !== null) parts.push(HAS[filters.has]);
  if (filters.ticketNumber !== null) parts.push(sql`r.ticket_number = ${filters.ticketNumber}`);
  else if (filters.has !== "doubted") parts.push(sql`not t.doubted`);
  return whereAll(parts);
}

const queueRow = (found: QueueRecord): QueueRow => ({
  ticketNumber: found.ticket_number,
  status: found.status,
  hazardType: found.hazard_type,
  villageCode: found.village_code,
  sentAt: new Date(found.sent_at),
  states: found.fields as QueueRow["states"] | null as QueueRow["states"],
  completePercent: found.complete_percent,
  photoCount: found.photo_count,
  reporterName: found.reporter_name,
  reporterRole: found.reporter_role,
  numberUnverified: found.number_unverified === true,
  taker: found.taker,
  news: found.news === true,
  statusSince: new Date(found.status_since),
  emergency:
    found.emergency === null ? null : { kind: found.emergency, victims: found.emergency_victims as VictimAnswer },
  alarm: found.alarm,
  offline:
    found.offline_kept === true
      ? {
          savedAt: found.offline_saved_at === null ? null : new Date(found.offline_saved_at),
          late: found.offline_late === true,
        }
      : null,
  assignment: { area: found.assigned_area, name: found.assigned_name },
  doubt: found.doubt && { enteredAt: new Date(found.doubt.enteredAt), fresh: found.doubt.fresh },
  confirmed: found.confirmed,
  triage: { tier: found.triage_tier, score: found.triage_score, reasons: found.triage_reasons },
  level: found.level,
});

// The folder: what something new came to first, then the longest waiting.
const FOLDER_ORDER = sql`(select d.fresh_at is null from report_doubt d where d.ticket_number = r.ticket_number),
    (select coalesce(d.entered_at, d.checked_at) from report_doubt d where d.ticket_number = r.ticket_number),
    r.ticket_number`;
// Newest first; among new reports, the ones the desk can be least sure of come last, but for those an
// officer made real ones.
const LIST_ORDER = sql`${LISTED_AT} desc, r.ticket_number desc`;
const NEW_ORDER = sql`(t.triage_tier = 'rendah' and not ${CONFIRMED}), ${LIST_ORDER}`;

const orderOf = ({ has, status }: QueueFilters): Query => {
  if (has === "doubted") return FOLDER_ORDER;
  return status === "new" ? NEW_ORDER : LIST_ORDER;
};

// One page of sent reports, in their order, and how many match in all.
export async function queuePage(
  db: Database,
  filters: QueueFilters,
  offset: number,
  limit: number,
): Promise<{ rows: QueueRow[]; total: number }> {
  const filter = where(filters);
  const [found, counted] = await Promise.all([
    rows<QueueRecord>(db, sql`${SELECT}${filter} order by ${orderOf(filters)} limit ${limit} offset ${offset}`),
    row<{ total: number }>(
      db,
      sql`select count(*) as total from report r join ticket t on t.report_id = r.id${filter}`,
    ),
  ]);
  return { rows: found.map(queueRow), total: (counted as { total: number }).total };
}

type HistoryEvent =
  | "fieldCheck"
  | "actions"
  | "take"
  | "followUp"
  | "released"
  | "commentFigure"
  | "assigned"
  | "doubted"
  | "undoubted";

// What a check found and put right, what was done, or what the reporter added.
type HistoryDetail = {
  readonly result?: CheckResult;
  readonly changes?: readonly Change[];
  readonly actions?: readonly string[];
  readonly taker?: string;
  readonly code?: string;
  // The version the reporter's news made.
  readonly version?: number;
  // The BPBD Pusdalops gave the ticket to, by its area's name.
  readonly area?: string;
  // How the officer who let it out of the folder knew.
  readonly reason?: DoubtReason;
};

export type DeskReportRecord = QueueRow & {
  readonly reporterNumber: string;
  readonly numberKey: string;
  readonly ownerSlot: string;
  readonly officerRegency: string | null;
  readonly officerPosition: string | null;
  readonly history: readonly {
    readonly toStatus: TicketStatus;
    readonly atMs: number;
    readonly actorLabel: string | null;
    readonly note: string | null;
    readonly event: HistoryEvent | null;
    readonly detail: HistoryDetail | null;
  }[];
  // A line in another language comes with which one and its Indonesian. What Sigap turned down is there
  // only when the report told no story when it was sent.
  readonly reporterWords: readonly {
    readonly text: string;
    readonly language: string | null;
    readonly indonesian: string | null;
    readonly atMs: number;
    readonly refused: boolean;
  }[];
  readonly replies: readonly { readonly text: string; readonly atMs: number; readonly staffLabel: string }[];
  // Grows with every status change; a change names the one it read.
  readonly revision: number;
  readonly reportId: string;
  // When news of a life at risk came that no officer has opened since.
  readonly newsAlarmAt: Date | null;
  readonly handling: Handling;
  // The reporter asked to be told no more of this report.
  readonly newsStopped: boolean;
  // What its level rests on, as the rule kept it.
  readonly levelReasons: Reasons;
};

export async function deskReport(
  db: Database,
  scope: StaffScope,
  ticketNumber: string,
): Promise<DeskReportRecord | null> {
  const found = await row<
    QueueRecord & {
      draft_id: string;
      reporter_number: string;
      number_key: string;
      owner_slot: string;
      officer_regency: string | null;
      officer_position: string | null;
      revision: number;
      report_id: string;
      news_alarm_at: string | null;
      first_fields: unknown;
      level_reasons: Reasons;
    }
  >(
    db,
    sql`select r.ticket_number, t.status, r.hazard_type, r.village_code, r.sent_at, v.fields,
        v.complete_percent, v.reporter_name, v.reporter_role, r.number_unverified, r.emergency, r.emergency_victims, r.alarm, ${OFFLINE},
    (select k.label from report_taker k where k.ticket_number = r.ticket_number and k.area = t.assigned_area) as taker, ${NEWS} as news, r.draft_id, r.number_key, r.owner_slot, r.id as report_id, r.news_alarm_at, t.revision, ${ASSIGNMENT},
        (select f.fields from report_version f where f.report_id = r.id and f.version = 1) as first_fields,
        v.reporter_number, v.officer_regency, v.officer_position, t.level_reasons,
        (select count(*) from draft_photo p where p.draft_id = r.draft_id) as photo_count, ${STATUS_SINCE}
      from report r
      join ticket t on t.report_id = r.id
      join report_version v on v.report_id = r.id and v.version = ${LATEST}
      ${whereAll([sql`r.ticket_number = ${ticketNumber}`, ...regionParts(scope)])}`,
  );
  if (found === null) return null;
  const told = tellsAStory(found.first_fields as QueueRow["states"] | null as QueueRow["states"]);
  const [history, words, replies, handling, news] = await Promise.all([
    rows<{
      to_status: TicketStatus;
      at: string;
      actor_label: string | null;
      note: string | null;
      event: HistoryEvent | null;
      detail: unknown;
    }>(
      db,
      sql`select to_status, at, actor_label, note, event, detail from ticket_history where ticket_number = ${ticketNumber} order by at, id`,
    ),
    rows<{
      text_masked: string;
      text_language: string | null;
      text_indonesian: string | null;
      created_at: string;
      refused: boolean;
    }>(
      db,
      sql`select text_masked, text_language, text_indonesian, created_at, ${CHATTER} as refused from draft_message m
        where speaker = 'reporter' and (${NOT_REFUSED}${
          told ? empty : sql` or (m.draft_id = ${found.draft_id} and ${CHATTER})`
        }) and draft_id in (
          select ${found.draft_id}
          union all select d.id from report_draft d where d.follow_up_of = ${found.report_id} and d.state = 'sent')
        order by created_at, draft_id, seq`,
    ),
    rows<{ text: string; staff_label: string; at: string }>(
      db,
      sql`select text, staff_label, at from report_reply where ticket_number = ${ticketNumber} order by at, id`,
    ),
    handlingOf(db, ticketNumber),
    newsState(db, ticketNumber),
  ]);
  return {
    ...queueRow(found),
    reporterNumber: found.reporter_number,
    numberKey: found.number_key,
    ownerSlot: found.owner_slot,
    officerRegency: found.officer_regency,
    officerPosition: found.officer_position,
    history: history.map((one) => ({
      toStatus: one.to_status,
      atMs: Date.parse(one.at),
      actorLabel: one.actor_label,
      note: one.note,
      event: one.event,
      detail: one.detail as HistoryDetail | null,
    })),
    reporterWords: words.map((one) => ({
      text: one.text_masked,
      language: one.text_language,
      indonesian: one.text_indonesian,
      atMs: Date.parse(one.created_at),
      refused: one.refused,
    })),
    replies: replies.map((one) => ({ text: one.text, atMs: Date.parse(one.at), staffLabel: one.staff_label })),
    revision: found.revision,
    reportId: found.report_id,
    newsAlarmAt: found.news_alarm_at === null ? null : new Date(found.news_alarm_at),
    handling,
    newsStopped: news.stopped,
    levelReasons: found.level_reasons,
  };
}

type Move = { readonly from: TicketStatus; readonly to: TicketStatus; readonly note: string | null };

// The ticket moved from the status it is at; none in the folder moves but by a decision.
const moveRow = (ticketNumber: string, { from, to }: Move, at: Date): Query =>
  sql`update ticket set status = ${to}, revision = revision + 1, updated_at = ${at}
    where ticket_number = ${ticketNumber} and status = ${from} and not doubted`;

// Its history row, written only when the move before it changed the ticket.
const historyRow = (staff: StaffPrincipal, ticketNumber: string, { from, to, note }: Move, at: Date): Query =>
  sql`insert into ticket_history (ticket_number, from_status, to_status, actor, actor_id, actor_label, note, at)
    select ${ticketNumber}, ${from}, ${to}, 'staff', ${staff.staffId}, ${staff.label}, ${note}, ${at} where ${previousChangedOne}`;

const SEEN: Move = { from: "new", to: "seen", note: null };
const REVIEWED: Move = { from: "seen", to: "under_review", note: null };

// Opening a report: a ticket at "new" becomes "seen" with one history row by this officer, and
// the open is logged either way. When two officers open it at once only one moves it. One in the folder
// stays as it is. News that rang rings no more.
export async function markViewed(db: Database, staff: StaffPrincipal, ticketNumber: string, at: Date): Promise<void> {
  await atomically(db, [
    moveRow(ticketNumber, SEEN, at),
    historyRow(staff, ticketNumber, SEEN, at),
    historyNotice(ticketNumber, "status", at, IF_WRITTEN),
    sql`update report set news_alarm_at = null where ticket_number = ${ticketNumber} and news_alarm_at is not null`,
    actionRow(staff, ticketNumber, "view", at),
  ]);
}

// A regional officer asked for the reporter's identity: who, when and which report.
export async function logIdentityView(
  db: Database,
  staff: StaffPrincipal,
  ticketNumber: string,
  at: Date,
): Promise<void> {
  await run(db, actionRow(staff, ticketNumber, "identityView", at));
}

// A document of a report left the desk: who took it, when and which report.
export async function logDocument(db: Database, staff: StaffPrincipal, ticketNumber: string, at: Date): Promise<void> {
  await run(db, actionRow(staff, ticketNumber, "document", at));
}

// A report's tracking link given to staff to pass on: who asked, when and which report.
export async function logTrackingLink(
  db: Database,
  staff: StaffPrincipal,
  ticketNumber: string,
  at: Date,
): Promise<void> {
  await run(db, actionRow(staff, ticketNumber, "trackingLink", at));
}

// The ticket, its history row and the log together, or nothing: false when another officer
// changed the ticket after this one read it.
export async function moveTicket(
  db: Database,
  staff: StaffPrincipal,
  ticketNumber: string,
  move: Move & { readonly revision: number; readonly actions: readonly TakenAction[] },
  at: Date,
): Promise<boolean> {
  const { actions } = move;
  const done = await atomically(db, [
    sql`${moveRow(ticketNumber, move, at)} and revision = ${move.revision}`,
    historyRow(staff, ticketNumber, move, at),
    changedOne,
    historyNotice(ticketNumber, "status", at),
    actionRow(staff, ticketNumber, "status", at),
    // What is being done, told with the move that starts it.
    ...(actions.length === 0
      ? []
      : [
          historyEvent(staff, ticketNumber, move.to, actions, at),
          historyNotice(ticketNumber, "actions", at),
          ...actionRows(staff, ticketNumber, actions, at),
        ]),
  ]);
  return done !== null;
}

// A reply, kept as written. Writing one means the report was seen and is being looked at, so a
// ticket not yet under review moves there.
export async function addReply(
  db: Database,
  staff: StaffPrincipal,
  ticketNumber: string,
  text: string,
  at: Date,
): Promise<void> {
  await atomically(db, [
    moveRow(ticketNumber, SEEN, at),
    historyRow(staff, ticketNumber, SEEN, at),
    historyNotice(ticketNumber, "status", at, IF_WRITTEN),
    moveRow(ticketNumber, REVIEWED, at),
    historyRow(staff, ticketNumber, REVIEWED, at),
    historyNotice(ticketNumber, "status", at, IF_WRITTEN),
    sql`insert into report_reply (ticket_number, staff_id, staff_label, text, at)
      values (${ticketNumber}, ${staff.staffId}, ${staff.label}, ${text}, ${at})`,
    replyNotice(ticketNumber, at),
    actionRow(staff, ticketNumber, "reply", at),
  ]);
}

export type MapPoint = {
  readonly ticketNumber: string;
  readonly status: TicketStatus;
  readonly hazardType: string;
  readonly villageName: string;
  readonly precision: "gpsPoint" | "estimate" | "villageLevel";
  readonly emergency: boolean;
  readonly lat: number;
  readonly lon: number;
};

// Every filtered report as a point, newest first: its GPS reading, or for a village picked by
// search the centre of that village's outline in the active place snapshot. A report whose
// village has no outline there has no point to draw and is left out.
export async function mapPoints(db: Database, filters: QueueFilters, limit: number): Promise<MapPoint[]> {
  const found = await rows<{
    ticket_number: string;
    status: TicketStatus;
    hazard_type: string;
    village_name: string;
    precision: MapPoint["precision"];
    emergency: string | null;
    lat: number;
    lon: number;
  }>(
    db,
    sql`select r.ticket_number, t.status, r.hazard_type, r.emergency,
        (v.fields #>> '{place,value,villageName}') as village_name,
        (v.fields #>> '{place,value,precision}') as precision,
        coalesce((v.fields #>> '{place,value,point,lat}')::double precision, s.centre_lat) as lat,
        coalesce((v.fields #>> '{place,value,point,lon}')::double precision, s.centre_lon) as lon
      from report r
      join ticket t on t.report_id = r.id
      join report_version v on v.report_id = r.id and v.version = ${LATEST}
      left join place_snapshot p on p.active
      left join place_village_shape s on s.snapshot_id = p.id and s.code = r.village_code
      ${where(filters, sql`coalesce((v.fields #>> '{place,value,point,lat}')::double precision, s.centre_lat) is not null`)}
      order by r.sent_at desc, r.ticket_number desc limit ${limit}`,
  );
  return found.map((one) => ({
    ticketNumber: one.ticket_number,
    status: one.status,
    hazardType: one.hazard_type,
    villageName: one.village_name,
    precision: one.precision,
    emergency: one.emergency !== null,
    lat: one.lat,
    lon: one.lon,
  }));
}

export type DeskPhoto = {
  readonly id: string;
  readonly ticketNumber: string;
  readonly storeKey: string;
  readonly villageCode: string;
  readonly badge: KeptPhoto["badge"];
  readonly far: boolean;
  readonly takenAt: Date;
  readonly receivedAt: Date;
  readonly doubts: readonly GpsDoubt[];
};

type PhotoRow = {
  id: string;
  ticket_number: string;
  store_key: string;
  village_code: string;
  badge: DeskPhoto["badge"];
  far: boolean;
  taken_at: string;
  received_at: string;
  gps_doubts: GpsDoubt[] | null;
};

const PHOTO_SELECT = sql`select p.id, r.ticket_number, p.store_key, r.village_code, p.badge, p.far, p.taken_at, p.received_at,
    p.gps_doubts
  from draft_photo p
  join report r on r.draft_id = p.draft_id
  join ticket t on t.report_id = r.id`;

const deskPhoto = (one: PhotoRow): DeskPhoto => ({
  id: one.id,
  ticketNumber: one.ticket_number,
  storeKey: one.store_key,
  villageCode: one.village_code,
  badge: one.badge,
  far: one.far === true,
  // Every kept photo has a time: the camera's, the device reading's, or its upload.
  takenAt: new Date(one.taken_at),
  receivedAt: new Date(one.received_at),
  doubts: one.gps_doubts ?? [],
});

// Photos of the filtered sent reports, newest first.
export async function galleryPhotos(db: Database, filters: QueueFilters, limit: number): Promise<DeskPhoto[]> {
  const found = await rows<PhotoRow>(
    db,
    sql`${PHOTO_SELECT}${where(filters)} order by p.received_at desc, p.id limit ${limit}`,
  );
  return found.map(deskPhoto);
}

export async function reportPhotos(db: Database, ticketNumber: string): Promise<DeskPhoto[]> {
  const found = await rows<PhotoRow>(
    db,
    sql`${PHOTO_SELECT} where r.ticket_number = ${ticketNumber} order by p.received_at, p.id`,
  );
  return found.map(deskPhoto);
}

// A photo of a sent report; a draft's photo is not on the desk.
export async function sentPhoto(db: Database, scope: StaffScope, photoId: string): Promise<DeskPhoto | null> {
  const found = await row<PhotoRow>(
    db,
    sql`${PHOTO_SELECT}${whereAll([sql`p.id = ${photoId}`, ...regionParts(scope)])}`,
  );
  return found === null ? null : deskPhoto(found);
}

// How many reports the filters show, and how many each status, level, hazard type and holding would: each under
// every filter but its own, so a count says what picking it shows. The menu's lists are one at a time, so picking
// a status or a level leaves the other, and the folder.
export async function facetCounts(
  db: Database,
  filters: QueueFilters,
): Promise<{
  total: number;
  byStatus: Record<string, number>;
  byLevel: Record<string, number>;
  byHazard: Record<string, number>;
  byHas: Record<DeskHas, number>;
}> {
  const holding = async (has: DeskHas) => {
    const counted = await row<{ total: number }>(
      db,
      sql`select count(*) as total from report r join ticket t on t.report_id = r.id${where({ ...filters, has })}`,
    );
    return [has, (counted as { total: number }).total] as const;
  };
  const lists = where({ ...filters, status: null, level: null, has: filters.has === "doubted" ? null : filters.has });
  const counted = sql`count(*) as total from report r join ticket t on t.report_id = r.id`;
  const [shown, statuses, levels, hazards, ...holdings] = await Promise.all([
    row<{ total: number }>(db, sql`select ${counted}${where(filters)}`),
    rows<{ status: string; total: number }>(db, sql`select t.status, ${counted}${lists} group by t.status`),
    rows<{ level: string; total: number }>(db, sql`select ${LEVEL} as level, ${counted}${lists} group by 1`),
    rows<{ hazard_type: string; total: number }>(
      db,
      sql`select r.hazard_type, count(*) as total from report r join ticket t on t.report_id = r.id${where({ ...filters, hazardType: null })}
        group by r.hazard_type`,
    ),
    ...DESK_HAS.map(holding),
  ]);
  return {
    total: (shown as { total: number }).total,
    byStatus: Object.fromEntries(statuses.map((one) => [one.status, one.total])),
    byLevel: Object.fromEntries(levels.map((one) => [one.level, one.total])),
    byHazard: Object.fromEntries(hazards.map((one) => [one.hazard_type, one.total])),
    byHas: Object.fromEntries(holdings) as Record<DeskHas, number>,
  };
}
