import type { Signal, SignalKind } from "../../domain/backing";
import { atomically, type Database, row, rows, sql } from "../../platform/database";
import type { FeedSignal, FeedSource } from "../../ports/signals";

// The copy of data-processor's signals. It owns them: a row here is only ever what it said last.

export async function lastSeq(db: Database): Promise<number> {
  return ((await row<{ seq: number }>(db, sql`select coalesce(max(seq), 0) as seq from signal`)) as { seq: number })
    .seq;
}

// One page of the feed, kept whole or not at all.
export async function saveFeed(
  db: Database,
  signals: readonly FeedSignal[],
  sources: readonly FeedSource[],
  now: Date,
): Promise<void> {
  const health = sources.map((one) => {
    const fresh = one.asOf !== null && now.getTime() - Date.parse(one.asOf) <= one.maxAgeMinutes * 60_000;
    return { name: one.name, credit: one.credit, as_of: one.asOf, ok_since: fresh ? one.okSince : null };
  });
  const incoming = signals.map(({ startsAt, endsAt, ...one }) => ({ ...one, starts_at: startsAt, ends_at: endsAt }));
  await atomically(db, [
    sql`insert into signal (source, key, kind, starts_at, ends_at, lat, lon, areas, value, version, seq)
      select source, key, kind, starts_at, ends_at, lat, lon, areas, value, version, seq
      from jsonb_to_recordset(${incoming}::jsonb) as i(source text, key text, kind text, starts_at timestamptz,
        ends_at timestamptz, lat float8, lon float8, areas jsonb, value jsonb, version int, seq bigint)
      on conflict (source, key) do update set starts_at = excluded.starts_at, ends_at = excluded.ends_at,
        lat = excluded.lat, lon = excluded.lon, areas = excluded.areas, value = excluded.value,
        version = excluded.version, seq = excluded.seq`,
    sql`insert into signal_source (name, credit, as_of, ok_since, synced_at)
      select name, credit, as_of, ok_since, ${now}
      from jsonb_to_recordset(${health}::jsonb) as i(name text, credit text, as_of timestamptz, ok_since timestamptz)
      on conflict (name) do update set credit = excluded.credit, as_of = excluded.as_of,
        ok_since = excluded.ok_since, synced_at = excluded.synced_at`,
  ]);
}

export async function dropSignals(db: Database): Promise<void> {
  await atomically(db, [sql`delete from signal`]);
}

export async function purgeSignals(db: Database, before: Date): Promise<void> {
  await atomically(db, [sql`delete from signal where coalesce(ends_at, starts_at) < ${before}`]);
}

// Since when each source is read well; null when respon has not heard of it since `heard`.
export async function sourceHealth(
  db: Database,
  heard: Date,
): Promise<{ readonly name: string; readonly okSinceMs: number | null }[]> {
  const found = await rows<{ name: string; ok_since: string | null }>(
    db,
    sql`select name, case when synced_at >= ${heard} then ok_since end as ok_since from signal_source order by name`,
  );
  return found.map(({ name, ok_since }) => ({ name, okSinceMs: ok_since === null ? null : Date.parse(ok_since) }));
}

// How each source does: whether it is read well, the stamp of its last good file, and when data-processor said so.
export async function sourceStates(db: Database): Promise<
  {
    readonly name: string;
    readonly credit: string;
    readonly asOf: Date | null;
    readonly well: boolean;
    readonly syncedAt: Date;
  }[]
> {
  const found = await rows<{ name: string; credit: string; as_of: string | null; well: boolean; synced_at: string }>(
    db,
    sql`select name, credit, as_of, ok_since is not null as well, synced_at from signal_source order by name`,
  );
  return found.map(({ name, credit, as_of, well, synced_at }) => ({
    name,
    credit,
    well,
    asOf: as_of === null ? null : new Date(as_of),
    syncedAt: new Date(synced_at),
  }));
}

type SignalRow = {
  source: string;
  key: string;
  kind: SignalKind;
  starts_at: string;
  ends_at: string | null;
  lat: number | null;
  lon: number | null;
  areas: string[];
  value: Signal["value"];
  version: number;
};

const signalOf = (found: SignalRow): Signal => ({
  source: found.source,
  key: found.key,
  kind: found.kind,
  startsAtMs: Date.parse(found.starts_at),
  endsAtMs: found.ends_at === null ? null : Date.parse(found.ends_at),
  point: found.lat === null || found.lon === null ? null : { lat: found.lat, lon: found.lon },
  areas: found.areas,
  value: found.value,
  version: found.version,
});

// The signals of these kinds around a time. One that names places comes only when it names this regency or a
// district of it.
export async function signalsAround(
  db: Database,
  kinds: readonly SignalKind[],
  from: Date,
  to: Date,
  regencyCode: string,
): Promise<Signal[]> {
  const found = await rows<SignalRow>(
    db,
    sql`select source, key, kind, starts_at, ends_at, lat, lon, areas, value, version from signal
      where kind in (select jsonb_array_elements_text(${[...kinds]}::jsonb))
        and starts_at <= ${to} and coalesce(ends_at, starts_at) >= ${from}
        and (areas = '[]' or exists (select 1 from jsonb_array_elements_text(areas) a where left(a, 5) = ${regencyCode}))
      order by starts_at desc, source, key`,
  );
  return found.map(signalOf);
}

export async function signalByKey(db: Database, source: string, key: string): Promise<Signal | null> {
  const found = await row<SignalRow>(
    db,
    sql`select source, key, kind, starts_at, ends_at, lat, lon, areas, value, version from signal
      where source = ${source} and key = ${key}`,
  );
  return found === null ? null : signalOf(found);
}
