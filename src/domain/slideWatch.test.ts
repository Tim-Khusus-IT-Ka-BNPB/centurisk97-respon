import { describe, expect, test } from "vitest";
import type { Signal } from "./backing";
import type { FieldState, FieldStates } from "./fieldState";
import { STRONG_MAGNITUDE, STRONG_SHAKING, slideNote, slideWatch, type WatchInputs } from "./slideWatch";
import { DAY_MS, HOUR_MS } from "./time";

// 3 December 2026, 12.00 WIB.
const NOW = Date.UTC(2026, 11, 3, 5);
const BOGOR = "32.01";
const TUBAN = "35.23";
const HERE = { lat: -6.6, lon: 106.8 };
const quake = (over: Partial<Signal> = {}, magnitude = 6): Signal => ({
  source: "quakes",
  key: "q",
  kind: "quake",
  startsAtMs: NOW - HOUR_MS,
  endsAtMs: null,
  point: HERE,
  areas: [],
  value: { magnitude, depthKm: 10 },
  version: 1,
  ...over,
});
const watch = (over: Partial<WatchInputs> = {}) =>
  slideWatch({ nowMs: NOW, levels: new Map(), floods: new Map(), quakes: [], centres: new Map(), ...over });

describe("where a landslide is likelier now", () => {
  test("a regency of the season's list while its flood level is above Aman", () => {
    expect(watch({ levels: new Map([[BOGOR, 2]]) })).toEqual([
      { regencyCode: BOGOR, reasons: [{ kind: "season", level: 2, count: 187 }] },
    ]);
    // Not in the list of these months, whatever its level; nor in it with no level.
    expect(watch({ levels: new Map([[TUBAN, 3]]) })).toEqual([]);
    expect(watch()).toEqual([]);
  });

  test("the list is of the month by the clock in Jakarta", () => {
    const count = (nowMs: number) => {
      const reason = watch({ nowMs, levels: new Map([[BOGOR, 1]]) })[0]?.reasons[0];
      return reason?.kind === "season" ? reason.count : null;
    };
    expect(count(Date.UTC(2026, 11, 31, 16, 59))).toBe(187);
    expect(count(Date.UTC(2026, 11, 31, 17))).toBe(219);
    expect(count(Date.UTC(2026, 6, 15))).toBe(132);
  });

  test("after a flood, for three days", () => {
    const at = (floodMs: number) => watch({ floods: new Map([[TUBAN, floodMs]]) });
    expect(at(NOW - DAY_MS)).toEqual([{ regencyCode: TUBAN, reasons: [{ kind: "flood", untilMs: NOW + 2 * DAY_MS }] }]);
    expect(at(NOW - 3 * DAY_MS + 1)).toHaveLength(1);
    expect(at(NOW - 3 * DAY_MS)).toEqual([]);
  });

  test("after a quake that shook it hard, for three days; the hardest one counts", () => {
    const centres = new Map([[BOGOR, HERE]]);
    const near = watch({ centres, quakes: [quake()] });
    expect(near).toEqual([
      { regencyCode: BOGOR, reasons: [{ kind: "quake", magnitude: 6, untilMs: NOW - HOUR_MS + 3 * DAY_MS }] },
    ]);
    const both = watch({ centres, quakes: [quake({ key: "a" }, 5.5), quake({ key: "b" }, 6.5)] });
    expect(both[0]?.reasons).toMatchObject([{ kind: "quake", magnitude: 6.5 }]);
    // Too weak, too far, too long ago, still to come, or of no known place.
    expect(watch({ centres, quakes: [quake({}, 4)] })).toEqual([]);
    expect(watch({ centres, quakes: [quake({ point: { lat: -9, lon: 110 } })] })).toEqual([]);
    expect(watch({ centres, quakes: [quake({ startsAtMs: NOW - 3 * DAY_MS })] })).toEqual([]);
    expect(watch({ centres, quakes: [quake({ startsAtMs: NOW - 3 * DAY_MS + 1 })] })).toHaveLength(1);
    expect(watch({ centres, quakes: [quake({ startsAtMs: NOW + 1 })] })).toEqual([]);
    expect(watch({ centres, quakes: [quake({ startsAtMs: NOW })] })).toHaveLength(1);
    expect(watch({ centres, quakes: [quake({ point: null })] })).toEqual([]);
    expect(STRONG_SHAKING).toBe(5);
    expect(STRONG_MAGNITUDE).toBe(4.5);
  });

  test("those with more reasons first, then those with more landslides in these months, then by code", () => {
    const levels = new Map([
      [BOGOR, 1],
      ["32.02", 1],
    ]);
    const floods = new Map([
      [TUBAN, NOW],
      ["32.02", NOW],
      ["35.22", NOW],
    ]);
    expect(watch({ levels, floods }).map((one) => [one.regencyCode, one.reasons.map(({ kind }) => kind)])).toEqual([
      ["32.02", ["season", "flood"]],
      [BOGOR, ["season"]],
      ["35.22", ["flood"]],
      [TUBAN, ["flood"]],
    ]);
    // 93 in these months against 89, and any against none, whatever their codes.
    const counted = new Map([
      ["33.01", 1],
      ["33.02", 1],
    ]);
    expect(watch({ levels: counted, floods: new Map([["11.01", NOW]]) }).map((one) => one.regencyCode)).toEqual([
      "33.02",
      "33.01",
      "11.01",
    ]);
  });
});

describe("the note on a report", () => {
  const told = (localDate: string, localTime: string): FieldStates => ({
    eventTime: {
      state: "value",
      value: { kind: "dateTime", zone: "WIB", localDate, localTime },
      origin: "tappedOption",
    } as FieldState,
  });
  const none = { quake: null, point: null };
  const flood = (states: FieldStates, sentMs = NOW - HOUR_MS, districtCode = "31.75.01") =>
    slideNote({ hazardType: "flood", states, sentMs, districtCode }, none, NOW);

  test("a flood's is for three days from when it was", () => {
    expect(flood(told("2026-12-03", "10:00"))).toMatchObject({
      kind: "flood",
      untilMs: NOW - 2 * HOUR_MS + 3 * DAY_MS,
    });
    expect(flood({})).toEqual({ kind: "flood", untilMs: NOW - HOUR_MS + 3 * DAY_MS, recorded: 13 });
    expect(flood({}, NOW - 3 * DAY_MS + 1)).not.toBeNull();
    expect(flood({}, NOW - 3 * DAY_MS)).toBeNull();
    const old = { eventTime: { state: "value", value: { kind: "olderThan30Days" }, origin: "tappedOption" } };
    expect(flood(old as FieldStates)).toBeNull();
  });

  test("a flood's is not there where many floods and no landslide are on record, but is where little is recorded", () => {
    expect(flood({}, undefined, "33.21.01")).toBeNull();
    expect(flood({}, undefined, "94.02.01")).toMatchObject({ kind: "flood", recorded: null });
  });

  test("a quake's is there when the one it is tied to shook its place hard", () => {
    const note = (tied: Parameters<typeof slideNote>[1]) =>
      slideNote({ hazardType: "earthquake", states: {}, sentMs: NOW, districtCode: "33.21.01" }, tied, NOW);
    expect(note({ quake: quake(), point: HERE })).toEqual({
      kind: "quake",
      untilMs: NOW - HOUR_MS + 3 * DAY_MS,
      recorded: 0,
    });
    expect(note({ quake: quake({}, 4), point: HERE })).toBeNull();
    expect(note({ quake: quake(), point: null })).toBeNull();
    expect(note({ quake: null, point: HERE })).toBeNull();
    expect(note({ quake: quake({ startsAtMs: NOW - 3 * DAY_MS }), point: HERE })).toBeNull();
  });
});
