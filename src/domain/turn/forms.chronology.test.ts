import { describe, expect, test } from "vitest";
import { newsOf, option, rings } from "../../testing/danger";
import { draft, floodSummary, next, placed, story, unknown } from "../../testing/turn";
import { chronologySteps } from "../chronology";
import type { ChronologyValue, FieldState, FieldStates } from "../fieldState";
import { CURRENT_STATE } from "../fields/options";
import { HAZARD_TYPE_IDS } from "../hazards";
import { type AnswerContext, applyAnswer, type CardAnswer } from "./answer";
import { type DraftContent, EMPTY_CONTENT, type Question } from "./content";
import { chronologyFromStory, reviewedChronology } from "./forms";

const NOW = Date.parse("2026-11-23T03:00:00.000Z");
const context: AnswerContext = {
  nowMs: NOW,
  zone: "WIB",
  reporter: { name: "Uji Satu", number: "+6280000000001" },
  phraseOf: (key) => `phrase ${key.split(".").slice(-2, -1)[0]}`,
  takenCount: 0,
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
const _states = (result: ReturnType<typeof apply>) => (result.kind === "applied" ? result.content.states : null);
const flood = { hazardType: tapped("flood") };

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

  test("a tap on how it is now sets Keadaan sekarang above what the words told; other taps and Tidak tahu leave it", () => {
    const read: FieldState = { state: "value", value: "growing", origin: "quote", quote: "air naik pelan" };
    const told = with_({ ...flood, currentState: read });
    const holding = apply(step(5), answer(["holding"]), told);
    expect(_states(holding)?.currentState).toEqual(tapped("steady"));
    expect(_states(apply(step(5), answer(["receded"]), told))?.currentState).toEqual(tapped("over"));
    expect(_states(apply(step(4), answer(["overOneDay"]), told))?.currentState).toEqual(read);
    const slope = with_({ hazardType: tapped("landslide"), currentState: read });
    expect(_states(apply(step(4), answer(["unknown"]), slope))?.currentState).toEqual(read);
    expect(_states(apply(step(4), answer(["newCracksNotMoving"]), slope))?.currentState).toEqual(tapped("steady"));
  });

  test("every now answer names an option of Keadaan sekarang", () => {
    const ids = CURRENT_STATE.map((option) => option.id);
    const nows = HAZARD_TYPE_IDS.flatMap((id) => chronologySteps(id).flatMap((one) => one.options))
      .map((option) => option.now)
      .filter((state) => state !== undefined);
    expect(nows.length).toBeGreaterThan(20);
    for (const state of nows) expect(ids).toContain(state);
  });

  test("a single step takes one pick, a multiple step several, never an exclusive one with others", () => {
    expect(apply(step(0), answer([]), typed)).toEqual({
      kind: "invalid",
      errors: [{ fieldId: "options", rule: "missing.choose", params: {} }],
    });
    expect(apply(step(2), answer([]), typed)).toEqual({
      kind: "invalid",
      errors: [{ fieldId: "options", rule: "missing.chooseSome", params: {} }],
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

  test("the review stores the joined chronology with the masked note, whichever button is pressed", () => {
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
    // Enter in the box, "Simpan" and "Tidak ada, lanjut" alike.
    for (const option of [["done"], []])
      expect(apply(review, answer(option, { note: "air dari Uji Satu" }), answered)).toEqual(saved);
    // An empty box adds nothing, sent or not.
    for (const values of [{ note: " " }, {}] as Record<string, string>[]) {
      const done = apply(review, answer(["done"], values), answered);
      expect(done.kind === "applied" && done.content.states.chronology).toMatchObject({
        value: { note: null, text: "phrase heavyRain." },
      });
    }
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
    expect(apply(review, answer(["done"], { note: "a".repeat(301) }), answered)).toMatchObject({ kind: "invalid" });
    expect(apply(review, answer([], { note: "a".repeat(301) }), answered)).toEqual({
      kind: "invalid",
      errors: [
        {
          fieldId: "note",
          rule: "text.tooLong",
          params: { label: "card.chronologyReview.add", length: 301, max: 300 },
        },
      ],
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

  test("steps tapped before the story was settled stay in it, as the reporter's own answer", () => {
    const chronology = { steps: [[], ["fastRise"], ["other"]], otherText: { 2: "pasar" } };
    const tappedAndTold = with_(flood, { chronology, told: ["air naik"] });
    const { states, chronology: open, danger } = chronologyFromStory(tappedAndTold, context.phraseOf);
    expect(states.chronology).toEqual({
      state: "value",
      value: { ...chronology, note: "air naik.", text: expect.stringMatching(/pasar.*air naik\.$/) },
      origin: "tappedOption",
    });
    expect([open, danger]).toEqual([null, "chronology.flood.step2.warning"]);
    const { states: wordless } = chronologyFromStory(with_(flood, { chronology }), context.phraseOf);
    expect(wordless.chronology).toMatchObject({ value: { note: null }, origin: "tappedOption" });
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

  describe("answered again", () => {
    const review = { kind: "chronologyReview" } as const;
    const contentOf = (result: ReturnType<typeof apply>) => {
      if (result.kind !== "applied") throw new Error(result.kind);
      return result.content;
    };
    const noteIn = (content: DraftContent) =>
      content.states.chronology?.state === "value" && (content.states.chronology.value as { note: string | null }).note;

    test("keeps every note typed before, also for another kind of disaster", () => {
      const first = contentOf(apply(review, answer(["add"], { note: "Nenek Uji Satu di atap" }), with_(flood)));
      expect(noteIn(first)).toBe("Nenek [nama pelapor] di atap");
      expect(noteIn(contentOf(apply(review, answer(["done"]), first)))).toBe("Nenek [nama pelapor] di atap.");
      expect(contentOf(apply(review, answer(["done"]), first)).note).toBe(first.note);
      const more = contentOf(apply(review, answer(["add"], { note: "air naik" }), first));
      expect(noteIn(more)).toBe("Nenek [nama pelapor] di atap. air naik");
      // Another kind of disaster asks its own steps, and its review shows the words again.
      const changed = contentOf(apply({ kind: "choice", fieldId: "hazardType" }, answer(["landslide"]), more));
      expect(changed.states.chronology).toBeUndefined();
      expect(reviewedChronology(changed).story).toBe("Nenek [nama pelapor] di atap. air naik.");
      expect(noteIn(contentOf(apply(review, answer(["done"]), changed)))).toBe(
        "Nenek [nama pelapor] di atap. air naik.",
      );
      // Beside words told in the chat, after them.
      const told = contentOf(apply(review, answer(["done"]), { ...more, told: ["banjir"] }));
      expect(noteIn(told)).toBe("banjir. Nenek [nama pelapor] di atap. air naik.");
    });

    test("in news goes on from what the report tells", () => {
      const news = (chronology: FieldState | undefined, told?: readonly string[]) => {
        const base = chronology ? { ...flood, chronology } : flood;
        const followUp = { ticketNumber: "LA-251126-01", base, photosLeft: 4 };
        return with_(base, { followUp, ...(told ? { told } : {}) });
      };
      const value = { steps: [], otherText: {}, note: "Air masuk rumah", text: "Air masuk rumah." };
      const sent: FieldState = { state: "value", value, origin: "tappedOption" };
      const done = (content: DraftContent) => noteIn(contentOf(apply(review, answer(["done"]), content)));
      expect(done(news(sent))).toBe("Air masuk rumah.");
      expect(done(news(sent, ["air surut"]))).toBe("Air masuk rumah. air surut.");
      expect(done(news({ state: "confirmedUnknown", origin: "tappedOption" }))).toBeNull();
      expect(done(news(undefined))).toBeNull();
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

describe("how it is now, told anew", () => {
  const kept = (steps: readonly (readonly string[])[], note: string | null, text: string): FieldState => ({
    state: "value",
    value: { steps, otherText: {}, note, text },
    origin: "tappedOption",
  });
  const chronologyOf = (states: FieldStates) => (states.chronology as { readonly value: ChronologyValue }).value;
  const phrase = (hazard: string, step: number, id: string) => `chronology.${hazard}.step${step}.option.${id}.phrase`;
  const flooded = floodSummary().content.states;

  test("the step that told how it was leaves the chronology, and the words join it", () => {
    const slope = { ...flooded, hazardType: tapped("landslide"), hazardSubtype: tapped("slide") };
    for (const [states, steps, words, quote, own] of [
      [
        { ...slope, currentState: tapped("over") },
        [["newCracks"], [], [], [], ["stopped"]],
        "pak tanahnya gerak lagi sekarang, retakannya udah sampe ke rumah warga",
        "tanahnya gerak lagi sekarang",
        phrase("landslide", 1, "newCracks"),
      ],
      [
        { ...flooded, currentState: tapped("easing") },
        [["heavyRain"], [], [], [], [], ["startingToRecede"]],
        "pak airnya naik lagi makin tinggi",
        "airnya naik lagi makin tinggi",
        phrase("flood", 1, "heavyRain"),
      ],
    ] as const) {
      const told = { ...states, chronology: kept(steps, null, "old") } as FieldStates;
      const summary = draft(told, { state: "summary" });
      for (const from of [summary, newsOf(summary.content)]) {
        const after = next(from, story(words, { fields: { currentState: option("growing", quote) } })).draft.content;
        expect(after.states.currentState).toMatchObject({ value: "growing" });
        expect(chronologyOf(after.states).steps).toEqual([steps[0], ...steps.slice(1).map(() => [])]);
        expect(chronologyOf(after.states).text).toContain(own);
        expect(chronologyOf(after.states).text).toContain(words);
        expect(chronologyOf(after.states).text).not.toMatch(/stopped|startingToRecede/);
      }
      // One that tells the same stays.
      const same = next(
        summary,
        story(words, {
          fields: { currentState: option(String((states.currentState as { value: string }).value), quote) },
        }),
      );
      expect(chronologyOf(same.draft.content.states).steps).toEqual(steps);
    }
  });

  test("said of a slope that moves, it rings on when it is told to be over", () => {
    const moving = {
      ...flooded,
      hazardType: tapped("landslide"),
      chronology: kept([[], [], [], [], ["stillMoving"], ["gone"], [], [], ["gone"]], null, "x"),
    };
    const words = "tanahnya sudah berhenti";
    const after = next(
      draft(moving, { state: "summary" }),
      story(words, { fields: { currentState: option("over", words) } }),
    ).draft.content;
    // A step or an answer that is known no longer stays as it was stored.
    expect(chronologyOf(after.states).steps).toEqual([[], [], [], [], [], ["gone"], [], [], ["gone"]]);
    expect(rings(after)).toBe(true);
  });

  test("and so do the steps still being answered, and those read from the story", () => {
    const states = { ...placed, hazardType: tapped("landslide"), hazardSubtype: tapped("slide"), victims: unknown };
    const words = "tanahnya gerak lagi";
    const line = story(words, { fields: { currentState: option("growing", words) } });
    const pick = (id: string) => ({ optionIds: [id], quote: "x" });
    const picks = [pick("heavyRain"), null, null, null, { optionIds: ["stopped", "unknown"], quote: "x" }];
    const from = draft(
      { ...states, currentState: tapped("over") },
      { state: "guided_chronology" },
      {
        chronology: { steps: [["heavyRain"], [], [], [], ["stopped"]], otherText: { 0: "x" } },
        storySteps: { picks, checked: "review" },
      },
    );
    const after = next(from, line).draft.content;
    expect(after.chronology).toEqual({ steps: [["heavyRain"], [], [], [], []], otherText: { 0: "x" } });
    expect(after.storySteps).toEqual({ picks: [pick("heavyRain"), null, null, null, null], checked: "review" });
    // Nothing said of it leaves them as they are, and a story with no steps yet has none.
    const { chronology, storySteps } = from.content;
    expect(next(from, story("hujan deras")).draft.content).toMatchObject({ chronology, storySteps });
    const bare = next(draft(states, {}, { storySteps: null }), line).draft.content;
    expect(bare).toMatchObject({ chronology: null, storySteps: null, states: { currentState: { value: "growing" } } });
  });
});
