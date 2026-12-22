import type { Level } from "../../domain/forecast";
import { type Rise, WARNING_HAZARDS } from "../../domain/warnings";
import { atomically, type Database, inTurn, row, rows, run, sql } from "../../platform/database";

// A regency may have a million phones: its steps run one after another, each for as long as it takes.
const QUEUEING = "warnings queueing";
const UNHURRIED = [inTurn(QUEUEING), sql`select set_config('statement_timeout', '0', true)`];

export type SubscriptionRow = {
  readonly district_code: string;
  readonly district_name: string;
  readonly hazards: number;
  readonly threshold: number;
};

export type WarningChoice = {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
  readonly districts: readonly { readonly code: string; readonly name: string }[];
  readonly hazards: number;
  readonly threshold: number;
};

export const subscriptionsOf = (db: Database, endpoint: string) =>
  rows<SubscriptionRow>(
    db,
    sql`select district_code, district_name, hazards, threshold from warning_subscription
      where endpoint = ${endpoint} order by district_code`,
  );

// A count always answers one row.
export const subscriberCount = async (db: Database) =>
  ((await row(db, sql`select count(distinct endpoint) as n from warning_subscription`)) as { n: number }).n;

// The phone's whole choice replaces what it had: districts left out are dropped.
export async function keepChoice(db: Database, choice: WarningChoice, at: Date): Promise<void> {
  const codes = JSON.stringify(choice.districts.map((district) => district.code));
  await atomically(db, [
    sql`delete from warning_subscription where endpoint = ${choice.endpoint}
      and district_code not in (select jsonb_array_elements_text(${codes}::jsonb))`,
    ...choice.districts.map(
      (district) => sql`insert into warning_subscription (endpoint, p256dh, auth, district_code, regency_code,
          district_name, hazards, threshold, created_at)
        values (${choice.endpoint}, ${choice.p256dh}, ${choice.auth}, ${district.code}, ${district.code.slice(0, 5)},
          ${district.name}, ${choice.hazards}, ${choice.threshold}, ${at})
        on conflict (endpoint, district_code) do update set p256dh = excluded.p256dh, auth = excluded.auth,
          district_name = excluded.district_name, hazards = excluded.hazards, threshold = excluded.threshold`,
    ),
  ]);
}

export const stopWarnings = (db: Database, endpoint: string) =>
  run(db, sql`delete from warning_subscription where endpoint = ${endpoint}`);

export async function sentLevels(db: Database): Promise<Map<string, number>> {
  const found = await rows<{ regency_code: string; hazard: string; date: string; level: number }>(
    db,
    sql`select regency_code, hazard, date, level from warning_sent`,
  );
  return new Map(found.map((one) => [`${one.regency_code}|${one.hazard}|${one.date}`, one.level]));
}

// What the sender no longer needs goes: days past, and warnings queued before this and still not told, or all of
// them while paused. A rise some phones were still waiting to hear of is no longer kept as sent, so the outlook of
// the moment decides anew who hears of it; the phones already told are not told again.
export const sweepWarnings = (db: Database, today: string, queuedBefore: Date) =>
  atomically(db, [
    ...UNHURRIED,
    sql`delete from warning_sent where date < ${today}`,
    sql`delete from warning_daily where wib_date < ${today} and coalesce(date, wib_date) < ${today}`,
    sql`with dropped as (
        delete from warning_queue where date < ${today} or queued_at <= ${queuedBefore}
        returning regency_code, hazard, date
      )
      delete from warning_sent where (regency_code, hazard, date) in (select distinct regency_code, hazard, date from dropped)`,
  ]);

const APPLE_PHONES = "https://api.push.apple.com/3/device/%";

// A regency's rises, queued for its phones and kept as sent, together or not at all. A phone hears of one: of its
// hazards, at or past its level, the highest and soonest, and none it was told of today or of that day before.
// However many of its districts it picked, it is one phone. One still waiting to hear of the same hazard hears of the
// higher of the two.
export async function queueRises(db: Database, rises: readonly Rise[], today: string, at: Date, apple: boolean) {
  const [first] = rises as readonly [Rise, ...Rise[]];
  const bits = new Map<string, number>(WARNING_HAZARDS);
  const told = JSON.stringify(
    rises.map(({ hazard, date, level }, place) => ({ hazard, date, level, place, bit: bits.get(hazard) })),
  );
  const RISES = sql`jsonb_to_recordset(${told}::jsonb) as r(hazard text, date date, level int, place int, bit int)`;
  await atomically(db, [
    ...UNHURRIED,
    sql`insert into warning_queue (device, regency_code, hazard, date, level, regency_name, endpoint, queued_at, due_at)
      select distinct on (p.device) p.device, ${first.regencyCode}, r.hazard, r.date, r.level, ${first.regencyName},
        p.endpoint, ${at}, ${at}
      from (
        select left(encode(sha256(convert_to(endpoint, 'UTF8')), 'hex'), 16) as device, endpoint,
          max(hazards) as hazards, min(threshold) as threshold
        from warning_subscription
        where regency_code = ${first.regencyCode} and (${apple} or endpoint not like ${APPLE_PHONES})
        group by endpoint
      ) p join ${RISES} on r.bit & p.hazards <> 0 and r.level >= p.threshold
      where not exists (
        select from warning_daily d
        where d.device = p.device and d.regency_code = ${first.regencyCode} and d.hazard = r.hazard
          and (d.wib_date = ${today} or (d.date = r.date and d.level >= r.level))
      )
      order by p.device, r.level desc, r.date, r.place
      on conflict (device, regency_code, hazard) do update set date = excluded.date, level = excluded.level,
        queued_at = excluded.queued_at, due_at = excluded.due_at, tries = 0
        where excluded.level > warning_queue.level`,
    sql`insert into warning_sent (regency_code, hazard, date, level)
      select ${first.regencyCode}, r.hazard, r.date, r.level from ${RISES}
      on conflict (regency_code, hazard, date) do update set level = greatest(warning_sent.level, excluded.level)`,
  ]);
}

export type QueuedRow = {
  readonly device: string;
  readonly regency_code: string;
  readonly regency_name: string;
  readonly hazard: string;
  readonly date: string;
  readonly level: Level;
  readonly endpoint: string;
  readonly tries: number;
  // Null once the phone no longer asks for this regency.
  readonly p256dh: string | null;
  readonly auth: string | null;
};

// The next warnings of this level, this process's alone until the time given: another takes others, and these too
// once it has passed, should this process end before it says what came of them.
export const takeQueued = (db: Database, level: Level, most: number, today: string, now: Date, until: Date) =>
  rows<QueuedRow>(
    db,
    sql`with picked as (
        select device, regency_code, hazard from warning_queue
        where level = ${level} and due_at <= ${now} and date >= ${today}
        order by due_at limit ${most} for update skip locked
      ), taken as (
        update warning_queue q set due_at = ${until}, tries = q.tries + 1 from picked p
        where (q.device, q.regency_code, q.hazard) = (p.device, p.regency_code, p.hazard)
        returning q.*
      )
      select t.device, t.regency_code, t.regency_name, t.hazard, t.date, t.level, t.endpoint, t.tries, s.p256dh, s.auth
      from taken t left join lateral (
        select p256dh, auth from warning_subscription
        where endpoint = t.endpoint and regency_code = t.regency_code limit 1
      ) s on true`,
  );

// What came of the warnings taken: told, given up, the phone gone for good, or to be tried again at a time.
export type Outcome = QueuedRow & { readonly kind: "told" | "dropped" | "gone" | "again"; readonly dueAt?: Date };

export async function settleQueued(db: Database, outcomes: readonly Outcome[], today: string): Promise<void> {
  const done = JSON.stringify(
    outcomes.map(({ device, regency_code, hazard, date, level, kind, dueAt }) => ({
      device,
      regency_code,
      hazard,
      date,
      level,
      kind,
      due_at: dueAt ?? null,
    })),
  );
  const gone = JSON.stringify(outcomes.filter((one) => one.kind === "gone").map((one) => one.endpoint));
  const OF = sql`jsonb_to_recordset(${done}::jsonb)
    as o(device text, regency_code text, hazard text, date date, level int, kind text, due_at timestamptz)`;
  const SAME = sql`(q.device, q.regency_code, q.hazard, q.date, q.level) = (o.device, o.regency_code, o.hazard, o.date, o.level)`;
  await atomically(db, [
    inTurn(`warnings told ${outcomes[0]?.device}`),
    sql`insert into warning_daily (device, regency_code, hazard, wib_date, date, level)
      select o.device, o.regency_code, o.hazard, ${today}, o.date, o.level from ${OF} where o.kind = 'told'
      on conflict (device, regency_code, hazard, wib_date) do update set date = excluded.date, level = excluded.level`,
    sql`delete from warning_subscription where endpoint in (select jsonb_array_elements_text(${gone}::jsonb))`,
    sql`delete from warning_queue q using ${OF} where ${SAME} and o.kind <> 'again'`,
    sql`update warning_queue q set due_at = o.due_at from ${OF} where ${SAME} and o.kind = 'again'`,
  ]);
}

export type PauseRow = { readonly paused: boolean; readonly staff_label: string; readonly at: string };

export const latestPause = (db: Database) =>
  row<PauseRow>(db, sql`select paused, staff_label, at from warning_pause order by id desc limit 1`);

export const setPause = (
  db: Database,
  paused: boolean,
  staff: { readonly staffId: string; readonly label: string },
  at: Date,
) =>
  run(
    db,
    sql`insert into warning_pause (paused, staff_id, staff_label, at)
      values (${paused}, ${staff.staffId}, ${staff.label}, ${at})`,
  );
