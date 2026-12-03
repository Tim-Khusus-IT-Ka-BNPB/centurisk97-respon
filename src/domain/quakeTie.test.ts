import { describe, expect, test } from "vitest";
import type { Facts, Signal } from "./backing";
import { quakesToPick, tieOf } from "./quakeTie";
import { HOUR_MS, MINUTE_MS } from "./time";

const NOON = Date.UTC(2026, 11, 2, 12);
const PLACE = { lat: -7.45, lon: 111.98 };
const facts = (over: Partial<Facts> = {}): Facts => ({
  point: PLACE,
  districtCode: "35.18.18",
  fromMs: NOON,
  toMs: NOON,
  sentMs: NOON + 3 * HOUR_MS,
  ...over,
});
const quake = (key: string, minutes: number, magnitude = 4, over: Partial<Signal> = {}): Signal => ({
  source: "quakes",
  key,
  kind: "quake",
  startsAtMs: NOON + minutes * MINUTE_MS,
  endsAtMs: null,
  point: { lat: PLACE.lat, lon: PLACE.lon + 0.1 },
  areas: [],
  value: { magnitude, depthKm: 10 },
  version: 1,
  ...over,
});
const tied = (quakes: Signal[], over: Partial<Facts> = {}) => {
  const tie = tieOf(facts(over), quakes);
  return tie && [tie.quake.key, tie.sure];
};

describe("the quake a report tells of", () => {
  test("the only one felt there around the told time, surely", () => {
    expect(tied([quake("a", -5)])).toEqual(["a", true]);
    expect(tied([])).toBeNull();
    expect(tied([quake("weak", 0, 2, { point: { lat: -8.4, lon: 111.98 } })])).toBeNull();
    expect(tied([quake("nowhere", 0, 4, { point: null })])).toBeNull();
    expect(tied([quake("a", -5)], { point: null })).toBeNull();
  });

  test("from half an hour before the told time to two hours after, and not after it was sent", () => {
    expect(tied([quake("a", -30)])).toEqual(["a", true]);
    expect(tied([quake("a", -30.01)])).toBeNull();
    expect(tied([quake("a", 120)])).toEqual(["a", true]);
    expect(tied([quake("a", 120.01)])).toBeNull();
    const soon = { sentMs: NOON + 10 * MINUTE_MS };
    expect(tied([quake("a", 10)], soon)).toEqual(["a", true]);
    expect(tied([quake("a", 10.01)], soon)).toBeNull();
  });

  test("of several the nearest in time, surely only when felt clearly more or clearly nearer", () => {
    // The same strength, 15 minutes apart: the nearest, not surely.
    expect(tied([quake("near", 5), quake("far", -15)])).toEqual(["near", false]);
    expect(tied([quake("far", -15), quake("near", 5)])).toEqual(["near", false]);
    // The other is more than 20 minutes farther off.
    expect(tied([quake("near", 5), quake("far", 25.01)])).toEqual(["near", true]);
    expect(tied([quake("near", 5), quake("far", 25)])).toEqual(["near", false]);
    // The other was felt much less, then a little less.
    expect(tied([quake("strong", 5, 5), quake("weak", 10, 4)])).toEqual(["strong", true]);
    expect(tied([quake("strong", 5, 4.2), quake("weak", 10, 4)])).toEqual(["strong", false]);
    // Every other must be clearly off.
    expect(tied([quake("near", 5), quake("far", 60), quake("close", 8)])).toEqual(["near", false]);
  });

  test("one quake in two lists is one, as our own list has it", () => {
    const own = quake("own", 5);
    const same = quake("same", 6, 4.1, { source: "emsc" });
    expect(tied([same, own])).toEqual(["own", true]);
    expect(tied([same])).toEqual(["same", true]);
  });

  test("a told day or no told time is never sure", () => {
    expect(tied([quake("a", -60)], { fromMs: NOON - 24 * HOUR_MS })).toEqual(["a", false]);
  });
});

describe("the quakes to pick from in the chat", () => {
  const picked = (quakes: Signal[], now = NOON) => quakesToPick(quakes, facts(), now).map((one) => one.key);

  test("felt there in the last day, the newest first, four at most", () => {
    const elsewhere = { point: { lat: PLACE.lat, lon: PLACE.lon - 0.9 } };
    expect(picked([quake("old", -24 * 60), quake("new", 0), quake("older", -24 * 60 - 0.01, 4, elsewhere)])).toEqual([
      "new",
      "old",
    ]);
    expect(picked([quake("ahead", 0.01)])).toEqual([]);
    const many = [1, 2, 3, 4, 5].map((n) => quake(`${n}`, -60 * n));
    expect(picked(many)).toEqual(["1", "2", "3", "4"]);
    expect(picked([quake("weak", -5, 2, { point: { lat: -8.4, lon: 111.98 } })])).toEqual([]);
  });

  test("each quake once, as our own list has it", () => {
    expect(picked([quake("same", -4, 4.5, { source: "emsc" }), quake("own", -5)])).toEqual(["own"]);
  });
});
