import { describe, expect, test } from "vitest";
import type { HazardGroup } from "./backing";
import {
  agrees,
  CLEAR_REASONS,
  checkDecision,
  clearDoubt,
  DECIDE_WITHIN_MS,
  DOUBT_LOOK_BACK_MS,
  type DoubtKind,
  dataSays,
  doubtKind,
  ERASE_AFTER_MS,
  judgementOfReasons,
  neverDoubted,
  PHOTO_NEAR_KM,
  PHOTO_WITHIN_MS,
  photoBacks,
  plainMisuse,
  REMIND_AFTER_MS,
  ruleStopped,
  victimsTold,
  withoutWords,
} from "./doubt";
import type { FieldState, FieldStates } from "./fieldState";
import type { ModelJudgement } from "./triage";

const likely: ModelJudgement = { plausible: "likely", concerns: [] };
const unlikely: ModelJudgement = { plausible: "unlikely", concerns: [] };
const test_: ModelJudgement = { plausible: "unsure", concerns: ["test"] };
const none = { otherPhones: false, freshPhoto: false, gps: false };
const value = (one: unknown): FieldState => ({ state: "value", value: one, origin: "tappedOption" }) as FieldState;

describe("what counts as the model's doubt", () => {
  test("a clear doubt is unlikely or a named problem; unsure, pastEvent and a wrong kind alone are none", () => {
    expect(clearDoubt(unlikely)).toBe(true);
    for (const concern of ["test", "joke", "abuse", "notADisaster"] as const)
      expect(clearDoubt({ plausible: "likely", concerns: [concern] })).toBe(true);
    expect(clearDoubt({ plausible: "unsure", concerns: [] })).toBe(false);
    expect(clearDoubt({ plausible: "likely", concerns: ["pastEvent"] })).toBe(false);
    expect(clearDoubt({ plausible: "unsure", concerns: ["inconsistentHazard"] })).toBe(false);
    expect(clearDoubt({ plausible: "unlikely", concerns: ["inconsistentHazard"] })).toBe(true);
    expect(CLEAR_REASONS).toEqual([
      "modelUnlikely",
      "concern.test",
      "concern.joke",
      "concern.abuse",
      "concern.notADisaster",
    ]);
    expect(clearDoubt(likely)).toBe(false);
  });

  test("plain misuse is a test, a joke or abuse", () => {
    for (const concern of ["test", "joke", "abuse"] as const)
      expect(plainMisuse({ plausible: "likely", concerns: [concern] })).toBe(true);
    expect(plainMisuse({ plausible: "unlikely", concerns: ["notADisaster"] })).toBe(false);
  });

  test("the first answer is read back from the triage reasons", () => {
    expect(judgementOfReasons(["searched", "modelUnlikely", "concern.joke"])).toEqual({
      plausible: "unlikely",
      concerns: ["joke"],
    });
    expect(judgementOfReasons(["searched", "modelUnsure"])).toEqual({ plausible: "unsure", concerns: [] });
    expect(judgementOfReasons(["searched", "modelLikely"])).toEqual({ plausible: "likely", concerns: [] });
    expect(judgementOfReasons(["searched", "modelOff"])).toBeNull();
  });
});

describe("what a report may go into Diragukan as", () => {
  const kind = (over: Partial<{ group: HazardGroup; first: ModelJudgement; support: typeof none }>) =>
    doubtKind(over.group ?? "B", over.first ?? unlikely, over.support ?? none);

  test("a plain test, joke or abuse with nothing behind it, whatever its kind", () => {
    expect(kind({ group: "C", first: test_ })).toBe("misuse");
    expect(kind({ first: test_ })).toBe("misuse");
    for (const support of [
      { ...none, otherPhones: true },
      { ...none, freshPhoto: true },
      { ...none, gps: true },
    ])
      expect(kind({ group: "C", first: test_, support })).toBeNull();
  });

  test("a doubted report of a kind data can back, when no other phone and no photo backs it", () => {
    expect(kind({})).toBe("suspect");
    expect(kind({ group: "A" })).toBe("suspect");
    expect(kind({ group: "C" })).toBeNull();
    expect(kind({ first: likely })).toBeNull();
    expect(kind({ support: { ...none, otherPhones: true } })).toBeNull();
    expect(kind({ support: { ...none, freshPhoto: true } })).toBeNull();
    // A GPS reading is no backing for a doubted report, only for a plain test.
    expect(kind({ support: { ...none, gps: true } })).toBe("suspect");
    expect(kind({ first: test_, support: { ...none, gps: true } })).toBe("suspect");
  });

  test("a suspect goes in only when data is silent, a plain test unless data saw the event, and waits for that data alone", () => {
    const says = (kind: DoubtKind, group: HazardGroup) =>
      (["none", "unchecked", "danger", "data", "unseeable"] as const).map((state) => dataSays(kind, group, state));
    for (const group of ["A", "B"] as const)
      expect(says("suspect", group)).toEqual(["in", "wait", "stays", "stays", "stays"]);
    expect(says("misuse", "A")).toEqual(["in", "wait", "in", "stays", "in"]);
    for (const group of ["B", "C"] as const) expect(says("misuse", group)).toEqual(["in", "in", "in", "stays", "in"]);
  });

  test("the second answer must doubt too, in the same way", () => {
    expect(agrees("misuse", test_)).toBe(true);
    expect(agrees("misuse", unlikely)).toBe(false);
    expect(agrees("suspect", unlikely)).toBe(true);
    expect(agrees("suspect", likely)).toBe(false);
  });

  test("it looks back a day, is reminded of after a day, decided in three, erased after ninety", () => {
    const hour = 3_600_000;
    expect([DOUBT_LOOK_BACK_MS, REMIND_AFTER_MS, DECIDE_WITHIN_MS, ERASE_AFTER_MS]).toEqual([
      24 * hour,
      24 * hour,
      72 * hour,
      90 * 24 * hour,
    ]);
  });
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
  test("names how they know; one marked not true also says why to its reporter", () => {
    expect(checkDecision("real", "reporterCall", "")).toEqual({ kind: "ok", reason: "reporterCall", note: null });
    expect(checkDecision("real", "news", "  Antara  ")).toEqual({ kind: "ok", reason: "news", note: "Antara" });
    expect(checkDecision("notTrue", "bpbdCall", "Tidak ada kejadian")).toEqual({
      kind: "ok",
      reason: "bpbdCall",
      note: "Tidak ada kejadian",
    });
  });

  test("is refused with no reason, with no word where one is asked, or with too long a note", () => {
    for (const reason of ["", "guess"])
      expect(checkDecision("real", reason, "cukup panjang")).toEqual({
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
