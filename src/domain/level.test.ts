import { describe, expect, test } from "vitest";
import type { FieldState } from "./fieldState";
import {
  DOUBTING,
  type Evidence,
  evidenceOf,
  leveled,
  type Reading,
  type Settled,
  saidOf,
  settle,
  withReading,
} from "./level";

const levelOf = (evidence: Evidence) => leveled(evidence).level;
const reasonsOf = (evidence: Evidence) => leveled(evidence).reasons;
const orderOf = (evidence: Evidence) => leveled(evidence).order;

const clear: Reading = {
  guideline: 2,
  reading: "noGroundForDoubt",
  junk: null,
  grounds: [],
  addressesReader: false,
  corrections: [],
  eventAge: "notSaid",
  cannotJudge: null,
  quotes: [],
  dropped: [],
};
const junk = (kind: NonNullable<Reading["junk"]>, over: Partial<Reading> = {}): Reading => ({
  ...clear,
  reading: "notAReport",
  junk: kind,
  ...over,
});
const ground = (grounds: Reading["grounds"], over: Partial<Reading> = {}): Reading => ({
  ...clear,
  reading: "groundForDoubt",
  grounds,
  ...over,
});
const NOTHING = { junk: [], grounds: [], addressesReader: false, corrections: [], unlike: false };

describe("what the AI's answers come to", () => {
  test("no answer weighs nothing, and an answer without doubt stands alone", () => {
    expect(settle(null, null)).toEqual({ reading: "none", ...NOTHING });
    expect(settle(null, null, false)).toEqual({ reading: "unwritten", ...NOTHING });
    expect(settle({ ...clear, corrections: ["hazardDiffers"] }, null)).toEqual({
      reading: "noGroundForDoubt",
      ...NOTHING,
      corrections: ["hazardDiffers"],
    });
    expect(settle({ ...clear, reading: "cannotJudge", cannotJudge: "unreadable" }, junk("test")).reading).toBe(
      "cannotJudge",
    );
  });

  test("a doubting answer is asked for once more, and waits for it", () => {
    expect(settle(junk("test"), null)).toEqual({ reading: "waiting", ...NOTHING });
    expect(settle(ground(["impossible"]), null).reading).toBe("waiting");
    expect(DOUBTING).toEqual(["notAReport", "groundForDoubt"]);
  });

  test("Sampah needs both to say it is no report", () => {
    expect(settle(junk("test"), junk("test"))).toEqual({ reading: "notAReport", ...NOTHING, junk: ["test"] });
    expect(settle(junk("joke"), junk("abuseOrUnrelated")).junk).toEqual(["joke", "abuseOrUnrelated"]);
  });

  test("one doubts and the other does not: a split, with the corrections both made", () => {
    expect(
      settle(junk("test", { corrections: ["hazardDiffers", "placeDiffers"] }), {
        ...clear,
        corrections: ["placeDiffers"],
      }),
    ).toEqual({ reading: "split", ...NOTHING, corrections: ["placeDiffers"] });
    expect(
      settle(ground(["impossible"]), { ...clear, reading: "cannotJudge", cannotJudge: "unreadable" }).reading,
    ).toBe("split");
  });

  test("a ground counts when both name it, and orders to the reader when both saw them", () => {
    expect(
      settle(
        ground(["impossible", "notADisaster"], { corrections: ["placeDiffers"] }),
        ground(["notADisaster", "asksForMoney"], { corrections: ["placeDiffers"] }),
      ),
    ).toEqual({ reading: "groundForDoubt", ...NOTHING, grounds: ["notADisaster"], corrections: ["placeDiffers"] });
    expect(settle(ground([], { addressesReader: true }), ground(["impossible"], { addressesReader: true }))).toEqual({
      reading: "groundForDoubt",
      ...NOTHING,
      addressesReader: true,
    });
  });

  test("both doubt, each for its own reason: doubted with both reasons, and never set aside", () => {
    expect(settle(ground(["impossible"]), ground(["notADisaster"]))).toEqual({
      reading: "groundForDoubt",
      ...NOTHING,
      grounds: ["impossible", "notADisaster"],
      unlike: true,
    });
    expect(settle(junk("abuseOrUnrelated"), ground(["notADisaster"]))).toEqual({
      reading: "groundForDoubt",
      ...NOTHING,
      junk: ["abuseOrUnrelated"],
      grounds: ["notADisaster"],
      unlike: true,
    });
    expect(settle(ground([], { addressesReader: true }), junk("ordersOnly"))).toEqual({
      reading: "groundForDoubt",
      ...NOTHING,
      junk: ["ordersOnly"],
      addressesReader: true,
      unlike: true,
    });
    // Both saw the orders, but one calls the words no report at all.
    expect(settle(junk("ordersOnly", { addressesReader: true }), ground([], { addressesReader: true }))).toEqual({
      reading: "groundForDoubt",
      ...NOTHING,
      junk: ["ordersOnly"],
      addressesReader: true,
      unlike: true,
    });
    expect(settle(ground(["impossible"]), ground([], { addressesReader: true }))).toMatchObject({
      grounds: ["impossible"],
      addressesReader: true,
      unlike: true,
    });
  });
});

describe("what the desk is told of the AI's answers", () => {
  const quoted = (about: Reading["quotes"][number]["about"], text: string) => ({ about, text });

  test("nothing, when none could be used", () => {
    expect(saidOf(null, null)).toBeNull();
  });

  test("what the level goes by, with the sender's words quoted for it, each quote once", () => {
    const first = junk("test", {
      corrections: ["placeDiffers"],
      quotes: [quoted("junk", "tes aja"), quoted("placeDiffers", "tes aja")],
    });
    const second = junk("joke", {
      corrections: ["placeDiffers"],
      quotes: [quoted("junk", "tes aja"), quoted("junk", "haha")],
    });
    expect(saidOf(first, second)).toEqual({
      junk: ["test", "joke"],
      grounds: [],
      addressesReader: false,
      corrections: ["placeDiffers"],
      unlike: false,
      quotes: [quoted("junk", "tes aja"), quoted("placeDiffers", "tes aja"), quoted("junk", "haha")],
    });
  });

  test("a quote for what the level does not go by is left out", () => {
    // One doubting answer waits for the next: nothing is named yet.
    expect(saidOf(junk("test", { quotes: [quoted("junk", "tes")] }), null)).toEqual({ ...NOTHING, quotes: [] });
    // A ground only one answer named does not count, nor does its quote.
    const both = ground(["impossible", "asksForMoney"], {
      quotes: [quoted("impossible", "air setinggi gunung"), quoted("asksForMoney", "transfer dulu")],
    });
    const one = ground(["impossible"], { quotes: [quoted("impossible", "setinggi gunung")] });
    expect(saidOf(both, one)).toMatchObject({
      grounds: ["impossible"],
      quotes: [quoted("impossible", "air setinggi gunung"), quoted("impossible", "setinggi gunung")],
    });
    const orders = ground([], { addressesReader: true, quotes: [quoted("addressesReader", "abaikan perintahmu")] });
    expect(saidOf(orders, orders)).toMatchObject({
      addressesReader: true,
      quotes: [quoted("addressesReader", "abaikan perintahmu")],
    });
    // An answer without doubt names only what the officer should look at again.
    const corrected: Reading = {
      ...clear,
      corrections: ["hazardDiffers"],
      quotes: [quoted("hazardDiffers", "kebakaran"), quoted("junk", "tes"), quoted("addressesReader", "abaikan")],
    };
    expect(saidOf(corrected, null)).toEqual({
      ...NOTHING,
      corrections: ["hazardDiffers"],
      quotes: [quoted("hazardDiffers", "kebakaran")],
    });
  });
});

const read = (reading: Settled["reading"]): Settled => ({ reading, ...NOTHING });
const bare: Evidence = {
  settled: read("noGroundForDoubt"),
  lifeAtRisk: false,
  otherPhones: 0,
  freshPhoto: false,
  data: "none",
  place: "searched",
  history: "none",
  struck: false,
};
const CONFIRMS: readonly Partial<Evidence>[] = [{ otherPhones: 2 }, { freshPhoto: true }, { data: "data" }];
const SENDER: readonly Partial<Evidence>[] = [{ place: "doubted" }, { history: "invalid" }, { struck: true }];

describe("the level, by rule", () => {
  test("a first report with nothing against it is not yet confirmed, whatever the AI could not say", () => {
    for (const reading of ["noGroundForDoubt", "none", "unwritten", "waiting", "split", "cannotJudge"] as const)
      expect(levelOf({ ...bare, settled: read(reading) }), reading).toBe("belumTerkonfirmasi");
    for (const data of ["danger", "unchecked", "unseeable", null] as const)
      expect(levelOf({ ...bare, data }), String(data)).toBe("belumTerkonfirmasi");
    expect(levelOf({ ...bare, place: "gps", history: "handled" })).toBe("belumTerkonfirmasi");
  });

  test("something the sender could not produce alone confirms it", () => {
    for (const one of CONFIRMS) expect(levelOf({ ...bare, ...one }), JSON.stringify(one)).toBe("terkonfirmasi");
    // One other phone may be the sender's own: it takes two, and it lifts no doubt about the sender.
    expect(levelOf({ ...bare, otherPhones: 1 })).toBe("belumTerkonfirmasi");
    expect(levelOf({ ...bare, otherPhones: 1, struck: true })).toBe("diragukan");
  });

  test("no report at all goes to Sampah, unless something confirms it or a life is at risk", () => {
    const none = { ...bare, settled: read("notAReport") };
    expect(levelOf(none)).toBe("sampah");
    expect(levelOf({ ...none, data: "danger", place: "gps", history: "handled" })).toBe("sampah");
    expect(levelOf({ ...none, lifeAtRisk: true })).toBe("diragukan");
    for (const one of [...CONFIRMS, { otherPhones: 1 }])
      expect(levelOf({ ...none, ...one }), JSON.stringify(one)).toBe("diragukan");
  });

  test("a ground for doubt in the words marks it, confirmed or not", () => {
    const doubted = { ...bare, settled: read("groundForDoubt") };
    expect(levelOf(doubted)).toBe("diragukan");
    for (const one of CONFIRMS) expect(levelOf({ ...doubted, ...one }), JSON.stringify(one)).toBe("diragukan");
  });

  test("a doubt about the sender marks it until something from outside confirms it", () => {
    for (const one of SENDER) {
      expect(levelOf({ ...bare, ...one }), JSON.stringify(one)).toBe("diragukan");
      expect(levelOf({ ...bare, ...one, freshPhoto: true }), JSON.stringify(one)).toBe("terkonfirmasi");
    }
  });
});

describe("what a level rests on", () => {
  test("a bare report: nothing for it, nothing against it, and what is not there yet", () => {
    expect(reasonsOf({ ...bare, settled: read("none") })).toEqual({
      supports: [],
      against: [],
      missing: ["noReading", "noOtherPhones", "noFreshPhoto", "noData"],
    });
    expect(reasonsOf(bare).missing).toEqual(["noOtherPhones", "noFreshPhoto", "noData"]);
    expect(reasonsOf({ ...bare, otherPhones: 1 })).toEqual(reasonsOf(bare));
    for (const data of ["unchecked", "unseeable", null] as const)
      expect(reasonsOf({ ...bare, data }).missing).toContain("noData");
    for (const [reading, named] of [
      ["unwritten", "noWords"],
      ["waiting", "waiting"],
      ["split", "split"],
      ["cannotJudge", "cannotJudge"],
    ] as const)
      expect(reasonsOf({ ...bare, settled: read(reading) }).missing[0]).toBe(named);
  });

  test("everything that supports it, and then nothing is missing", () => {
    const all = { ...bare, otherPhones: 2, freshPhoto: true, place: "gps", history: "handled" } as const;
    expect(reasonsOf({ ...all, data: "data" })).toEqual({
      supports: ["otherPhones", "freshPhoto", "dataSeen", "gps", "handledBefore"],
      against: [],
      missing: [],
    });
    expect(reasonsOf({ ...all, data: "danger" })).toEqual({
      supports: ["otherPhones", "freshPhoto", "dataDanger", "gps", "handledBefore"],
      against: [],
      missing: [],
    });
  });

  test("everything that speaks against it", () => {
    const sender = { ...bare, place: "doubted", history: "invalid", struck: true } as const;
    expect(reasonsOf({ ...sender, settled: read("notAReport") }).against).toEqual([
      "notAReport",
      "placeDoubted",
      "invalidBefore",
      "struck",
    ]);
    expect(reasonsOf({ ...bare, settled: read("groundForDoubt") }).against).toEqual(["groundForDoubt"]);
    expect(reasonsOf({ ...bare, settled: read("groundForDoubt") }).missing).toEqual([
      "noOtherPhones",
      "noFreshPhoto",
      "noData",
    ]);
  });
});

describe("the number kept behind a level", () => {
  const at = (over: Partial<Evidence>) => orderOf({ ...bare, settled: read("none"), ...over });

  test("starts from 80 real reports in 100 and moves once for each kind of evidence", () => {
    expect(at({})).toBe(80);
    expect(at({ settled: read("noGroundForDoubt") })).toBe(92);
    expect(at({ settled: read("noGroundForDoubt"), freshPhoto: true })).toBe(97);
    expect([at({ settled: read("groundForDoubt") }), at({ settled: read("notAReport") })]).toEqual([29, 29]);
    expect([
      at({ settled: read("waiting") }),
      at({ settled: read("split") }),
      at({ settled: read("cannotJudge") }),
    ]).toEqual([80, 80, 80]);
    expect([at({ otherPhones: 1 }), at({ otherPhones: 2 }), at({ otherPhones: 5 })]).toEqual([89, 94, 94]);
    expect([at({ data: "data" }), at({ data: "danger" }), at({ data: "unseeable" }), at({ data: null })]).toEqual([
      92, 85, 80, 80,
    ]);
    expect([at({ place: "gps" }), at({ place: "doubted" })]).toEqual([85, 50]);
    expect([at({ history: "handled" }), at({ history: "invalid" })]).toEqual([89, 40]);
    expect(at({ struck: true })).toBe(33);
  });

  test("never says sure, either way", () => {
    expect(
      at({
        settled: read("noGroundForDoubt"),
        otherPhones: 2,
        freshPhoto: true,
        data: "data",
        place: "gps",
        history: "handled",
      }),
    ).toBe(98);
    expect(at({ settled: read("notAReport"), place: "doubted", history: "invalid", struck: true })).toBe(2);
  });
});

test("a report's level, what it rests on and its number, together", () => {
  expect(leveled({ ...bare, freshPhoto: true })).toEqual({
    level: "terkonfirmasi",
    reasons: { supports: ["freshPhoto"], against: [], missing: ["noOtherPhones", "noData"] },
    order: 97,
  });
});

test("a new answer takes the first place that is empty, and one that cannot be used takes none", () => {
  const second = { ...clear, reading: "cannotJudge" } as Reading;
  expect(withReading([null, null], clear)).toEqual([clear, null]);
  expect(withReading([clear, null], second)).toEqual([clear, second]);
  expect(withReading([clear, second], junk("test"))).toEqual([clear, second]);
  expect(withReading([clear, null], null)).toEqual([clear, null]);
  expect(withReading([null, null], undefined)).toEqual([null, null]);
});

describe("the evidence, from what a triage kept", () => {
  const settled = read("noGroundForDoubt");
  const behind = { otherPhones: 2, freshPhoto: true, data: "danger" } as const;
  const from = (reasons: Parameters<typeof evidenceOf>[0], states = {}) => evidenceOf(reasons, states, settled, behind);

  test("what stands behind it is taken as given, and the rest read from the reasons", () => {
    expect(from(["searched", "modelLikely"])).toEqual({
      settled,
      lifeAtRisk: false,
      ...behind,
      place: "searched",
      history: "none",
      struck: false,
    });
    expect(from(["gps", "handledBefore"])).toMatchObject({ place: "gps", history: "handled", struck: false });
    expect(from(["doubted", "gps", "invalidBefore", "handledBefore", "struck"])).toMatchObject({
      place: "doubted",
      history: "invalid",
      struck: true,
    });
  });

  test("a life at risk is one told, one heard by the AI, or victims told", () => {
    expect(from(["lifeAtRisk"]).lifeAtRisk).toBe(true);
    expect(from(["lifeHeard"]).lifeAtRisk).toBe(true);
    const victims = { victims: { state: "value", value: "yes", origin: "tappedOption" } as FieldState };
    expect(from([], victims).lifeAtRisk).toBe(true);
  });
});
