import type { Backing, BackingState, HazardGroup, Signal } from "../../domain/backing";
import type { EmergencyKind } from "../../domain/emergency";
import type { FieldStates, PlaceValue } from "../../domain/fieldState";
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
  readonly states: FieldStates;
  // Its own point, else its village's centre; null when neither is known.
  readonly point: Point | null;
  readonly triage: Pick<Triage, "tier" | "base" | "reasons">;
  // It told a story when it was sent, or is an emergency: what Sigap turned down is no part of it.
  readonly told: boolean;
  // Raised by one tap, with no words for an AI to read.
  readonly oneTap: boolean;
  // Its sender typed something the AI reads, not only tapped.
  readonly wrote: boolean;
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
  fields: unknown;
  lat: number | null;
  lon: number | null;
  triage_tier: Triage["tier"];
  triage_base: number;
  triage_reasons: Triage["reasons"];
  emergency: EmergencyKind | null;
  first_fields: unknown;
  wrote: boolean;
  level_reasons: Reasons;
  privacy_version: number;
};

// The same as `told` below (tellsAStory, or an emergency), as a condition.
const TOLD = sql`(r.emergency is not null or coalesce((${FIRST} #>> '{chronology,state}') = 'value'
    and jsonb_typeof(${FIRST} #> '{chronology,value,note}') is distinct from 'null', false))`;
// Its sender wrote something the AI reads, by the rule of reporterLines: a line the chat's AI read that Sigap
// took, or, where the report tells no story, one it turned down as no report.
const WROTE = sql`exists (select 1 from draft_message m where m.draft_id = r.draft_id and m.speaker = 'reporter'
    and m.text_language is not null and (${NOT_REFUSED} or (${CHATTER} and not ${TOLD})))`;

export const BACKED = sql`select r.id, r.ticket_number, r.draft_id, r.hazard_type, r.district_code, r.sent_at, r.owner_slot, r.number_key, v.fields,
    coalesce((v.fields #>> '{place,value,point,lat}')::float8, s.centre_lat) as lat,
    coalesce((v.fields #>> '{place,value,point,lon}')::float8, s.centre_lon) as lon,
    t.triage_tier, t.triage_base, t.triage_reasons, t.revision, t.doubted, r.emergency, ${FIRST} as first_fields,
    ${WROTE} as wrote, t.level_reasons, v.privacy_version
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
  states: found.fields as FieldStates | null as FieldStates,
  point: found.lat === null || found.lon === null ? null : { lat: found.lat, lon: found.lon },
  triage: { tier: found.triage_tier, base: found.triage_base, reasons: found.triage_reasons },
  told: found.emergency !== null || tellsAStory(found.first_fields as FieldStates | null as FieldStates),
  oneTap: found.emergency === "oneTap",
  wrote: found.wrote,
  levelReasons: found.level_reasons,
  privacyVersion: found.privacy_version,
});

// Reports sent after a time that were not checked since another, those never checked first.
export async function reportsToBack(
  db: Database,
  { sentAfter, checkedBefore, limit }: { sentAfter: Date; checkedBefore: Date; limit: number },
): Promise<BackedReport[]> {
  const found = await rows<BackedRow>(
    db,
    sql`${BACKED} where r.sent_at > ${sentAfter} and (b.checked_at is null or b.checked_at < ${checkedBefore})
      order by b.checked_at nulls first, r.sent_at limit ${limit}`,
  );
  return found.map(backedOf);
}

// Reports sent after a time that the AI is asked about once more: one whose only reading that can be used doubts
// it, and one whose written words it was asked about and gave none that can be used; with `unasked`, also one it
// was never asked about although its sender wrote something. One whose asking failed since `failedAfter` is left
// for a later run, and one that failed `tries` times for good.
export async function readOnce(
  db: Database,
  {
    sentAfter,
    failedAfter,
    tries,
    limit,
    unasked,
  }: { sentAfter: Date; failedAfter: Date; tries: number; limit: number; unasked: boolean },
): Promise<BackedReport[]> {
  const usable = sql`from report_reading g where g.report_id = r.id and g.reading is not null`;
  const failed = sql`from report_reading g where g.report_id = r.id and g.reading is null`;
  const found = await rows<BackedRow>(
    db,
    sql`${BACKED} where r.sent_at > ${sentAfter}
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
