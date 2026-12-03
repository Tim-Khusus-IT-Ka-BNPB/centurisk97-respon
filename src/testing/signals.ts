import type { SignalKind } from "../domain/backing";
import { query } from "./api";

const SOURCES = ["quakes", "emsc", "warnings", "floodLevels", "hotspots", "volcanoes"];
const LONG_AGO = "2000-01-01T00:00:00Z";
const FAR_AHEAD = "2200-01-01T00:00:00Z";

// Every source read well all along, whatever the test's clock says, with nothing to say yet.
export async function healthySources(): Promise<void> {
  await query`delete from signal`;
  for (const name of SOURCES) await setSource(name, LONG_AGO);
}

// Since when a source is read well; null while it is not.
export async function setSource(name: string, okSince: string | null): Promise<void> {
  await query`insert into signal_source (name, credit, as_of, ok_since, synced_at)
    values (${name}, ${`Sumber ${name}`}, ${LONG_AGO}, ${okSince}, ${FAR_AHEAD})
    on conflict (name) do update set ok_since = excluded.ok_since, synced_at = excluded.synced_at`;
}

type Given = {
  readonly key?: string;
  readonly startsAt: Date;
  readonly endsAt?: Date | null;
  readonly point?: { readonly lat: number; readonly lon: number } | null;
  readonly areas?: readonly string[];
  readonly value?: Readonly<Record<string, string | number | null>>;
};

// One signal a source gave, as the copy holds it.
export async function putSignal(source: string, kind: SignalKind, given: Given): Promise<void> {
  const { key = crypto.randomUUID(), startsAt, endsAt = null, point = null, areas = [], value = {} } = given;
  await query`insert into signal (source, key, kind, starts_at, ends_at, lat, lon, areas, value, version, seq)
    values (${source}, ${key}, ${kind}, ${startsAt}, ${endsAt}, ${point?.lat ?? null}, ${point?.lon ?? null},
      ${[...areas]}, ${value}, 1, (select coalesce(max(seq), 0) + 1 from signal))`;
}
