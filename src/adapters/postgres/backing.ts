import type { Backing, BackingState, HazardGroup, Signal } from "../../domain/backing";
import type { EmergencyKind } from "../../domain/emergency";
import type { FieldStates, PlaceValue } from "../../domain/fieldState";
import { FOLLOW_UP } from "../../domain/followUp";
import type { Point } from "../../domain/geo";
import { DOUBTING, type Reasons } from "../../domain/level";
import { type StrikeSubject, strikeSubject } from "../../domain/strikes";
import { rescored, type Triage } from "../../domain/triage";
import { tellsAStory } from "../../domain/triageRequest";
import type { QuakePick } from "../../domain/turn/content";
import { atomically, type Database, empty, type Query, row, rows, sql } from "../../platform/database";
import type { ReportAnswer } from "../../ports/signals";
import { CHATTER, NOT_REFUSED } from "./drafts";

const LATEST = sql`(select max(m.version) from report_version m where m.report_id = r.id)`;
// The fields a report was sent with.
const FIRST = sql`(select f.fields from report_version f where f.report_id = r.id and f.version = 1)`;

// A report as its backing is looked up: where it is, when, and who sent it.
export type BackedReport = {
  readonly reportId: string;
  readonly ticketNumber: string;
  // The ticket as it was read: a change made since is seen before the report is set aside.
  readonly revision: number;
  // Set aside in the folder now.
  readonly inFolder: boolean;
  readonly draftId: string;
  readonly hazardType: string;
  readonly districtCode: string;
  readonly sentMs: number;
  readonly sender: StrikeSubject;
  readonly numberKey: string;
  readonly network: string | null;
  readonly states: FieldStates;
  // Its own point, else its village's centre; null when neither is known.
  readonly point: Point | null;
  readonly triage: Pick<Triage, "tier" | "base" | "reasons">;
  // It told a story when it was sent, or is an emergency: what Sigap turned down is no part of it.
  readonly told: boolean;
  // Raised by one tap, with no words of its own for an AI to read.
  readonly oneTap: boolean;
  // Its sender typed something the AI reads, when they sent it or in news since, not only tapped.
  readonly wrote: boolean;
  // They typed in news sent since, and the AI was never asked about any words of theirs.
  readonly newsUnread: boolean;
  // When its sender last told something: sent it, or its newest news.
  readonly toldMs: number;
  // What its level rests on.
  readonly levelReasons: Reasons;
  // The privacy text its sender agreed to.
  readonly privacyVersion: number;
};

export type BackedRow = {
  id: string;
  ticket_number: string;
  revision: number;
  doubted: boolean;
  draft_id: string;
  hazard_type: string;
  district_code: string;
  sent_at: string;
  owner_slot: string;
  number_key: string;
  network: string | null;
  fields: unknown;
  lat: number | null;
  lon: number | null;
  triage_tier: Triage["tier"];
  triage_base: number;
  triage_reasons: Triage["reasons"];
  emergency: EmergencyKind | null;
  first_fields: unknown;
  wrote: boolean;
  news_unread: boolean;
  told_at: string;
  level_reasons: Reasons;
  privacy_version: number;
};

// The same as `told` below (tellsAStory, or an emergency), as a condition.
const TOLD = sql`(r.emergency is not null or coalesce((${FIRST} #>> '{chronology,state}') = 'value'
    and jsonb_typeof(${FIRST} #> '{chronology,value,note}') is distinct from 'null', false))`;
// Its sender wrote something the AI reads, by the rule of reporterLines: a line the chat's AI read that Sigap
// took, or, where the report tells no story, one it turned down as no report; or a line it took in news sent since.
const TYPED = sql`m.speaker = 'reporter' and m.text_language is not null`;
const WROTE_FIRST = sql`exists (select 1 from draft_message m where m.draft_id = r.draft_id and ${TYPED}
    and (${NOT_REFUSED} or (${CHATTER} and not ${TOLD})))`;
const WROTE_NEWS = sql`exists (select 1 from report_draft d join draft_message m on m.draft_id = d.id
    where d.follow_up_of = r.id and d.state = 'sent' and ${TYPED} and ${NOT_REFUSED})`;
const WROTE = sql`(${WROTE_FIRST} or ${WROTE_NEWS})`;
const TOLD_AT = sql`(select coalesce(max(n.at), r.sent_at) from ticket_history n
    where n.ticket_number = r.ticket_number and n.event = 'followUp')`;

export const BACKED = sql`select r.id, r.ticket_number, r.draft_id, r.hazard_type, r.district_code, r.sent_at, r.owner_slot, r.number_key, r.network, v.fields,
    coalesce((v.fields #>> '{place,value,point,lat}')::float8, s.centre_lat) as lat,
    coalesce((v.fields #>> '{place,value,point,lon}')::float8, s.centre_lon) as lon,
    t.triage_tier, t.triage_base, t.triage_reasons, t.revision, t.doubted, r.emergency, ${FIRST} as first_fields,
    ${WROTE} as wrote, ${TOLD_AT} as told_at, t.level_reasons,
    ${WROTE_NEWS} and not exists (select 1 from report_reading g where g.report_id = r.id) as news_unread, v.privacy_version
  from report r
  join ticket t on t.report_id = r.id
  join report_version v on v.report_id = r.id and v.version = ${LATEST}
  left join place_snapshot p on p.active
  left join place_village_shape s on s.snapshot_id = p.id and s.code = r.village_code
  left join report_backing b on b.report_id = r.id`;

export const backedOf = (found: BackedRow): BackedReport => ({
  reportId: found.id,
  ticketNumber: found.ticket_number,
  revision: found.revision,
  inFolder: found.doubted,
  draftId: found.draft_id,
  hazardType: found.hazard_type,
  districtCode: found.district_code,
  sentMs: Date.parse(found.sent_at),
  sender: strikeSubject({ ownerSlot: found.owner_slot, numberKey: found.number_key }),
  numberKey: found.number_key,
  network: found.network,
  states: found.fields as FieldStates | null as FieldStates,
  point: found.lat === null || found.lon === null ? null : { lat: found.lat, lon: found.lon },
  triage: { tier: found.triage_tier, base: found.triage_base, reasons: found.triage_reasons },
  told: found.emergency !== null || tellsAStory(found.first_fields as FieldStates | null as FieldStates),
  oneTap: found.emergency === "oneTap",
  wrote: found.wrote,
  newsUnread: found.news_unread,
  toldMs: Date.parse(found.told_at),
  levelReasons: found.level_reasons,
  privacyVersion: found.privacy_version,
});

// Reports sent after a time that were not checked since another: those never checked first or, with `after`, in the
// order they were sent from the one after that report on, and past the newest the oldest again.
export async function reportsToBack(
  db: Database,
  {
    sentAfter,
    checkedBefore,
    limit,
    after,
  }: {
    sentAfter: Date;
    checkedBefore: Date;
    limit: number;
    after?: { readonly sentMs: number; readonly ticketNumber: string };
  },
): Promise<BackedReport[]> {
  const order =
    after === undefined
      ? sql`b.checked_at nulls first, r.sent_at`
      : sql`(r.sent_at, r.ticket_number) <= (${new Date(after.sentMs)}, ${after.ticketNumber}), r.sent_at, r.ticket_number`;
  const found = await rows<BackedRow>(
    db,
    sql`${BACKED} where r.sent_at > ${sentAfter} and (b.checked_at is null or b.checked_at < ${checkedBefore})
      order by ${order} limit ${limit}`,
  );
  return found.map(backedOf);
}

// Reports whose sender told something after a time, the report or its news, that the AI is asked about once more: one
// whose only reading that can be used doubts it, and one whose written words it was asked about and gave none that can
// be used; with `unasked`, also one it was never asked about although its sender wrote something. One whose asking
// failed since `failedAfter` is left for a later run, and one that failed `tries` times for good.
export async function readOnce(
  db: Database,
  {
    toldAfter,
    failedAfter,
    tries,
    limit,
    unasked,
  }: { toldAfter: Date; failedAfter: Date; tries: number; limit: number; unasked: boolean },
): Promise<BackedReport[]> {
  const usable = sql`from report_reading g where g.report_id = r.id and g.reading is not null`;
  const failed = sql`from report_reading g where g.report_id = r.id and g.reading is null`;
  const found = await rows<BackedRow>(
    db,
    sql`${BACKED} where r.sent_at > ${new Date(toldAfter.getTime() - FOLLOW_UP.windowMs)} and ${TOLD_AT} > ${toldAfter}
        and case (select count(*) ${usable})
          when 0 then exists (select 1 ${failed})${unasked ? sql` or ${WROTE}` : empty}
          when 1 then (select g.reading ->> 'reading' ${usable} order by g.id limit 1)
            in (select jsonb_array_elements_text(${DOUBTING}))
          else false end
        and (select count(*) ${failed}) < ${tries}
        and not exists (select 1 ${failed} and g.asked_at > ${failedAfter})
      order by r.sent_at limit ${limit}`,
  );
  return found.map(backedOf);
}

export async function backedReport(db: Database, ticketNumber: string): Promise<BackedReport> {
  return backedOf((await row<BackedRow>(db, sql`${BACKED} where r.ticket_number = ${ticketNumber}`)) as BackedRow);
}

// Where a report being sent is: its own point, else its village's centre; null when neither is known.
export async function pointOf(db: Database, states: FieldStates, villageCode: string): Promise<Point | null> {
  const own = (states.place as { readonly value: PlaceValue }).value.point;
  if (own) return { lat: own.lat, lon: own.lon };
  const centre = await row<{ lat: number; lon: number }>(
    db,
    sql`select s.centre_lat as lat, s.centre_lon as lon from place_village_shape s
      join place_snapshot p on p.id = s.snapshot_id and p.active where s.code = ${villageCode}`,
  );
  return centre && { lat: centre.lat, lon: centre.lon };
}

// What people say for a report, beside the data.
export type People = { readonly otherPhones: boolean; readonly freshPhoto: boolean };

export const keepBacking = (
  reportId: string,
  { rules, group, backing }: ReportAnswer,
  people: People,
  at: Date,
): Query =>
  sql`insert into report_backing (report_id, checked_at, rules, state, result)
    values (${reportId}, ${at}, ${rules}, ${backing.state}, ${{ ...backing, group, people }})
    on conflict (report_id) do update set checked_at = excluded.checked_at, rules = excluded.rules,
      state = excluded.state, result = excluded.result`;

// The people alone, beside what the data last said; a report no data was asked about yet keeps none.
export const keepPeople = (reportId: string, people: People): Query =>
  sql`update report_backing set result = jsonb_set(result, '{people}', ${people}::jsonb) where report_id = ${reportId}`;

// How sure the report is, with what the data and the AI say now; unless news changed it since it was read.
export function keepScore({ reportId, triage }: BackedReport, answer: ReportAnswer): Query {
  const now = rescored(triage, { ...answer, state: answer.backing.state });
  return sql`update ticket set triage_tier = ${now.tier}, triage_score = ${now.score}, triage_base = ${now.base},
      triage_reasons = ${JSON.stringify(now.reasons)}
    where report_id = ${reportId} and triage_reasons = ${JSON.stringify(triage.reasons)}`;
}

// The quake the rule found. What the reporter picked or an officer set stays.
export const keepTie = (reportId: string, quake: Signal, sure: boolean, at: Date): Query =>
  sql`insert into report_quake (report_id, made_by, sure, quake, at) values (${reportId}, 'rule', ${sure}, ${quake}, ${at})
    on conflict (report_id) do update set sure = excluded.sure, quake = excluded.quake, at = excluded.at
    where report_quake.made_by = 'rule'`;

// What the reporter answered in the chat: the quake they felt, or that it was another or they are not sure.
export const pickedTie = (reportId: string, { offers, answer }: QuakePick, at: Date): Query => {
  const quake = typeof answer === "number" ? (offers[answer] as QuakePick["offers"][number]).quake : null;
  return sql`insert into report_quake (report_id, made_by, sure, quake, answer, at)
    values (${reportId}, 'reporter', ${quake !== null}, ${quake}, ${quake === null ? answer : null}, ${at})`;
};

// The quake an officer set, or none: the rule no longer changes it.
export const setTie = (reportId: string, quake: Signal | null, staffLabel: string, at: Date): Query =>
  sql`insert into report_quake (report_id, made_by, sure, quake, staff_label, at)
    values (${reportId}, 'officer', ${quake !== null}, ${quake}, ${staffLabel}, ${at})
    on conflict (report_id) do update set made_by = 'officer', sure = excluded.sure, quake = excluded.quake,
      answer = null, staff_label = excluded.staff_label, at = excluded.at`;

export const saveAll = (db: Database, queries: readonly Query[]) => atomically(db, queries);

export type KeptBacking = {
  readonly checkedAt: Date;
  readonly state: BackingState;
  readonly result: Backing & { readonly group: HazardGroup; readonly people: People };
};

// What was last found to stand behind a report; null before its first check.
export async function backingOfReport(db: Database, reportId: string): Promise<KeptBacking | null> {
  const found = await row<{ checked_at: string; state: BackingState; result: KeptBacking["result"] }>(
    db,
    sql`select checked_at, state, result from report_backing where report_id = ${reportId}`,
  );
  return found === null ? null : { checkedAt: new Date(found.checked_at), state: found.state, result: found.result };
}

export type QuakeTie = {
  readonly madeBy: "reporter" | "rule" | "officer";
  readonly sure: boolean;
  readonly quake: Signal | null;
  readonly answer: "other" | "unsure" | null;
  readonly staffLabel: string | null;
  readonly at: Date;
};

export async function quakeOfReport(db: Database, reportId: string): Promise<QuakeTie | null> {
  const found = await row<{
    made_by: QuakeTie["madeBy"];
    sure: boolean;
    quake: Signal | null;
    answer: QuakeTie["answer"];
    staff_label: string | null;
    at: string;
  }>(db, sql`select made_by, sure, quake, answer, staff_label, at from report_quake where report_id = ${reportId}`);
  return found === null
    ? null
    : {
        madeBy: found.made_by,
        sure: found.sure,
        quake: found.quake,
        answer: found.answer,
        staffLabel: found.staff_label,
        at: new Date(found.at),
      };
}
