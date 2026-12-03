import { eventInstantMs, zoneOffsetMs } from "./eventTime";
import type { EventTimeValue, FieldStates } from "./fieldState";
import { distanceKm, type Point } from "./geo";
import { shakingAt } from "./shaking";
import { DAY_MS, MINUTE_MS } from "./time";

// What outside data says: each thing as data-processor tells it, and what it found behind a report. Which data
// backs which report is decided there (data-processor, src/processors/reportCheck).

export const SIGNAL_KINDS = [
  "quake",
  "warning",
  "floodLevel",
  "hotspot",
  "volcano",
  "eruption",
  "record",
  "riverLevel",
  "rain",
] as const;
export type SignalKind = (typeof SIGNAL_KINDS)[number];

// One thing a source of data-processor says.
export type Signal = {
  readonly source: string;
  readonly key: string;
  readonly kind: SignalKind;
  readonly startsAtMs: number;
  readonly endsAtMs: number | null;
  readonly point: Point | null;
  // The regencies ("35.18") or districts ("35.18.18") it names.
  readonly areas: readonly string[];
  readonly value: Readonly<Record<string, string | number | null>>;
  readonly version: number;
};

// What a report says of where and when: its time is a span (toldSpan).
export type Facts = {
  readonly point: Point | null;
  readonly districtCode: string;
  readonly fromMs: number;
  readonly toMs: number;
  readonly sentMs: number;
};

// When a report says it happened: never after it was sent, and the day before that when it does not say.
// Null when it was over 30 days ago.
export function toldSpan(
  states: FieldStates,
  sentMs: number,
): { readonly fromMs: number; readonly toMs: number } | null {
  const told = states.eventTime?.state === "value" ? (states.eventTime.value as EventTimeValue) : null;
  if (told === null) return { fromMs: sentMs - DAY_MS, toMs: sentMs };
  if (told.kind === "olderThan30Days") return null;
  const instant = eventInstantMs(told);
  if (instant !== null) return { fromMs: Math.min(instant, sentMs), toMs: Math.min(instant, sentMs) };
  const midnight = Date.parse(`${told.localDate}T00:00:00Z`) - zoneOffsetMs(told.zone);
  return { fromMs: Math.min(midnight, sentMs), toMs: Math.min(midnight + DAY_MS, sentMs) };
}

type BackingItem = {
  readonly strength: "data" | "danger";
  readonly source: string;
  // Who made it, as it is to be named.
  readonly credit: string;
  readonly key: string;
  readonly kind: SignalKind;
  readonly startsAtMs: number;
  readonly endsAtMs: number | null;
  // How far from the report's place, where both have one.
  readonly km: number | null;
  // Others of its kind and strength, beside this one.
  readonly more: number;
  readonly value: Signal["value"];
};

// "data", "danger": something stands behind it. "none": every source that could was asked and is silent.
// "unchecked": one that could is down, or was when it mattered. "unseeable": no data sees this kind.
export const BACKING_STATES = ["data", "danger", "none", "unchecked", "unseeable"] as const;
export type BackingState = (typeof BACKING_STATES)[number];

// Something stands behind it.
export const BACKED: readonly BackingState[] = ["data", "danger"];

// Whether outside data could back a report of its kind: A, data sees the event; B, data sees the danger; C, data
// cannot back it up, so a missing signal never counts against it.
export const HAZARD_GROUPS = ["A", "B", "C"] as const;
export type HazardGroup = (typeof HAZARD_GROUPS)[number];

export type Backing = {
  readonly state: BackingState;
  readonly items: readonly BackingItem[];
  // Who could say something about this kind, and whose of it cannot be read now.
  readonly asked: readonly string[];
  readonly silent: readonly string[];
};

// A quake felt this much (MMI) or more, as tested on real events (research_notes, tests t8 and t18).
export const FELT_FROM = 1.5;

// How strongly a quake was felt at the report's place, or null where that cannot be told.
export function feltAt(signal: Signal, facts: Pick<Facts, "point">): number | null {
  if (signal.point === null || facts.point === null) return null;
  const { magnitude, depthKm } = signal.value;
  return shakingAt(Number(magnitude), depthKm as number | null, distanceKm(signal.point, facts.point));
}

export function wasFelt(signal: Signal, facts: Pick<Facts, "point">): boolean {
  // Stryker disable next-line EqualityOperator: a quake felt at exactly 1.5 is not writable in floats
  return (feltAt(signal, facts) ?? 0) >= FELT_FROM;
}

const SAME_QUAKE_MS = 3 * MINUTE_MS;
const SAME_QUAKE_KM = 60;

// The same quake, as two lists have it or as one list has it twice.
export const sameQuake = (a: Signal, b: Signal): boolean =>
  Math.abs(a.startsAtMs - b.startsAtMs) < SAME_QUAKE_MS &&
  a.point !== null &&
  b.point !== null &&
  // Stryker disable next-line EqualityOperator: two points exactly that far apart are not writable in floats
  distanceKm(a.point, b.point) < SAME_QUAKE_KM;

// A quake counts once, as our own list has it when it does.
export function distinctQuakes<T extends { readonly signal: Signal }>(found: readonly T[]): T[] {
  const own = found.filter(({ signal }) => signal.source !== "emsc");
  const others = found.filter(({ signal }) => signal.source === "emsc");
  const kept: T[] = [];
  for (const one of [...own, ...others])
    if (one.signal.kind !== "quake" || !kept.some((other) => sameQuake(other.signal, one.signal))) kept.push(one);
  return kept;
}
