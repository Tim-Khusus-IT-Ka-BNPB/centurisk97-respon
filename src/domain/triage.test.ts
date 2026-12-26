import { describe, expect, test } from "vitest";
import type { FieldState } from "./fieldState";
import {
  type Checked,
  lifeAtRiskOf,
  livePhotoCount,
  ownScore,
  placeSignal,
  rescored,
  riskTold,
  type TriageSignals,
  triage,
} from "./triage";
import { tellsAStory, triageInput } from "./triageRequest";

const plain: TriageSignals = {
  lifeAtRisk: false,
  place: "searched",
  livePhotos: 0,
  otherReporters: 0,
  history: "none",
  completePercent: 30,
  struck: false,
};
const own = (change: Partial<TriageSignals>) => ownScore({ ...plain, ...change });
const judged = (change: Partial<TriageSignals>, checked: Partial<Checked> | null = {}) =>
  triage(
    { ...plain, ...change },
    checked && { judgement: { plausible: "likely", concerns: [] }, state: "none", base: 50, score: 50, ...checked },
  );

describe("what respon knows of a report itself", () => {
  test("a plain one starts at 40", () => {
    expect(own({})).toEqual({ base: 40, reasons: ["searched"] });
  });

  test("a phone's reading in the village, a live photo, other reporters, a handled past and detail raise it", () => {
    expect(own({ place: "gps", livePhotos: 2, otherReporters: 3, history: "handled", completePercent: 60 })).toEqual({
      base: 110,
      reasons: ["gps", "livePhoto", "otherReporters", "handledBefore", "detailed"],
    });
    expect(own({ place: "gps" }).base).toBe(60);
    expect(own({ otherReporters: 1 }).base).toBe(50);
    expect(own({ otherReporters: 2 }).base).toBe(60);
    expect(own({ otherReporters: 5 }).base).toBe(60);
    expect(own({ livePhotos: 1 }).base).toBe(55);
    expect(own({ history: "handled" }).base).toBe(50);
    expect([own({ completePercent: 59 }).base, own({ completePercent: 60 }).base]).toEqual([40, 45]);
  });

  test("doubts on the place, a false report before, or misuse of the chat lower it", () => {
    expect(own({ place: "doubted" })).toEqual({ base: 20, reasons: ["doubted"] });
    expect(own({ history: "invalid" })).toEqual({ base: 15, reasons: ["searched", "invalidBefore"] });
    expect(own({ struck: true })).toEqual({ base: 10, reasons: ["searched", "struck"] });
    expect(own({ place: "doubted", history: "invalid", struck: true }).base).toBe(-35);
  });
});

describe("how sure the desk can be of a report", () => {
  test("data-processor's answer is the score, with why its AI and the data say so", () => {
    expect(judged({})).toEqual({ tier: "sedang", score: 50, base: 50, reasons: ["searched", "modelLikely"] });
    expect(judged({ place: "gps" }, { base: 70, score: 85, state: "data" })).toEqual({
      tier: "tinggi",
      score: 85,
      base: 70,
      reasons: ["gps", "modelLikely", "dataSeen"],
    });
    expect(judged({}, { state: "danger" }).reasons).toEqual(["searched", "modelLikely", "dataDanger"]);
    for (const state of ["none", "unchecked", "unseeable"] as const)
      expect(judged({}, { state }).reasons).toEqual(["searched", "modelLikely"]);
    expect(judged({}, { judgement: { plausible: "unsure", concerns: [] } }).reasons).toEqual([
      "searched",
      "modelUnsure",
    ]);
    const concerns = ["test", "joke", "abuse", "notADisaster", "inconsistentHazard", "pastEvent"] as const;
    expect(judged({}, { judgement: { plausible: "unlikely", concerns }, base: -80, score: 0 })).toEqual({
      tier: "rendah",
      score: 0,
      base: -80,
      reasons: ["searched", "modelUnlikely", ...concerns.map((one) => `concern.${one}`)],
    });
  });

  test("its AI silent, the data still counts; with no answer at all a report stands on what respon knows", () => {
    expect(judged({}, { judgement: null, state: "danger", base: 40, score: 45 })).toEqual({
      tier: "sedang",
      score: 45,
      base: 40,
      reasons: ["searched", "modelOff", "dataDanger"],
    });
    expect(judged({}, null)).toEqual({ tier: "sedang", score: 40, base: 40, reasons: ["searched", "modelOff"] });
    expect(judged({ place: "doubted" }, null)).toMatchObject({ tier: "rendah", score: 20 });
    expect(judged({ place: "doubted", history: "invalid", struck: true }, null)).toMatchObject({ score: 0, base: -35 });
    expect(judged({ place: "gps", livePhotos: 1, otherReporters: 2, history: "handled" }, null)).toMatchObject({
      score: 100,
      base: 105,
    });
  });

  test("a life at risk goes at once, whatever else is said", () => {
    expect(
      judged({ lifeAtRisk: true }, { judgement: { plausible: "unlikely", concerns: ["joke"] }, score: 0 }),
    ).toEqual({
      tier: "darurat",
      score: 0,
      base: 50,
      reasons: ["lifeAtRisk", "searched", "modelUnlikely", "concern.joke"],
    });
  });

  test("a danger the AI heard is named beside the life at risk it is, and alone where nobody is hurt", () => {
    expect(judged({ lifeHeard: true, lifeAtRisk: true })).toMatchObject({
      tier: "darurat",
      reasons: ["lifeAtRisk", "lifeHeard", "searched", "modelLikely"],
    });
    expect(judged({ lifeHeard: true })).toMatchObject({
      tier: "sedang",
      reasons: ["lifeHeard", "searched", "modelLikely"],
    });
    expect(judged({ lifeHeard: false }).reasons).toEqual(["searched", "modelLikely"]);
  });

  test("the tiers start at 70 and 40", () => {
    const tier = (score: number) => judged({}, { score }).tier;
    expect([70, 69, 40, 39].map(tier)).toEqual(["tinggi", "sedang", "sedang", "rendah"]);
  });

  test("what the data says later takes the place of what it said; a life at risk stays what it is", () => {
    const before = { tier: "sedang", reasons: ["searched", "modelLikely", "dataDanger"] } as const;
    const later = (state: Checked["state"], score: number) => ({ judgement: null, state, base: 60, score });
    expect(rescored(before, later("data", 75))).toEqual({
      tier: "tinggi",
      score: 75,
      base: 60,
      reasons: ["searched", "modelLikely", "dataSeen"],
    });
    expect(rescored(before, later("none", 35))).toEqual({
      tier: "rendah",
      score: 35,
      base: 60,
      reasons: ["searched", "modelLikely"],
    });
    expect(rescored({ tier: "darurat", reasons: ["lifeAtRisk", "dataSeen"] }, later("danger", 20))).toEqual({
      tier: "darurat",
      score: 20,
      base: 60,
      reasons: ["lifeAtRisk", "dataDanger"],
    });
  });

  test("an AI that answers at last takes the place of none; silent still, nothing changes", () => {
    const before = { tier: "sedang", reasons: ["searched", "modelOff"] } as const;
    const answer = {
      judgement: { plausible: "unlikely", concerns: ["joke"] },
      state: "danger",
      base: -30,
      score: 0,
    } as const;
    expect(rescored(before, answer)).toEqual({
      tier: "rendah",
      score: 0,
      base: -30,
      reasons: ["searched", "modelUnlikely", "concern.joke", "dataDanger"],
    });
    expect(rescored(before, { ...answer, judgement: null, base: 40, score: 45 }).reasons).toEqual([
      "searched",
      "modelOff",
      "dataDanger",
    ]);
  });
});

describe("signals read from the report", () => {
  const value = (value: unknown) => ({ state: "value", value, origin: "tappedOption" }) as FieldState;

  test("a life at risk: the emergency path, someone trapped, someone needing help now, or anyone missing", () => {
    expect(lifeAtRiskOf({}, true)).toBe(true);
    expect(lifeAtRiskOf({}, false)).toBe(false);
    for (const trapped of ["seen", "heardOf"]) expect(lifeAtRiskOf({ trapped: value(trapped) }, false)).toBe(true);
    expect(lifeAtRiskOf({ trapped: value("unknown") }, false)).toBe(false);
    for (const help of ["seriousInjuries", "suddenIllness", "both"])
      expect(lifeAtRiskOf({ medicalHelp: value(help) }, false)).toBe(true);
    expect(lifeAtRiskOf({ medicalHelp: { state: "none", origin: "tappedOption" } }, false)).toBe(false);
    expect(lifeAtRiskOf({ missing: value(1) }, false)).toBe(true);
    expect(lifeAtRiskOf({ missing: value(0), dead: value(0), injured: value(0) }, false)).toBe(false);
  });

  test("people dead, hurt or buried are a life at risk too", () => {
    expect(lifeAtRiskOf({ victims: value("yes"), dead: value(2), injured: value(5) }, false)).toBe(true);
    expect(lifeAtRiskOf({ injured: value(1) }, false)).toBe(true);
    expect(lifeAtRiskOf({ dead: value(1) }, false)).toBe(true);
    // Hurt and already treated is not urgent; anyone missing or dead still is, and so is hurt with help not known.
    const treated: Record<string, FieldState> = {
      medicalHelp: { state: "none", origin: "tappedOption" },
      injured: value(5),
    };
    expect(lifeAtRiskOf(treated, false)).toBe(false);
    expect(lifeAtRiskOf({ ...treated, missing: value(1) }, false)).toBe(true);
    expect(lifeAtRiskOf({ ...treated, dead: value(1) }, false)).toBe(true);
    expect(
      lifeAtRiskOf({ ...treated, medicalHelp: { state: "confirmedUnknown", origin: "tappedOption" } }, false),
    ).toBe(true);
    const chronology = (...steps: string[][]) =>
      ({ state: "value", value: { steps, otherText: {}, note: null, text: "" }, origin: "tappedOption" }) as FieldState;
    for (const id of ["peopleBuried", "residentsTrapped", "peopleTrapped", "peopleSweptAway"]) {
      expect(lifeAtRiskOf({ chronology: chronology([], [], ["houses", id]) }, false), id).toBe(true);
    }
    // So are a slope still moving and a river a landslide has closed.
    for (const id of ["stillMoving", "riverBlocked", "riverDammed"])
      expect(lifeAtRiskOf({ chronology: chronology(["houses", id]) }, false), id).toBe(true);
    expect(lifeAtRiskOf({ chronology: chronology(["houses", "newCracksNotMoving"]) }, false)).toBe(false);
  });

  test("a step read from a story tells of who was in danger before, once its words say that all are safe", () => {
    const value = { steps: [["residentsTrapped"]], otherText: {}, note: null, text: "" };
    const read = { state: "value", value, origin: "quote", quote: "nenek terjebak. semua sudah selamat." } as const;
    const safe = { state: "none", origin: "quote", quote: "semua sudah selamat" } as const;
    expect(lifeAtRiskOf({ chronology: read, trapped: safe }, false)).toBe(false);
    const sunda = { ...safe, quote: "kabeh geus salamet", translation: "semua sudah selamat" };
    expect(lifeAtRiskOf({ chronology: read, trapped: sunda }, false)).toBe(false);
    for (const [chronology, trapped] of [
      // Tapped, either of them stands.
      [{ state: "value", value, origin: "tappedOption" }, safe],
      [read, { state: "none", origin: "tappedOption" }],
      [read, { ...safe, quote: "sudah dievakuasi" }],
      [read, { ...safe, state: "confirmedUnknown" }],
      [read, undefined],
      // The slope still moves, whoever is safe.
      [{ ...read, value: { ...value, steps: [["stillMoving"]] } }, safe],
    ] as const)
      expect(lifeAtRiskOf({ chronology, trapped }, false)).toBe(true);
    expect(lifeAtRiskOf({ trapped: safe }, false)).toBe(false);
  });

  test("someone in danger whom the AI heard is one by itself, though nobody is hurt yet", () => {
    const told = { state: "none", origin: "quote", quote: "belum ada korban" } as const;
    const unhurt = { state: "none", origin: "tappedOption" } as const;
    const unknown = { state: "confirmedUnknown", origin: "quote", quote: "belum tahu" } as const;
    for (const victims of [undefined, value("yes"), told, unhurt, unknown]) {
      const states = victims === undefined ? {} : { victims };
      expect(lifeAtRiskOf(states, false, true)).toBe(true);
      expect(lifeAtRiskOf(states, false, false)).toBe(false);
      expect(lifeAtRiskOf(states, false)).toBe(false);
    }
  });

  test("a landslide told still growing is one; no other kind is by that alone", () => {
    const growing = { currentState: value("growing") };
    expect(lifeAtRiskOf({ hazardType: value("landslide"), ...growing }, false)).toBe(true);
    expect(lifeAtRiskOf({ hazardType: value("flood"), ...growing }, false)).toBe(false);
    expect(lifeAtRiskOf({ hazardType: value("landslide"), currentState: value("over") }, false)).toBe(false);
  });

  test("news tells of a life at risk only where the report did not tell of it before", () => {
    const trapped = { trapped: value("seen") };
    const hurt = { medicalHelp: value("both") };
    expect(riskTold({}, {})).toBe(false);
    expect(riskTold({}, trapped)).toBe(true);
    expect(riskTold(trapped, trapped)).toBe(false);
    expect(riskTold(trapped, { trapped: value("heardOf") })).toBe(false);
    expect(riskTold(trapped, { ...trapped, ...hurt })).toBe(true);
    expect(riskTold({ ...trapped, ...hurt }, hurt)).toBe(false);
    const slope = (state: string) => ({ hazardType: value("landslide"), currentState: value(state) });
    expect(riskTold(slope("steady"), slope("growing"))).toBe(true);
    expect(riskTold(slope("growing"), slope("growing"))).toBe(false);
    const steps = (...ids: string[]) => ({
      chronology: {
        state: "value",
        value: { steps: [["houses"], ids], otherText: {}, note: null, text: "" },
        origin: "tappedOption",
      } as FieldState,
    });
    expect(riskTold(steps("peopleTrapped"), steps("peopleTrapped", "roads"))).toBe(false);
    expect(riskTold(steps("peopleTrapped"), steps("peopleTrapped", "peopleSweptAway"))).toBe(true);
  });

  test("more people missing, dead or hurt are news of one; as many or fewer are not", () => {
    const none = { state: "none", origin: "boxEntry" } as const;
    for (const id of ["missing", "dead", "injured"] as const) {
      expect(riskTold({}, { [id]: value(1) }), id).toBe(true);
      expect(riskTold({ [id]: none }, { [id]: value(1) }), id).toBe(true);
      expect(riskTold({ [id]: value(2) }, { [id]: value(3) }), id).toBe(true);
      expect(riskTold({ [id]: value(2) }, { [id]: value(2) }), id).toBe(false);
      expect(riskTold({ [id]: value(3) }, { [id]: value(2) }), id).toBe(false);
      expect(riskTold({ [id]: value(1) }, { [id]: none }), id).toBe(false);
      expect(riskTold({ [id]: value(1) }, {}), id).toBe(false);
    }
    // Other counts tell of none.
    expect(riskTold({}, { displacedPeople: value(40), housesHeavy: value(3) })).toBe(false);
  });

  test("the place: a doubted reading outweighs all, then a phone's reading, then a search", () => {
    const place = (precision: string) => ({ place: value({ precision }) }) as never;
    const photo = (doubts: string[]) => ({ badge: "deviceGps", far: false, doubts });
    expect(placeSignal(place("gpsPoint"), [photo([])])).toBe("gps");
    expect(placeSignal(place("villageLevel"), [])).toBe("searched");
    expect(placeSignal({}, [])).toBe("searched");
    expect(placeSignal(place("gpsPoint"), [photo([]), photo(["jump"])])).toBe("doubted");
  });

  test("live photos are camera photos with their place, taken near the reported one", () => {
    expect(
      livePhotoCount([
        { badge: "deviceGps", far: false, doubts: [] },
        { badge: "photoData", far: false, doubts: [] },
        { badge: "photoData", far: true, doubts: [] },
        { badge: "none", far: false, doubts: [] },
      ]),
    ).toBe(2);
  });
});

describe("what the model reads of a report being sent", () => {
  const value = (value: unknown) => ({ state: "value", value, origin: "tappedOption" }) as FieldState;
  const SENT = Date.UTC(2026, 10, 29, 7, 30);

  test("a report tells a story when its chronology holds words of its reporter", () => {
    const chronology = (note: string | null) => value({ steps: [["rain"]], otherText: {}, note, text: "Hujan." });
    expect(tellsAStory({ chronology: chronology("air naik terus") })).toBe(true);
    expect(tellsAStory({ chronology: chronology(null) })).toBe(false);
    expect(tellsAStory({ chronology: { state: "confirmedUnknown", origin: "tappedOption" } })).toBe(false);
    expect(tellsAStory({})).toBe(false);
  });

  test("the hazard, the place by name, the time, each value by its ids and a none as null", () => {
    const input = triageInput(
      {
        hazardType: value("flood"),
        hazardSubtype: value("riverOverflow"),
        place: value({
          villageName: "Sukamaju",
          districtName: "Baktiya",
          regencyName: "Aceh Utara",
          provinceName: "Aceh",
          precision: "villageLevel",
        }),
        eventTime: value({ kind: "dateTime", localDate: "2026-11-29", localTime: "14:30", zone: "WIB" }),
        dead: value(0),
        missing: { state: "none", origin: "tappedOption" } as FieldState,
        waterDepth: value("chest"),
        urgentNeeds: value({ optionIds: ["readyMeals", "cleanWater"], otherText: null }),
        injured: { state: "confirmedUnknown", origin: "tappedOption" } as FieldState,
        displacedPeople: value(40),
        shelters: value("balai desa"),
        // A field another hazard asks is not read.
        magnitude: value(6),
      } as never,
      { words: ["air sampai dada", "Sukamaju"], written: ["air sampai dada"] },
      SENT,
    );
    expect(input).toEqual({
      hazard: "flood, riverOverflow",
      place: "Sukamaju, Baktiya, Aceh Utara, Aceh",
      eventTime: "2026-11-29 14:30 WIB; sent 2026-11-29T07:30:00.000Z",
      values: expect.objectContaining({
        dead: 0,
        missing: null,
        waterDepth: "chest",
        urgentNeeds: ["readyMeals", "cleanWater"],
        displacedPeople: 40,
        shelters: "balai desa",
      }),
      words: ["air sampai dada", "Sukamaju"],
      written: ["air sampai dada"],
    });
    expect(input.values).not.toHaveProperty("injured");
    expect(input.values).not.toHaveProperty("magnitude");
    expect(input.values).not.toHaveProperty("place");
    expect(input.values).not.toHaveProperty("eventTime");
  });

  test("of more than the AI is given, the first lines alone, each whole", () => {
    const long = (letter: string, length = 6000) => letter.repeat(length);
    const words = [long("a"), long("b"), long("c"), long("d"), "e"];
    const input = triageInput({}, { words, written: [long("a", 20_000), "e"] }, SENT);
    expect(input.words).toEqual(words.slice(0, 3));
    expect(input.written).toEqual([long("a", 20_000)]);
  });

  test("what was not told says so, and a date alone or an old event reads as such", () => {
    const NO_LINES = { words: [], written: [] };
    expect(triageInput({}, NO_LINES, SENT)).toMatchObject({
      hazard: "not told",
      place: "not told",
      eventTime: "not told; sent 2026-11-29T07:30:00.000Z",
      values: {},
    });
    const at = (eventTime: unknown) => triageInput({ eventTime: value(eventTime) }, NO_LINES, SENT).eventTime;
    expect(at({ kind: "dateOnly", localDate: "2026-11-28", zone: "WITA" })).toBe(
      "2026-11-28; sent 2026-11-29T07:30:00.000Z",
    );
    expect(at({ kind: "olderThan30Days" })).toBe("more than 30 days ago; sent 2026-11-29T07:30:00.000Z");
    expect(
      triageInput({ eventTime: { state: "confirmedUnknown", origin: "tappedOption" } as FieldState }, NO_LINES, SENT)
        .eventTime,
    ).toBe("not told; sent 2026-11-29T07:30:00.000Z");
  });
});
