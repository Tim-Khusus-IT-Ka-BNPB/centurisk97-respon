import {
  type Answer,
  BACKING_STATES,
  type BackingState,
  type HazardGroup,
  SIGNAL_KINDS,
  type SignalKind,
} from "@centurisk97/platform/report-check";
import { eventInstantMs, zoneOffsetMs } from "./eventTime";
import type { EventTimeValue, FieldStates } from "./fieldState";
import { distanceKm, type Point } from "./geo";
import { shakingAt } from "./shaking";
import { DAY_MS, MINUTE_MS } from "./time";

// What outside data says: each thing as data-processor tells it, and what it found behind a report. Which data
// backs which report is decided there (data-processor, src/processors/reportCheck).

// The kinds of data, the states, the groups and what stands behind a report are the report-check format's
// (the platform package), which data-processor goes by too.
export type { BackingState, HazardGroup, SignalKind };
export { BACKING_STATES, SIGNAL_KINDS };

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

// Something stands behind it.
export const BACKED: readonly BackingState[] = ["data", "danger"];

// What data-processor found behind a report.
export type Backing = Answer["backing"];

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
