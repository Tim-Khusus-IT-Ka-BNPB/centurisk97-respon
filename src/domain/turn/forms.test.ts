import { describe, expect, test } from "vitest";
import type { FieldState, FieldStates } from "../fieldState";
import { type AnswerContext, applyAnswer, type CardAnswer } from "./answer";
import { type DraftContent, EMPTY_CONTENT, type Question } from "./content";

const NOW = Date.parse("2026-11-23T03:00:00.000Z");
const context: AnswerContext = {
  nowMs: NOW,
  zone: "WIB",
  reporter: { name: "Uji Satu", number: "+6280000000001" },
  phraseOf: (key) => `phrase ${key.split(".").slice(-2, -1)[0]}`,
  photoCount: 0,
};
const tapped = (value: string): FieldState => ({ state: "value", value, origin: "tappedOption" });
const with_ = (states: FieldStates, extra: Partial<DraftContent> = {}): DraftContent => ({
  ...EMPTY_CONTENT,
  states,
  ...extra,
});
const answer = (optionIds: string[] = [], values: Record<string, string> = {}): CardAnswer => ({ optionIds, values });
const apply = (question: Question, given: CardAnswer, content: DraftContent = EMPTY_CONTENT) =>
  applyAnswer(question, given, content, context);
const states = (result: ReturnType<typeof apply>) => (result.kind === "applied" ? result.content.states : null);
const flood = { hazardType: tapped("flood") };

describe("number forms", () => {
  const victims = { kind: "numberForm", groupId: "victims", fieldIds: ["dead", "missing", "injured"] } as const;
  test("0 is a none, a count a value, empty not yet known, belum tahu not known, tidak ada a none", () => {
    const result = apply(victims, answer([], { dead: "0", missing: "", injured: "12" }));
    expect(result).toEqual({
      kind: "applied",
      content: with_({
        dead: { state: "none", origin: "boxEntry" },
        missing: { state: "notYetKnown" },
        injured: { state: "value", value: 12, origin: "boxEntry" },
      }),
    });
    for (const typed of ["belum tahu juga", "saya belum tahu", "nihil sekali", "2 tidak ada"])
      expect(apply(victims, answer([], { dead: typed })).kind, typed).toBe("invalid");
    expect(states(apply(victims, answer([], { dead: "Belum tahu", missing: "tidak ada" })))).toMatchObject({
      dead: { state: "confirmedUnknown", origin: "boxEntry" },
      missing: { state: "none", origin: "boxEntry" },
    });
  });

  test("the form buttons settle empty boxes only, and keep a box already filled from words", () => {
    const told = with_({
      dead: { state: "none", origin: "quote", quote: "tidak ada korban jiwa" },
      missing: { state: "value", value: 2, origin: "quote", quote: "dua hilang" },
    });
    const cleared = apply(victims, answer([], {}), told);
    expect(states(cleared)?.dead).toEqual({ state: "notYetKnown" });
    const none = apply(victims, answer(["allNone"], { injured: "3" }), told);
    expect(states(none)).toEqual({
      dead: { state: "none", origin: "quote", quote: "tidak ada korban jiwa" },
      missing: { state: "value", value: 2, origin: "quote", quote: "dua hilang" },
      injured: { state: "value", value: 3, origin: "boxEntry" },
    });
    const unknown = apply(victims, answer(["allUnknown"]), with_({ dead: { state: "notYetKnown" } }));
    expect(states(unknown)).toEqual({
      dead: { state: "confirmedUnknown", origin: "tappedOption" },
      missing: { state: "confirmedUnknown", origin: "tappedOption" },
      injured: { state: "confirmedUnknown", origin: "tappedOption" },
    });
    expect(
      states(apply(victims, answer(["allNone"]), with_({ dead: { state: "confirmedUnknown", origin: "boxEntry" } })))
        ?.dead,
    ).toEqual({ state: "none", origin: "tappedOption" });
  });

  test("ada, a fraction and a count over the maximum are refused naming each box; buttons other than the two are stale", () => {
    expect(apply(victims, answer([], { dead: "ada", missing: "1,5", injured: "1000001" }))).toEqual({
      kind: "invalid",
      errors: [
        { fieldId: "dead", rule: "countNeeded", params: { label: "field.dead.label", max: 100_000 } },
        { fieldId: "missing", rule: "wholeNumber", params: { label: "field.missing.label", max: 100_000 } },
        { fieldId: "injured", rule: "tooLarge", params: { label: "field.injured.label", max: 1_000_000 } },
      ],
    });
    expect(apply(victims, answer(["allNone", "allUnknown"]))).toEqual({ kind: "stale" });
    expect(apply(victims, answer(["send"]))).toEqual({ kind: "stale" });
  });
});

describe("text questions", () => {
  const shelters = { kind: "textQuestion", fieldId: "shelters" } as const;
  test("words are masked and stored as typed; Tidak tahu, belum tahu and tidak ada are their states", () => {
    expect(states(apply(shelters, answer([], { shelters: "  masjid  dekat rumah Uji Satu " })))?.shelters).toEqual({
      state: "value",
      value: "masjid dekat rumah [nama pelapor]",
      origin: "boxEntry",
    });
    expect(states(apply(shelters, answer(["unknown"])))?.shelters).toEqual({
      state: "confirmedUnknown",
      origin: "tappedOption",
    });
    expect(states(apply(shelters, answer([], { shelters: "belum diketahui" })))?.shelters).toEqual({
      state: "confirmedUnknown",
      origin: "boxEntry",
    });
    expect(states(apply(shelters, answer([], { shelters: "Tidak ada" })))?.shelters).toEqual({
      state: "none",
      origin: "boxEntry",
    });
    expect(apply(shelters, answer(["unknown", "x"]))).toEqual({ kind: "stale" });
    expect(apply(shelters, answer(["x"]))).toEqual({ kind: "stale" });
  });

  test("300 characters pass, 301 are refused with the length; empty stays not yet known", () => {
    expect(states(apply(shelters, answer([], { shelters: "a".repeat(300) })))?.shelters).toMatchObject({
      state: "value",
    });
    expect(apply(shelters, answer([], { shelters: "a".repeat(301) }))).toEqual({
      kind: "invalid",
      errors: [
        { fieldId: "shelters", rule: "text.tooLong", params: { label: "field.shelters.label", length: 301, max: 300 } },
      ],
    });
    for (const typed of [undefined, " "])
      expect(apply(shelters, answer([], typed === undefined ? {} : { shelters: typed }))).toEqual({
        kind: "applied",
        content: with_({ shelters: { state: "notYetKnown" } }),
      });
  });
});

describe("event time", () => {
  const time = { kind: "eventTime" } as const;
  const stored = (given: CardAnswer, zone: AnswerContext["zone"] = "WIB") => {
    const result = applyAnswer(time, given, EMPTY_CONTENT, { ...context, zone }, null);
    return result.kind === "applied" ? result.content.states.eventTime : result;
  };
  test("today, yesterday and another date, each with or without a typed hour, in the zone of the place", () => {
    expect(stored(answer(["today"]))).toEqual({
      state: "value",
      value: { kind: "dateOnly", localDate: "2026-11-23", zone: "WIB" },
      origin: "tappedOption",
    });
    expect(stored(answer(["today"], { hour: " 09.05 " }))).toMatchObject({ value: { localTime: "09:05" } });
    expect(stored(answer(["yesterday"], { hour: "23.00" }))).toMatchObject({ value: { localTime: "23:00" } });
    expect(stored(answer(["yesterday"], { hour: "9.05" }), "WIT")).toEqual({
      state: "value",
      value: { kind: "dateTime", localDate: "2026-11-22", localTime: "09:05", zone: "WIT" },
      origin: "boxEntry",
    });
    expect(stored(answer(["otherDate"], { date: " 2026-11-20 ", hour: "" }))).toEqual({
      state: "value",
      value: { kind: "dateOnly", localDate: "2026-11-20", zone: "WIB" },
      origin: "boxEntry",
    });
    expect(stored(answer(["today", "hourUnknown"], { hour: "23:59", date: "2020-01-01" }))).toEqual({
      state: "value",
      value: { kind: "dateOnly", localDate: "2026-11-23", zone: "WIB" },
      origin: "tappedOption",
    });
    expect(stored(answer(["olderThan30Days"], { date: "x", hour: "y" }))).toEqual({
      state: "value",
      value: { kind: "olderThan30Days" },
      origin: "tappedOption",
    });
  });

  test("no date, a bad date, a bad hour, the future and over 30 days are refused at their field", () => {
    const error = (fieldId: string, rule: string, label: string) => ({
      kind: "invalid",
      errors: [{ fieldId, rule, params: { label } }],
    });
    expect(stored(answer([]))).toEqual(error("date", "time.dateRequired", "card.timeCard.date"));
    expect(stored(answer(["otherDate"], { date: " " }))).toEqual(
      error("date", "time.dateRequired", "card.timeCard.date"),
    );
    expect(stored(answer(["otherDate"]))).toEqual(error("date", "time.dateRequired", "card.timeCard.date"));
    expect(stored(answer(["otherDate"], { date: "2026-02-30" }))).toEqual(
      error("date", "time.dateRequired", "card.timeCard.date"),
    );
    expect(stored(answer([], { date: "2026-11-20" }))).toEqual(
      error("date", "time.dateRequired", "card.timeCard.date"),
    );
    for (const hour of ["24.00", "10.60", "1000", "x", "10.30x", "x10.30"])
      expect(stored(answer(["today"], { hour }))).toEqual(error("hour", "time.hourFormat", "card.timeCard.hour"));
    expect(stored(answer(["today"], { hour: "10.11" }))).toEqual(error("date", "time.inFuture", "card.timeCard.date"));
    expect(stored(answer(["today"], { hour: "10.10" }))).toMatchObject({ state: "value" });
    expect(stored(answer(["otherDate"], { date: "2026-10-23", hour: "09.59" }))).toEqual(
      error("date", "time.tooOld", "card.timeCard.date"),
    );
    expect(stored(answer(["otherDate"], { date: "2026-10-24", hour: "10.00" }))).toMatchObject({ state: "value" });
    expect(stored(answer(["later"]))).toEqual({ kind: "stale" });
  });
});

describe("guided chronology", () => {
  const typed = with_(flood);
  const step = (index: number) => ({ kind: "chronologyStep", step: index }) as const;
  test("a step adds its picks; a dangerous pick on a step with a warning marks that warning", () => {
    const first = apply(step(0), answer(["heavyRain"]), typed);
    expect(first.kind === "applied" && first.content.chronology).toEqual({ steps: [["heavyRain"]], otherText: {} });
    expect(first.kind === "applied" && first.content.danger).toBeNull();
    const second = apply(step(1), answer(["fastRise"]), first.kind === "applied" ? first.content : typed);
    expect(second.kind === "applied" && second.content.danger).toBe("chronology.flood.step2.warning");
    const safe = apply(step(1), answer(["slowRise"]), typed);
    expect(safe.kind === "applied" && safe.content.danger).toBeNull();
    const noWarning = apply(step(0), answer(["embankmentBreach"]), with_({ hazardType: tapped("buildingFire") }));
    expect(noWarning.kind).toBe("stale");
  });

  test("a single step takes one pick, a multiple step several, never an exclusive one with others", () => {
    expect(apply(step(0), answer([]), typed)).toEqual({
      kind: "invalid",
      errors: [{ fieldId: "options", rule: "required", params: { label: "chronology.flood.step1.question" } }],
    });
    expect(apply(step(0), answer(["heavyRain", "riverRising"]), typed)).toEqual({ kind: "stale" });
    expect(apply(step(0), answer(["nope"]), typed)).toEqual({ kind: "stale" });
    expect(apply(step(2), answer(["homes", "unknown"]), typed)).toEqual({
      kind: "invalid",
      errors: [
        {
          fieldId: "options",
          rule: "exclusiveWithOthers",
          params: { label: "chronology.flood.step3.question", option: "chronology.flood.step3.option.unknown.label" },
        },
      ],
    });
    // The steps before a core one that were not asked hold nothing.
    const alone = apply(step(2), answer(["unknown"]), typed);
    expect(alone.kind === "applied" && alone.content.chronology?.steps).toEqual([[], [], ["unknown"]]);
    expect(apply(step(2), answer(["homes", "other"]), typed)).toMatchObject({
      kind: "invalid",
      errors: [{ fieldId: "other", rule: "required" }],
    });
    const mixed = apply(
      step(3),
      answer(["roadsBlocked", "residentsTrapped"]),
      with_(flood, { chronology: { steps: [["a"], ["b"], ["c"]], otherText: {} } }),
    );
    expect(mixed.kind === "applied" && mixed.content.danger).toBe("chronology.flood.step4.warning");
    const several = apply(step(2), answer(["homes", "roads"]), typed);
    expect(several.kind === "applied" && several.content.chronology?.steps).toEqual([[], [], ["homes", "roads"]]);
  });

  test("Lainnya needs words, at most 300, kept masked by step", () => {
    const label = "chronology.flood.step3.option.other.label";
    expect(apply(step(2), answer(["other"]), typed)).toEqual({
      kind: "invalid",
      errors: [{ fieldId: "other", rule: "required", params: { label } }],
    });
    expect(apply(step(2), answer(["other"], { other: "a".repeat(301) }), typed)).toEqual({
      kind: "invalid",
      errors: [{ fieldId: "other", rule: "text.tooLong", params: { label, length: 301, max: 300 } }],
    });
    const kept = apply(
      step(2),
      answer(["other"], { other: "Lapangan milik Uji Satu" }),
      with_(flood, { chronology: { steps: [["a"], ["b"]], otherText: { 0: "x" } } }),
    );
    expect(kept.kind === "applied" && kept.content.chronology).toEqual({
      steps: [["a"], ["b"], ["other"]],
      otherText: { 0: "x", 2: "Lapangan milik [nama pelapor]" },
    });
    expect(apply(step(2), answer(["other"], { other: "a".repeat(300) }), typed).kind).toBe("applied");
  });

  test("the review stores the joined chronology with the masked note; Tidak ada, lanjut ignores the box", () => {
    const answered = with_(flood, { chronology: { steps: [["heavyRain"]], otherText: {} } });
    const review = { kind: "chronologyReview" } as const;
    const saved = apply(review, answer(["add"], { note: "air dari Uji Satu" }), answered);
    expect(saved.kind === "applied" && saved.content.states.chronology).toEqual({
      state: "value",
      value: {
        steps: [["heavyRain"]],
        otherText: {},
        note: "air dari [nama pelapor]",
        text: "phrase heavyRain. air dari [nama pelapor].",
      },
      origin: "tappedOption",
    });
    expect(saved.kind === "applied" && saved.content.chronology).toBeNull();
    const done = apply(review, answer(["done"], { note: "ignored" }), answered);
    expect(done.kind === "applied" && done.content.states.chronology).toMatchObject({
      value: { note: null, text: "phrase heavyRain." },
    });
    const bare = apply(review, answer([], {}), with_(flood));
    expect(bare.kind === "applied" && bare.content.states.chronology).toMatchObject({
      value: { steps: [], note: null },
    });
    expect(apply(review, answer(["x"]), answered)).toEqual({ kind: "stale" });
    expect(apply(review, answer(["add", "done"]), answered)).toEqual({ kind: "stale" });
  });

  test("a note of 301 is refused and 300 passes; the sentences built from the taps are never refused", () => {
    const review = { kind: "chronologyReview" } as const;
    const answered = with_(flood, { chronology: { steps: [["heavyRain"]], otherText: {} } });
    const label = "field.chronology.label";
    expect(apply(review, answer([], { note: "a".repeat(301) }), answered)).toEqual({
      kind: "invalid",
      errors: [{ fieldId: "note", rule: "text.tooLong", params: { label, length: 301, max: 300 } }],
    });
    // A reporter cannot shorten what the app wrote from their taps: a long story still goes on.
    const long = { ...context, phraseOf: () => "b".repeat(599) };
    const told = applyAnswer(review, answer([], { note: "a".repeat(300) }), answered, long, null);
    const value =
      told.kind === "applied" ? (told.content.states.chronology as { value: { text: string } }).value : null;
    expect(value).toMatchObject({ note: "a".repeat(300) });
    expect(value?.text.length).toBe(902);
  });
});

describe("a story the reporter told", () => {
  const check = { kind: "chronologyCheck" } as const;
  const step = (index: number) => ({ kind: "chronologyStep", step: index }) as const;
  const said = (optionIds: string[], quote = "kata pelapor") => ({ optionIds, quote });
  // Steps 1 and 2 told, 3 left open, 4 told: a fast rise and trapped residents are dangerous answers.
  const picks = [said(["heavyRain"]), said(["fastRise"]), null, said(["roadsBlocked", "residentsTrapped"])];
  const story = (checked: "offered" | "accepted" | "review", given = picks) => ({
    picks: [...given, null, null, null, null],
    checked,
  });
  const words = "Hujan deras, air naik cepat, jalan putus";

  test("Benar, lanjut keeps the story as the chronology and asks none of its steps", () => {
    const offered = with_(flood, { storySteps: story("offered"), told: [words] });
    const taken = apply(check, answer(["accept"]), offered);
    if (taken.kind !== "applied") throw new Error("not applied");
    const content = taken.content;
    expect(content?.states.chronology).toMatchObject({
      state: "value",
      value: {
        steps: [["heavyRain"], ["fastRise"], [], ["roadsBlocked", "residentsTrapped"]],
        otherText: {},
        note: `${words}.`,
      },
      origin: "quote",
      quote: `${words}.`,
    });
    expect((content.states.chronology as { value: { text: string } }).value.text).toContain(words);
    expect(content?.chronology).toBeNull();
    expect(content?.storySteps?.checked).toBe("accepted");
    expect(content?.danger).toBe("chronology.flood.step2.warning");
    const calm = with_(flood, {
      storySteps: story("offered", [said(["heavyRain"]), said(["slowRise"])]),
      told: [words],
    });
    const quiet = apply(check, answer(["accept"]), calm);
    expect(quiet.kind === "applied" && quiet.content.danger).toBeNull();
  });

  test("a story that answers no step is kept as the chronology all the same", () => {
    const told = with_(flood, { storySteps: { picks: [], checked: "offered" }, told: ["banjir", "di rumah saya"] });
    const taken = apply(check, answer(["accept"]), told);
    expect(taken.kind === "applied" && taken.content.states.chronology).toMatchObject({
      // Each message is a sentence of its own.
      value: { steps: [], note: "banjir. di rumah saya.", text: "banjir. di rumah saya." },
    });
  });

  test("Periksa satu per satu asks the core steps; one tapped keeps what the words told of the steps before it", () => {
    const offered = with_(flood, { storySteps: story("offered"), told: [words] });
    const review = apply(check, answer(["review"]), offered);
    expect(review).toEqual({
      kind: "applied",
      content: { ...offered, storySteps: story("review"), danger: null },
    });
    const reviewing = review.kind === "applied" ? review.content : offered;
    const second = apply(step(1), answer(["slowRise"]), reviewing);
    expect(second.kind === "applied" && second.content.chronology?.steps).toEqual([["heavyRain"], ["slowRise"]]);
    expect(second.kind === "applied" && second.content.danger).toBeNull();
    const later = with_(flood, {
      ...reviewing,
      chronology: { steps: [["heavyRain"], ["slowRise"], ["homes"]], otherText: {} },
    });
    const sixth = apply(step(5), answer(["receded"]), later);
    expect(sixth.kind === "applied" && sixth.content.chronology?.steps).toEqual([
      ["heavyRain"],
      ["slowRise"],
      ["homes"],
      ["roadsBlocked", "residentsTrapped"],
      [],
      ["receded"],
    ]);
    // Step 4 was never asked: the trapped residents the words told warn as the step after it is tapped.
    expect(sixth.kind === "applied" && sixth.content.danger).toBe("chronology.flood.step4.warning");
  });

  test("the review keeps the story told before a typed note, and the steps it answered", () => {
    const review = { kind: "chronologyReview" } as const;
    const answered = with_(flood, {
      chronology: { steps: [[], ["slowRise"]], otherText: {} },
      storySteps: story("review"),
      told: ["air naik"],
    });
    const done = apply(review, answer(["done"]), answered);
    expect(done.kind === "applied" && done.content.states.chronology).toMatchObject({
      value: { steps: [[], ["slowRise"], [], ["roadsBlocked", "residentsTrapped"]], note: "air naik." },
    });
    // The steps the words told after the last one asked warn here; one already asked does not again.
    expect(done.kind === "applied" && done.content.danger).toBe("chronology.flood.step4.warning");
    const asked = with_(flood, {
      chronology: { steps: [[], ["fastRise"]], otherText: {} },
      storySteps: story("review", [null, null, said(["homes"])]),
      told: ["air naik"],
    });
    const calm = apply(review, answer(["done"]), asked);
    expect(calm.kind === "applied" && calm.content.danger).toBeNull();
    const added = apply(review, answer(["add"], { note: "di jalan Uji Satu" }), answered);
    expect(added.kind === "applied" && added.content.states.chronology).toMatchObject({
      value: { note: "air naik. di jalan [nama pelapor]" },
    });
  });

  test("an answer that is not one of the card's two, or a card no longer offered, is stale", () => {
    const offered = with_(flood, { storySteps: story("offered") });
    expect(apply(check, answer(["accept", "review"]), offered)).toEqual({ kind: "stale" });
    expect(apply(check, answer(["later"]), offered)).toEqual({ kind: "stale" });
    expect(apply(check, answer([]), offered)).toEqual({ kind: "stale" });
    expect(apply(check, answer(["accept"]), with_(flood, { storySteps: story("accepted") }))).toEqual({
      kind: "stale",
    });
    expect(apply(check, answer(["accept"]), with_(flood))).toEqual({ kind: "stale" });
  });
});
