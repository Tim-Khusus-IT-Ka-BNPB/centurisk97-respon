import type { StrikeReason, StrikeSubject } from "../../domain/strikes";
import { type Database, type Query, row, rows, run, sql } from "../../platform/database";

// What the desk is told of the sender; null for what was not said or not known.
export type Seen = {
  readonly device: string | null;
  readonly area: string | null;
  readonly network: string | null;
};

export type NewStrike = StrikeSubject &
  Seen & {
    readonly id: string;
    readonly numberKey: string;
    readonly reason: StrikeReason;
    readonly textMasked: string;
  };

export type NewBlock = StrikeSubject & {
  readonly id: string;
  readonly numberKey: string;
  readonly endsAt: Date;
  // The officer's label; null for a block the strikes made.
  readonly blockedBy: string | null;
};

export const addStrike = (strike: NewStrike, at: Date): Query =>
  sql`insert into strike (id, subject, subject_key, number_key, reason, text_masked, at, device, area, network)
    values (${strike.id}, ${strike.subject}, ${strike.key}, ${strike.numberKey}, ${strike.reason},
      ${strike.textMasked}, ${at}, ${strike.device}, ${strike.area}, ${strike.network})`;

// A block for a subject no block holds yet: two strikes landing at once make one block, not two.
export const addBlock = (block: NewBlock, at: Date): Query =>
  sql`insert into chat_block (id, subject, subject_key, number_key, starts_at, ends_at, blocked_by)
    select ${block.id}, ${block.subject}, ${block.key}, ${block.numberKey}, ${at}, ${block.endsAt}, ${block.blockedBy}
    where not exists (select 1 from chat_block where subject = ${block.subject} and subject_key = ${block.key}
      and lifted_at is null and starts_at <= ${at} and ends_at > ${at})`;

// When the block holding a draft's device or number ends; null when none holds it now. A signed-in
// draft has no device, so only its number can hold it.
export async function blockedUntil(
  db: Database,
  deviceId: string | null,
  numberKey: string,
  now: Date,
): Promise<Date | null> {
  const found = await row<{ ends_at: string }>(
    db,
    sql`select ends_at from chat_block
      where lifted_at is null and starts_at <= ${now} and ends_at > ${now}
        and ((subject = 'device' and subject_key = ${deviceId}) or (subject = 'number' and subject_key = ${numberKey}))
      order by ends_at desc limit 1`,
  );
  return found === null ? null : new Date(found.ends_at);
}

// When the subject's latest block up to now began, and its latest one an officer did not lift (only
// those make a repeat); null for none.
export async function blockStarts(
  db: Database,
  subject: StrikeSubject,
  now: Date,
): Promise<{ readonly latestMs: number | null; readonly keptMs: number | null }> {
  const found = (await row<{ latest: string | null; kept: string | null }>(
    db,
    sql`select max(starts_at) as latest, max(starts_at) filter (where lifted_at is null) as kept from chat_block
      where subject = ${subject.subject} and subject_key = ${subject.key} and starts_at <= ${now}`,
  )) as { latest: string | null; kept: string | null };
  const ms = (value: string | null) => (value === null ? null : Date.parse(value));
  return { latestMs: ms(found.latest), keptMs: ms(found.kept) };
}

// Strikes of a subject after one time, up to another.
export async function strikesAfter(db: Database, subject: StrikeSubject, since: Date, now: Date): Promise<number> {
  const found = await row<{ count: number }>(
    db,
    sql`select count(*)::int as count from strike
      where subject = ${subject.subject} and subject_key = ${subject.key} and at > ${since} and at <= ${now}`,
  );
  return (found as { count: number }).count;
}

// The desk shows this many of a subject's strikes, newest first, and how many there were.
const STRIKES_SHOWN = 10;

export type StrikeRecord = Seen & {
  readonly id: string;
  readonly subject: StrikeSubject["subject"];
  readonly subjectKey: string;
  readonly numberKey: string;
  readonly number: string | null;
  readonly reason: StrikeReason;
  readonly textMasked: string;
  readonly at: Date;
  // How many strikes its subject had in the time asked.
  readonly total: number;
};

// No block holds the strike's subject now.
const unheld = (now: Date) =>
  sql`not exists (select 1 from chat_block b where b.subject = s.subject and b.subject_key = s.subject_key
    and b.lifted_at is null and b.starts_at <= ${now} and b.ends_at > ${now})`;

// How many devices and accounts were struck since a time with no block holding them now.
export async function flaggedCount(db: Database, since: Date, now: Date): Promise<number> {
  const found = await row<{ count: number }>(
    db,
    sql`select count(distinct (s.subject, s.subject_key))::int as count from strike s
      where s.at > ${since} and s.at <= ${now} and ${unheld(now)}`,
  );
  return (found as { count: number }).count;
}

// One page of those, the one struck last first.
export async function flaggedSubjects(
  db: Database,
  since: Date,
  now: Date,
  offset: number,
  limit: number,
): Promise<StrikeSubject[]> {
  const found = await rows<{ subject: StrikeSubject["subject"]; subject_key: string }>(
    db,
    sql`select s.subject, s.subject_key from strike s
      where s.at > ${since} and s.at <= ${now} and ${unheld(now)}
      group by s.subject, s.subject_key order by max(s.at) desc, s.subject, s.subject_key
      limit ${limit} offset ${offset}`,
  );
  return found.map((one) => ({ subject: one.subject, key: one.subject_key }));
}

// The latest strikes of these subjects since a time, newest first, with the number each was typed under.
export async function strikesOf(
  db: Database,
  subjects: readonly StrikeSubject[],
  since: Date,
  now: Date,
): Promise<StrikeRecord[]> {
  const found = await rows<{
    id: string;
    subject: StrikeSubject["subject"];
    subject_key: string;
    number_key: string;
    number: string | null;
    reason: StrikeReason;
    text_masked: string;
    at: string;
    device: string | null;
    area: string | null;
    network: string | null;
    total: number;
  }>(
    db,
    sql`select * from (
        select s.id, s.subject, s.subject_key, s.number_key, r.number, s.reason, s.text_masked, s.at,
          s.device, s.area, s.network,
          row_number() over (partition by s.subject, s.subject_key order by s.at desc, s.id) as n,
          (count(*) over (partition by s.subject, s.subject_key))::int as total
        from strike s
        join jsonb_to_recordset(${subjects.map((one) => ({ ...one }))}) as w(subject text, key text)
          on w.subject = s.subject and w.key = s.subject_key
        left join reporter r on r.number_key = s.number_key
        where s.at > ${since} and s.at <= ${now}) shown
      where n <= ${STRIKES_SHOWN} order by at desc, id`,
  );
  return found.map((one) => ({
    id: one.id,
    subject: one.subject,
    subjectKey: one.subject_key,
    numberKey: one.number_key,
    number: one.number,
    reason: one.reason,
    textMasked: one.text_masked,
    at: new Date(one.at),
    device: one.device,
    area: one.area,
    network: one.network,
    total: one.total,
  }));
}

export type BlockRecord = StrikeSubject & {
  readonly id: string;
  readonly numberKey: string;
  readonly number: string | null;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly blockedBy: string | null;
};

// One page of the blocks holding now, the one ending last first.
export async function activeBlocks(db: Database, now: Date, offset: number, limit: number): Promise<BlockRecord[]> {
  const found = await rows<{
    id: string;
    subject: StrikeSubject["subject"];
    subject_key: string;
    number_key: string;
    number: string | null;
    starts_at: string;
    ends_at: string;
    blocked_by: string | null;
  }>(
    db,
    sql`select b.id, b.subject, b.subject_key, b.number_key, r.number, b.starts_at, b.ends_at, b.blocked_by
      from chat_block b left join reporter r on r.number_key = b.number_key
      where b.lifted_at is null and b.starts_at <= ${now} and b.ends_at > ${now} order by b.ends_at desc, b.id
      limit ${limit} offset ${offset}`,
  );
  return found.map((one) => ({
    id: one.id,
    subject: one.subject,
    key: one.subject_key,
    numberKey: one.number_key,
    number: one.number,
    startsAt: new Date(one.starts_at),
    endsAt: new Date(one.ends_at),
    blockedBy: one.blocked_by,
  }));
}

// Lifts a block still holding; false when it already ended or was lifted.
export async function liftBlock(db: Database, id: string, by: string, at: Date): Promise<boolean> {
  const changed = await run(
    db,
    sql`update chat_block set lifted_at = ${at}, lifted_by = ${by}
      where id = ${id} and lifted_at is null and ends_at > ${at}`,
  );
  return changed === 1;
}

// Whether a subject (the device a report came from, or a signed-in number) has a strike since a time:
// the desk tags its reports. A number typed on a device is not its own, so it tags nothing.
export async function subjectStruck(db: Database, subject: StrikeSubject, since: Date, now: Date): Promise<boolean> {
  const found = await row<{ struck: boolean }>(
    db,
    sql`select exists (select 1 from strike where subject = ${subject.subject} and subject_key = ${subject.key}
      and at > ${since} and at <= ${now}) as struck`,
  );
  return (found as { struck: boolean }).struck;
}

export async function activeBlockCount(db: Database, now: Date): Promise<number> {
  const found = await row<{ count: number }>(
    db,
    sql`select count(*)::int as count from chat_block where lifted_at is null and starts_at <= ${now} and ends_at > ${now}`,
  );
  return (found as { count: number }).count;
}

// The number of a subject's latest strike since a time, for a block an officer makes; null for none.
export async function latestStrikeNumber(
  db: Database,
  subject: StrikeSubject,
  since: Date,
  now: Date,
): Promise<string | null> {
  const found = await row<{ number_key: string }>(
    db,
    sql`select number_key from strike where subject = ${subject.subject} and subject_key = ${subject.key}
      and at > ${since} and at <= ${now} order by at desc, id limit 1`,
  );
  return found?.number_key ?? null;
}
