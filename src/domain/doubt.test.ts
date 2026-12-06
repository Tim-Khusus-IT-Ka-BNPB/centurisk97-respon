import { describe, expect, test } from "vitest";
import {
  checkDecision,
  DECIDE_WITHIN_MS,
  DOUBT_LOOK_BACK_MS,
  dataOwed,
  ERASE_AFTER_MS,
  neverDoubted,
  PHOTO_NEAR_KM,
  PHOTO_WITHIN_MS,
  photoBacks,
  REMIND_AFTER_MS,
  ruleStopped,
  victimsTold,
  withoutWords,
} from "./doubt";
import type { FieldState, FieldStates } from "./fieldState";

const value = (one: unknown): FieldState => ({ state: "value", value: one, origin: "tappedOption" }) as FieldState;

test("the folder looks back a day, is reminded of after a day, decided in three, erased after ninety", () => {
  const hour = 3_600_000;
  expect([DOUBT_LOOK_BACK_MS, REMIND_AFTER_MS, DECIDE_WITHIN_MS, ERASE_AFTER_MS]).toEqual([
    24 * hour,
    24 * hour,
    72 * hour,
    90 * 24 * hour,
  ]);
});

test("data is owed while a source was down for a kind whose events data sees, and for no other", () => {
  expect(dataOwed("A", "unchecked")).toBe(true);
  expect(dataOwed("B", "unchecked")).toBe(false);
  expect(dataOwed("C", "unchecked")).toBe(false);
  for (const state of ["none", "danger", "data", "unseeable"] as const) expect(dataOwed("A", state), state).toBe(false);
});

describe("what never goes in", () => {
  test("a life at risk told in the report, anyone told hurt, or a danger the AI heard", () => {
    expect(neverDoubted({}, [])).toBe(false);
    expect(neverDoubted({ trapped: value("seen") }, [])).toBe(true);
    expect(neverDoubted({ dead: value(1) }, [])).toBe(true);
    expect(neverDoubted({ victims: value("yes") }, [])).toBe(true);
    expect(neverDoubted({ victims: value("no") }, [])).toBe(false);
    expect(neverDoubted({}, ["searched", "lifeAtRisk"])).toBe(true);
    expect(neverDoubted({}, ["searched", "lifeHeard"])).toBe(true);
    expect(neverDoubted({}, ["searched", "modelUnlikely"])).toBe(false);
  });

  test("a Ya to victims is told; no answer and a no are not", () => {
    expect(victimsTold({})).toBe(false);
    expect(victimsTold({ victims: value("yes") })).toBe(true);
    expect(victimsTold({ victims: value("no") })).toBe(false);
    expect(victimsTold({ victims: { state: "none", origin: "tappedOption" } as FieldState })).toBe(false);
  });
});

describe("a photo that backs a report up", () => {
  const sentMs = Date.parse("2026-12-02T03:00:00Z");
  const here = { lat: -6.2, lon: 106.8 };
  const kmNorth = (km: number) => ({ lat: here.lat + km / 111.19, lon: here.lon });
  const photo = { point: here, takenAtMs: sentMs, doubts: [] };
  const place = { point: here, sentMs };

  test("was taken within three hours of the report and within a kilometre, or in its village", () => {
    expect(photoBacks(photo, place, false)).toBe(true);
    expect(photoBacks({ ...photo, takenAtMs: sentMs - PHOTO_WITHIN_MS }, place, false)).toBe(true);
    expect(photoBacks({ ...photo, takenAtMs: sentMs + PHOTO_WITHIN_MS }, place, false)).toBe(true);
    expect(photoBacks({ ...photo, takenAtMs: sentMs - PHOTO_WITHIN_MS - 1 }, place, false)).toBe(false);
    expect(photoBacks({ ...photo, takenAtMs: sentMs + PHOTO_WITHIN_MS + 1 }, place, false)).toBe(false);
    expect(photoBacks({ ...photo, point: kmNorth(PHOTO_NEAR_KM * 0.99) }, place, false)).toBe(true);
    expect(photoBacks({ ...photo, point: kmNorth(PHOTO_NEAR_KM * 1.02) }, place, false)).toBe(false);
    expect(photoBacks({ ...photo, point: kmNorth(8) }, place, true)).toBe(true);
    expect(PHOTO_NEAR_KM).toBe(1);
    expect(PHOTO_WITHIN_MS).toBe(3 * 3_600_000);
  });

  test("has a position of its own, with no doubt on it", () => {
    expect(photoBacks({ ...photo, point: null }, place, true)).toBe(false);
    expect(photoBacks({ ...photo, doubts: ["jump"] }, place, true)).toBe(false);
    expect(photoBacks(photo, { point: null, sentMs }, false)).toBe(false);
    expect(photoBacks(photo, { point: null, sentMs }, true)).toBe(true);
  });
});

describe("an officer's decision", () => {
  test("makes it a report again with one tap, or names how they know; not true also says why to its reporter", () => {
    expect(checkDecision("real", "", "")).toEqual({ kind: "ok", reason: null, note: null });
    expect(checkDecision("real", "", "  salah baca  ")).toEqual({ kind: "ok", reason: null, note: "salah baca" });
    expect(checkDecision("real", "reporterCall", "")).toEqual({ kind: "ok", reason: "reporterCall", note: null });
    expect(checkDecision("real", "news", "  Antara  ")).toEqual({ kind: "ok", reason: "news", note: "Antara" });
    expect(checkDecision("notTrue", "bpbdCall", "Tidak ada kejadian")).toEqual({
      kind: "ok",
      reason: "bpbdCall",
      note: "Tidak ada kejadian",
    });
  });

  test("is refused with a reason nobody knows, none for not true, no word where one is asked, or too long a note", () => {
    for (const [decision, reason] of [
      ["real", "guess"],
      ["notTrue", "guess"],
      ["notTrue", ""],
    ] as const)
      expect(checkDecision(decision, reason, "cukup panjang"), `${decision} ${reason}`).toEqual({
        kind: "invalid",
        error: { fieldId: "reason", rule: "doubt.reason", params: {} },
      });
    expect(checkDecision("real", "other", "")).toMatchObject({
      kind: "invalid",
      error: { fieldId: "note", rule: "staffText.tooShort", params: { label: "desk.doubt.note", min: 5 } },
    });
    expect(checkDecision("real", "other", "lima5")).toMatchObject({ kind: "ok", reason: "other" });
    expect(checkDecision("notTrue", "reporterCall", "sedi")).toMatchObject({
      kind: "invalid",
      error: { fieldId: "note", rule: "staffText.tooShort", params: { label: "desk.move.note.reason", min: 5 } },
    });
    expect(checkDecision("real", "reporterCall", "x".repeat(1001))).toMatchObject({
      kind: "invalid",
      error: { fieldId: "note", rule: "text.tooLong" },
    });
  });
});

describe("a report's values with its reporter's words taken out", () => {
  const states = {
    place: value({ villageCode: "11.08.03.2031", villageName: "Cot" }),
    neighbourhood: value({ rt: "3", rw: "2" }),
    roadNames: value("Jalan Melati"),
    dead: { state: "value", value: 2, origin: "quote", quote: "dua orang meninggal", translation: "dua" },
    missing: { state: "none", origin: "boxEntry" },
    injured: { state: "notYetKnown" },
    vulnerableGroups: { state: "confirmedUnknown", origin: "quote", quote: "tidak tahu" },
    disruptedServices: value({ optionIds: ["power"], otherText: "sumur saya" }),
    eventTime: value({ kind: "olderThan30Days" }),
    chronology: value({ steps: [["rain"], ["other"]], otherText: { 1: "katanya" }, note: "catatan", text: "Hujan." }),
    hazardType: value("flood"),
  } as unknown as FieldStates;

  test("counts, answers, place and time stay; quotes, notes, names and RT or RW go", () => {
    expect(withoutWords(states)).toEqual({
      place: { state: "value", value: { villageCode: "11.08.03.2031", villageName: "Cot" }, origin: "system" },
      dead: { state: "value", value: 2, origin: "system" },
      missing: { state: "none", origin: "system" },
      injured: { state: "notYetKnown" },
      vulnerableGroups: { state: "confirmedUnknown", origin: "system" },
      disruptedServices: { state: "value", value: { optionIds: ["power"], otherText: null }, origin: "system" },
      eventTime: { state: "value", value: { kind: "olderThan30Days" }, origin: "system" },
      chronology: {
        state: "value",
        value: { steps: [["rain"], ["other"]], otherText: {}, note: null, text: "" },
        origin: "system",
      },
      hazardType: { state: "value", value: "flood", origin: "system" },
    });
  });
});

test("the rule stops when more than one real report in twenty passed through, once there are twenty", () => {
  expect(ruleStopped(1, 20)).toBe(false);
  expect(ruleStopped(2, 20)).toBe(true);
  expect(ruleStopped(3, 19)).toBe(false);
  expect(ruleStopped(0, 100)).toBe(false);
});
