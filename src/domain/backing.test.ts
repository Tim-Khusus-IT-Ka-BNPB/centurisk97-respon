import { describe, expect, test } from "vitest";
import { BACKED, distinctQuakes, FELT_FROM, feltAt, type Signal, sameQuake, toldSpan, wasFelt } from "./backing";
import type { FieldState, FieldStates } from "./fieldState";
import { DAY_MS, MINUTE_MS } from "./time";

const NOON = Date.UTC(2026, 11, 2, 12);
const PLACE = { lat: -7.45, lon: 111.98 };
const HERE = { point: PLACE };
// North of the report's place by so many kilometres.
const north = (km: number) => ({ lat: PLACE.lat + km / ((6371 * Math.PI) / 180), lon: PLACE.lon });
const quake = (over: Partial<Signal> = {}): Signal => ({
  source: "quakes",
  key: "k",
  kind: "quake",
  startsAtMs: NOON,
  endsAtMs: null,
  point: north(20),
  areas: [],
  value: { magnitude: 5, depthKm: 10 },
  version: 1,
  ...over,
});

describe("when a report says it happened", () => {
  const told = (value: unknown): FieldStates => ({
    eventTime: { state: "value", value, origin: "tappedOption" } as FieldState,
  });
  const sent = Date.UTC(2026, 11, 2, 12);

  test("the moment, the day, or the day before it was sent, never after that", () => {
    const at = (localTime: string) => told({ kind: "dateTime", zone: "WIB", localDate: "2026-12-02", localTime });
    expect(toldSpan(at("18:30"), sent)).toEqual({ fromMs: sent - 30 * MINUTE_MS, toMs: sent - 30 * MINUTE_MS });
    expect(toldSpan(at("19:30"), sent)).toEqual({ fromMs: sent, toMs: sent });
    const day = (localDate: string) => told({ kind: "dateOnly", zone: "WIT", localDate });
    const midnight = Date.UTC(2026, 11, 1, 15);
    expect(toldSpan(day("2026-12-02"), sent)).toEqual({ fromMs: midnight, toMs: sent });
    expect(toldSpan(day("2026-12-01"), sent)).toEqual({ fromMs: midnight - DAY_MS, toMs: midnight });
    expect(toldSpan(day("2026-12-03"), sent)).toEqual({ fromMs: sent, toMs: sent });
    expect(toldSpan({}, sent)).toEqual({ fromMs: sent - DAY_MS, toMs: sent });
    expect(toldSpan({ eventTime: { state: "confirmedUnknown", origin: "tappedOption" } }, sent)).toEqual({
      fromMs: sent - DAY_MS,
      toMs: sent,
    });
    expect(toldSpan(told({ kind: "olderThan30Days" }), sent)).toBeNull();
  });
});

// As far off as a quake of 4 is not quite felt.
const NOT_FELT_KM = 190;

describe("a quake", () => {
  test("was felt where its shaking came to 1.5 or more; with no place nobody can say", () => {
    expect(feltAt(quake(), HERE)).toBeCloseTo(4.1636, 2);
    const four = (km: number) => quake({ point: north(km), value: { magnitude: 4, depthKm: 10 } });
    expect(feltAt(four(NOT_FELT_KM - 10), HERE)).toBeGreaterThan(FELT_FROM);
    expect(wasFelt(four(NOT_FELT_KM - 10), HERE)).toBe(true);
    expect(wasFelt(four(NOT_FELT_KM), HERE)).toBe(false);
    for (const [signal, facts] of [
      [quake({ point: null }), HERE],
      [quake(), { point: null }],
    ] as const) {
      expect(feltAt(signal, facts)).toBeNull();
      expect(wasFelt(signal, facts)).toBe(false);
    }
  });

  test("in two lists counts once, as our own list has it", () => {
    const own = quake({ key: "own" });
    expect(sameQuake(own, quake({ startsAtMs: NOON + 3 * MINUTE_MS }))).toBe(false);
    expect(sameQuake(own, quake({ startsAtMs: NOON - 3 * MINUTE_MS + 1 }))).toBe(true);
    expect(sameQuake(own, quake({ point: north(79) }))).toBe(true);
    expect(sameQuake(own, quake({ point: north(81) }))).toBe(false);
    expect(sameQuake(own, quake({ point: null }))).toBe(false);
    expect(sameQuake(quake({ point: null }), own)).toBe(false);
    const found = (...signals: Signal[]) =>
      distinctQuakes(signals.map((signal) => ({ signal }))).map((one) => one.signal.key);
    expect(found(quake({ source: "emsc", key: "theirs" }), own)).toEqual(["own"]);
    expect(found(quake({ source: "emsc", key: "theirs", point: north(200) }), own)).toEqual(["own", "theirs"]);
    expect(found(own, quake({ key: "twice", startsAtMs: NOON + MINUTE_MS }))).toEqual(["own"]);
    // Nothing but a quake is ever the same as another.
    const warning = (key: string) => quake({ key, kind: "warning" });
    expect(found(warning("a"), warning("b"))).toEqual(["a", "b"]);
  });

  test("seen or near, something stands behind a report", () => {
    expect(BACKED).toEqual(["data", "danger"]);
  });
});
