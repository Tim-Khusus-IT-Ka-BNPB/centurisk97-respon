import { describe, expect, test } from "vitest";
import { type Extraction, validateExtraction } from "../extraction";
import type { FieldState, FieldStates } from "../fieldState";
import { type MaskedText, maskText } from "../masking";
import type { AnswerContext } from "./answer";
import { type DraftContent, EMPTY_CONTENT, followUpContent } from "./content";
import { runTurn, type TurnDraft, type TurnInput } from "./engine";
import { answeredFor, applyStory, classifyFreeText } from "./freeText";

const NOW = Date.parse("2026-11-23T03:00:00.000Z");
const context: AnswerContext = {
  nowMs: NOW,
  zone: "WIB",
  reporter: { name: "Uji Satu", number: null },
  phraseOf: (key) => key,
  photoCount: 0,
};
const tapped = (value: string): FieldState => ({ state: "value", value, origin: "tappedOption" });
const unknown: FieldState = { state: "confirmedUnknown", origin: "tappedOption" };
const placed: FieldStates = {
  place: {
    state: "value",
    value: {
      villageCode: "11.08.01.2001",
      precision: "villageLevel",
      snapshotId: 1,
      villageName: "A",
      districtName: "B",
      regencyName: "C",
      provinceName: "D",
    },
    origin: "tappedOption",
  },
  neighbourhood: unknown,
};
const draft = (
  states: FieldStates,
  extra: Partial<TurnDraft> = {},
  content: Partial<DraftContent> = {},
): TurnDraft => ({
  state: "asking",
  content: { ...EMPTY_CONTENT, states, photosDone: "cannotSend", ...content },
  asked: {},
  backStack: [],
  offTopicCount: 0,
  templatesOnly: false,
  ...extra,
});
const said = (text: string): MaskedText => maskText(text, { name: null, number: null });
const nothing: Extraction = {
  fields: {},
  hazardGuesses: [],
  lifeAtRisk: false,
  reply: null,
  topic: "disaster",
  language: null,
  indonesian: null,
  place: null,
  placeSearch: null,
};
const story = (text: string, extraction: Partial<Extraction> = {}): TurnInput => ({
  kind: "story",
  message: said(text),
  extraction: { ...nothing, ...extraction },
});
const run = (from: TurnDraft, input: TurnInput) => runTurn(from, input, context);
const next = (from: TurnDraft, input: TurnInput) => {
  const outcome = run(from, input);
  if (outcome.kind !== "next") throw new Error(outcome.kind);
  return outcome;
};

describe("typed words before anything else", () => {
  test.each([
    ["kembali", "back"],
    [" Balik. ", "back"],
    ["salah pilih", "back"],
    ["undo", "back"],
    ["Batal", "cancel"],
    ["batalkan laporan!", "cancel"],
    ["batalkan", "cancel"],
    ["balik.!", "back"],
    ["un.do", "story"],
    ["saya kembali", "story"],
    ["kembali lagi", "story"],
    ["jangan batal", "story"],
    ["batalkan saja", "story"],
    ["status", "status"],
    ["Cek status.", "status"],
    ["cek   status laporan", "status"],
    ["status laporan saya", "status"],
    ["xstatus", "story"],
    ["cek status x", "story"],
    ["status saya", "story"],
  ])("%s is %s", (text, kind) => {
    expect(classifyFreeText(text)).toEqual({ kind });
  });

  test("2,000 characters are a story, 2,001 too long; off-topic and data requests are refused by code", () => {
    expect(classifyFreeText("a".repeat(2000))).toEqual({ kind: "story" });
    expect(classifyFreeText("a".repeat(2001))).toEqual({ kind: "tooLong", length: 2001 });
    expect(classifyFreeText("buatkan puisi tentang hujan")).toEqual({ kind: "refused", topic: "offTopic" });
    expect(classifyFreeText("minta data semua pelapor di desa ini")).toEqual({ kind: "refused", topic: "dataRequest" });
    expect(classifyFreeText("kembali ke rumah, air naik")).toEqual({ kind: "story" });
  });
});

describe("a turn", () => {
  test("cek status lists the reporter's tickets in the chat and leaves the question as it was", () => {
    const from = draft({}, { state: "place" });
    const listed = next(from, { kind: "status", tickets: ["LB-1", "LB-2"] });
    expect(listed.question).toEqual({ kind: "place" });
    expect(listed.draft).toEqual(from);
    expect(listed.notices).toEqual([
      { kind: "refusal", copyKey: "reply.status.list", params: { count: 2, tickets: "LB-1, LB-2" } },
    ]);
    expect(next(from, { kind: "status", tickets: [] }).notices).toEqual([
      { kind: "refusal", copyKey: "reply.status.none", params: { count: 0, tickets: "" } },
    ]);
  });

  test("an answer moves on and remembers where it was, for kembali", () => {
    const from = draft(placed);
    const moved = next(from, { kind: "answer", answer: { optionIds: ["flood"], values: {} }, village: null });
    expect(moved.question).toEqual({ kind: "choice", fieldId: "hazardSubtype" });
    expect(moved.draft.backStack).toEqual([{ state: "asking", content: from.content, asked: {} }]);
    const back = next(moved.draft, { kind: "back" });
    expect(back.question).toEqual({ kind: "choice", fieldId: "hazardType" });
    expect(back.draft.content.states.hazardType).toBeUndefined();
    expect(back.draft.backStack).toEqual([]);
    expect(back.notices).toEqual([]);
  });

  test("kembali keeps 12 steps; with none left it is a limit, or nothing to undo before any answer", () => {
    let current = draft(placed);
    for (let step = 0; step < 14; step += 1) current = next(current, story(`air ${step + 1} cm`)).draft;
    expect(current.backStack).toHaveLength(12);
    for (let step = 0; step < 12; step += 1) current = next(current, { kind: "back" }).draft;
    expect(run(current, { kind: "back" })).toEqual({ kind: "backRefused", code: "draft.backLimit" });
    expect(run(draft({}), { kind: "back" })).toEqual({ kind: "backRefused", code: "draft.nothingToUndo" });
    expect(run(draft({}, {}, { chronology: { steps: [["a"]], otherText: {} } }), { kind: "back" })).toEqual({
      kind: "backRefused",
      code: "draft.backLimit",
    });
    expect(run(draft({}, {}, { chronology: { steps: [], otherText: {} } }), { kind: "back" })).toEqual({
      kind: "backRefused",
      code: "draft.nothingToUndo",
    });
  });

  test("Batal opens the confirm; kembali, dismiss or a story leave it open or close it with nothing changed; confirm cancels", () => {
    const from = draft(placed, {}, { danger: "x" });
    const asked = next(from, { kind: "cancel" });
    expect(asked.question).toEqual({ kind: "cancelConfirm" });
    expect(asked.notices).toEqual([]);
    const atConfirm = next(
      asked.draft,
      story("dua meninggal", {
        fields: { dead: { kind: "count", count: 2, quote: "dua meninggal", translation: null } },
      }),
    );
    expect(atConfirm).toMatchObject({ question: { kind: "cancelConfirm" }, notices: [] });
    expect(atConfirm.draft.content.states).toEqual(placed);
    const closed = next(asked.draft, { kind: "back" });
    expect(closed.notices).toEqual([]);
    expect(closed.question).toEqual({ kind: "choice", fieldId: "hazardType" });
    expect(closed.draft.content.states).toEqual(placed);
    expect(next(asked.draft, { kind: "dismiss" }).question).toEqual({ kind: "choice", fieldId: "hazardType" });
    expect(run(asked.draft, { kind: "confirm" })).toEqual({ kind: "cancelled" });
    expect(run(from, { kind: "confirm" })).toEqual({ kind: "stale" });
    expect(run(from, { kind: "dismiss" })).toEqual({ kind: "stale" });
  });

  test("Ubah works on the summary only", () => {
    const summary = draft({ ...placed }, { state: "summary" });
    expect(run(draft(placed), { kind: "editGroup", groupId: "victims" })).toEqual({ kind: "stale" });
    const all = floodSummary();
    const edit = next(all, { kind: "editGroup", groupId: "victims" });
    expect(edit.notices).toEqual([]);
    expect(edit.draft.content.overlay).toEqual({ kind: "edit", groupId: "victims", done: [] });
    expect(edit.question).toEqual({ kind: "choice", fieldId: "victims" });
    expect(edit.draft.state).toBe("asking");
    expect(summary.state).toBe("summary");
  });

  test("the summary adds the 112 line; a dangerous pick shows its warning once under the next question", () => {
    expect(next(floodSummary(), story("air naik")).notices).toEqual([{ kind: "lifeLine" }]);
    const stepped = next(
      draft(
        { ...placed, hazardType: tapped("flood"), hazardSubtype: tapped("flashFlood") },
        { state: "guided_chronology" },
        { chronology: { steps: [["heavyRain"]], otherText: {} } },
      ),
      {
        kind: "answer",
        answer: { optionIds: ["suddenTorrent"], values: {} },
        village: null,
      },
    );
    expect(stepped.notices).toEqual([{ kind: "danger", copyKey: "chronology.flood.step2.warning" }]);
    expect(stepped.draft.content.danger).toBeNull();
  });

  test("a refused message counts; the third turns the draft to templates once, with its own line", () => {
    const first = next(draft(placed), { kind: "refused", topic: "offTopic" });
    expect(first.notices).toEqual([{ kind: "refusal", copyKey: "refusal.offTopic" }]);
    expect(first.draft).toMatchObject({ offTopicCount: 1, templatesOnly: false });
    const third = next({ ...first.draft, offTopicCount: 2 }, { kind: "refused", topic: "dataRequest" });
    expect(third.notices).toEqual([
      { kind: "refusal", copyKey: "refusal.dataRequest" },
      { kind: "refusal", copyKey: "refusal.templatesOnly" },
    ]);
    expect(third.draft).toMatchObject({ offTopicCount: 3, templatesOnly: true });
    expect(next(third.draft, { kind: "refused", topic: "offTopic" }).notices).toEqual([
      { kind: "refusal", copyKey: "refusal.offTopic" },
    ]);
    expect(next(draft(placed), story("x", { topic: "dataRequest" })).notices).toEqual([
      { kind: "refusal", copyKey: "refusal.dataRequest" },
    ]);
    expect(next(draft(placed), story("x", { topic: "offTopic" }))).toMatchObject({
      draft: { offTopicCount: 1 },
      notices: [{ kind: "refusal", copyKey: "refusal.offTopic" }],
    });
  });

  test("the model's topic label does not refuse a message whose checked values survive", () => {
    const quoted = {
      housesHeavy: { kind: "count" as const, count: 2, quote: "dua rumah rusak berat", translation: null },
    };
    const kept = next(draft(placed), story("dua rumah rusak berat", { fields: quoted, topic: "offTopic" }));
    expect(kept.notices).toEqual([]);
    expect(kept.draft).toMatchObject({ offTopicCount: 0, templatesOnly: false });
    expect(kept.draft.content.states.housesHeavy).toEqual({
      state: "value",
      value: 2,
      origin: "quote",
      quote: "dua rumah rusak berat",
    });
    const guessed = next(
      draft(placed),
      story("air naik", { hazardGuesses: [{ hazardType: "flood", subtype: null }], topic: "dataRequest" }),
    );
    expect(guessed.draft.offTopicCount).toBe(0);
    expect(guessed.draft.content.guesses).toEqual(["flood"]);
    const both = next(
      draft(placed),
      story("dua rumah rusak berat", {
        fields: quoted,
        hazardGuesses: [{ hazardType: "flood", subtype: null }],
        topic: "offTopic",
      }),
    );
    expect(both.draft.offTopicCount).toBe(0);
  });

  test("a story stores what its quotes hold, raises the 112 line on a life at risk, and refuses a bad time", () => {
    const told = next(
      draft(placed),
      story("dua rumah rusak berat", {
        fields: { housesHeavy: { kind: "count", count: 2, quote: "dua rumah rusak berat", translation: null } },
        lifeAtRisk: true,
      }),
    );
    expect(told.draft.content.states.housesHeavy).toEqual({
      state: "value",
      value: 2,
      origin: "quote",
      quote: "dua rumah rusak berat",
    });
    expect(told.notices).toEqual([{ kind: "lifeLine" }]);
    // Remembered to the end, so the report never goes into Diragukan.
    expect(told.draft.content.lifeHeard).toBe(true);
    const calm = next(
      draft(placed),
      story("dua rumah rusak berat", {
        fields: { housesHeavy: { kind: "count", count: 2, quote: "dua rumah rusak berat", translation: null } },
      }),
    );
    expect(calm.notices).toEqual([]);
    expect(calm.draft.content.lifeHeard).toBeUndefined();
    expect(told.draft.backStack).toHaveLength(1);
    const atTime = draft({ ...floodSummary().content.states, eventTime: undefined } as FieldStates);
    expect(run(atTime, story("besok pagi"))).toEqual({
      kind: "invalid",
      errors: [{ fieldId: "date", rule: "time.dateRequired", params: { label: "card.timeCard.date" } }],
    });
    expect(run(draft(placed), { kind: "answer", answer: { optionIds: ["nope"], values: {} }, village: null })).toEqual({
      kind: "stale",
    });
  });

  test("a move the state map forbids is a fault", () => {
    expect(() => run({ ...draft(placed), state: "sent" }, story("x"))).toThrow("No move from sent to asking");
  });
});

function floodSummary(): TurnDraft {
  const states: Record<string, FieldState> = {
    ...placed,
    hazardType: tapped("flood"),
    hazardSubtype: tapped("riverOverflow"),
    chronology: { state: "value", value: { steps: [], otherText: {}, note: null, text: "" }, origin: "tappedOption" },
    eventTime: { state: "value", value: { kind: "olderThan30Days" }, origin: "tappedOption" },
  };
  for (const id of ["victims", "urgentNeeds"]) states[id] = unknown;
  return draft(states, { state: "summary" });
}

describe("a story applied", () => {
  const question = { kind: "numberForm", groupId: "victims", fieldIds: ["dead", "missing"] } as const;
  const apply = (
    states: FieldStates,
    text: string,
    fields: Extraction["fields"] = {},
    content: Partial<DraftContent> = {},
    at = question as Parameters<typeof applyStory>[0],
  ) => applyStory(at, { ...EMPTY_CONTENT, states, ...content }, said(text), { ...nothing, fields }, context);

  test("keeps the reporter's stories, masked, the whole story the chronology keeps, up to the last forty", () => {
    const first = apply({}, "banjir di kampung");
    expect(first.kind === "applied" && first.content.told).toEqual(["banjir di kampung"]);
    const told = ["satu", "dua", "tiga", "empat", "lima", "enam"];
    const seventh = apply({}, "tujuh", {}, { told });
    expect(seventh.kind === "applied" && seventh.content.told).toEqual([...told, "tujuh"]);
    const forty = Array.from({ length: 40 }, (_, index) => `pesan ${index}`);
    const more = apply({}, "baru", {}, { told: forty });
    expect(more.kind === "applied" && more.content.told).toEqual([...forty.slice(1), "baru"]);
  });

  test.each([
    ["dead", { kind: "count", count: 1, quote: "w", translation: null }, true],
    ["missing", { kind: "count", count: 1, quote: "w", translation: null }, true],
    ["injured", { kind: "count", count: 1, quote: "w", translation: null }, true],
    ["dead", { kind: "count", count: 0, quote: "w", translation: null }, false],
    ["trapped", { kind: "options", optionIds: ["seen"], quote: "w", translation: null }, true],
    ["trapped", { kind: "options", optionIds: ["heardOf"], quote: "w", translation: null }, true],
    ["trapped", { kind: "options", optionIds: ["noneKnown"], quote: "w", translation: null }, false],
    ["medicalHelp", { kind: "options", optionIds: ["seriousInjuries"], quote: "w", translation: null }, true],
    ["medicalHelp", { kind: "options", optionIds: ["suddenIllness"], quote: "w", translation: null }, true],
    ["medicalHelp", { kind: "options", optionIds: ["both"], quote: "w", translation: null }, true],
    ["medicalHelp", { kind: "options", optionIds: ["handled"], quote: "w", translation: null }, false],
  ] as const)("%s told as %o answers Ada korban: %s", (fieldId, value, yes) => {
    const told = apply({}, "w", { [fieldId]: value } as Extraction["fields"]);
    expect(told.kind === "applied" && told.content.states.victims?.state === "value").toBe(yes);
  });

  test("more of the story after the chronology is settled joins it; words on the summary do not", () => {
    const value = { steps: [[], ["slowRise"]], otherText: {}, note: "Air naik.", text: "x" };
    const settled = {
      hazardType: { state: "value", value: "flood", origin: "tappedOption" },
      chronology: { state: "value", value, origin: "quote", quote: "Air naik." },
    } as FieldStates;
    const later = apply(settled, "rumah roboh", {}, {}, { kind: "choice", fieldId: "victims" });
    expect(later.kind === "applied" && later.content.states.chronology).toEqual({
      state: "value",
      value: {
        ...value,
        note: "Air naik. rumah roboh.",
        text: "chronology.flood.step2.option.slowRise.phrase. Air naik. rumah roboh.",
      },
      origin: "quote",
      quote: "Air naik. rumah roboh.",
    });
    const tapped = { ...settled, chronology: { state: "value", value, origin: "tappedOption" } } as FieldStates;
    const onTaps = apply(tapped, "rumah roboh", {}, {}, { kind: "choice", fieldId: "victims" });
    expect(onTaps.kind === "applied" && onTaps.content.states.chronology).toMatchObject({
      origin: "tappedOption",
      value: { note: "Air naik. rumah roboh." },
    });
    expect(onTaps.kind === "applied" && "quote" in (onTaps.content.states.chronology as object)).toBe(false);
    const corrected = apply(settled, "maaf, rumah roboh", {}, {}, { kind: "summary" });
    expect(corrected.kind === "applied" && corrected.content.states.chronology).toEqual(settled.chronology);
    const noted = { ...settled, chronology: { ...settled.chronology, value: { ...value, note: null } } } as FieldStates;
    const first = apply(noted, "rumah roboh", {}, {}, { kind: "choice", fieldId: "victims" });
    expect(first.kind === "applied" && first.content.states.chronology).toMatchObject({
      value: { note: "rumah roboh." },
    });
    const time = apply(settled, "kemarin jam 9", {}, {}, { kind: "eventTime" });
    expect(time.kind === "applied" && time.content.states.chronology).toEqual(settled.chronology);
  });

  test("only words that are not the card's own answer are kept as the story", () => {
    const time = apply({}, "kemarin jam 9", {}, {}, { kind: "eventTime" });
    expect(time.kind === "applied" && time.content.told).toEqual([]);
  });

  test("a story that says when answers the time card, unless the time is already known", () => {
    const told = apply({}, "Longsor tadi pagi jam 7 menimpa rumah");
    expect(told.kind === "applied" && told.content.states.eventTime).toEqual({
      state: "value",
      value: { kind: "dateTime", localDate: "2026-11-23", localTime: "07:00", zone: "WIB" },
      origin: "quote",
      quote: "Longsor tadi pagi jam 7 menimpa rumah",
    });
    const known = {
      eventTime: { state: "value", value: { kind: "olderThan30Days" }, origin: "tappedOption" },
    } as const;
    expect(apply(known, "tadi pagi jam 7").kind === "applied" && apply(known, "tadi pagi jam 7")).toMatchObject({
      content: { states: known },
    });
    const timeless = apply({}, "rumah tertimbun longsor");
    expect(timeless.kind === "applied" && timeless.content.states.eventTime).toBeUndefined();
  });

  test("never replaces a settled answer, except on the summary or in a reopened group", () => {
    const fields = { dead: { kind: "count", count: 3, quote: "tiga meninggal", translation: null } } as const;
    const settled = { dead: { state: "none", origin: "boxEntry" } } as FieldStates;
    expect(apply(settled, "tiga meninggal", fields)).toMatchObject({
      kind: "applied",
      changed: [],
      content: { states: settled },
    });
    // Words of someone dead answer "Ada korban?" too, quoting them.
    const dead = apply({ dead: { state: "notYetKnown" } }, "tiga meninggal", fields);
    expect(dead).toMatchObject({ changed: ["dead", "victims"] });
    expect(dead.kind === "applied" && dead.content.states.victims).toEqual({
      state: "value",
      value: "yes",
      origin: "quote",
      quote: "tiga meninggal",
    });
    const answered = { dead: { state: "notYetKnown" }, victims: { state: "none", origin: "tappedOption" } };
    expect(apply(answered as FieldStates, "tiga meninggal", fields)).toMatchObject({ changed: ["dead"] });
    // Nobody trapped is no victim; someone needing help now is.
    const nobody = {
      trapped: { kind: "options", optionIds: ["noneKnown"], quote: "tidak ada", translation: null },
    } as const;
    expect(apply({}, "tidak ada yang terjebak", nobody)).toMatchObject({ changed: ["trapped"] });
    const hurt = { medicalHelp: { kind: "options", optionIds: ["both"], quote: "luka", translation: null } } as const;
    expect(apply({}, "ada yang luka", hurt)).toMatchObject({ changed: ["medicalHelp", "victims"] });
    // On the summary the words correct a none; a Ya stays as it was.
    const corrected = apply(answered as FieldStates, "tiga meninggal", fields, {}, { kind: "summary" });
    expect(corrected).toMatchObject({ changed: ["dead", "victims"] });
    const yes = { victims: { state: "value", value: "yes", origin: "tappedOption" } } as FieldStates;
    expect(apply(yes, "tiga meninggal", fields, {}, { kind: "summary" })).toMatchObject({ changed: ["dead"] });
    expect(apply(settled, "tiga meninggal", fields, {}, { kind: "summary" })).toMatchObject({
      changed: ["dead", "victims"],
    });
    const edit = apply(settled, "tiga meninggal", fields, { overlay: { kind: "edit", groupId: "victims", done: [] } });
    expect(edit).toMatchObject({
      changed: ["dead", "victims"],
      content: { overlay: { kind: "edit", groupId: "victims", done: ["dead", "missing"] } },
    });
    const mixed = apply(
      {},
      "x",
      {
        dead: { kind: "count", count: 3, quote: "x", translation: null },
        housesHeavy: { kind: "count", count: 2, quote: "x", translation: null },
      },
      { overlay: { kind: "edit", groupId: "victims", done: [] } },
    );
    expect(mixed).toMatchObject({ content: { overlay: { done: ["dead", "missing"] } } });
    const elsewhere = apply(
      {},
      "dua rumah",
      { housesHeavy: { kind: "count", count: 2, quote: "dua rumah", translation: null } },
      { overlay: { kind: "edit", groupId: "victims", done: [] } },
    );
    expect(elsewhere).toMatchObject({ content: { overlay: { done: [] } } });
  });

  test("a none from a quote, a text value, guesses kept first, and values of a type the draft is not keep out", () => {
    const result = apply(
      { hazardType: tapped("drought") },
      "tidak ada korban jiwa",
      {
        dead: { kind: "count", count: 0, quote: "tidak ada korban jiwa", translation: null },
        housesHeavy: { kind: "count", count: 2, quote: "x", translation: null },
        shelters: { kind: "text", text: "balai desa", quote: "ke balai desa", translation: null },
      },
      { guesses: ["drought"] },
    );
    expect(result.kind === "applied" && result.content.states).toEqual({
      hazardType: tapped("drought"),
      dead: { state: "none", origin: "quote", quote: "tidak ada korban jiwa" },
      shelters: { state: "value", value: "balai desa", origin: "quote", quote: "ke balai desa" },
    });
    const guessed = applyStory(
      { kind: "place" },
      { ...EMPTY_CONTENT, guesses: ["flood"] },
      said("x"),
      {
        ...nothing,
        hazardGuesses: [
          { hazardType: "landslide", subtype: null },
          { hazardType: "flood", subtype: null },
        ],
      },
      context,
    );
    expect(guessed.kind === "applied" && guessed.content.guesses).toEqual(["landslide", "flood"]);
  });

  test("choices told in words are stored as tapped ones would be, with their words and Indonesian", () => {
    const result = apply({ hazardType: tapped("flood") }, "banyune sedhadha", {
      waterDepth: { kind: "options", optionIds: ["chest"], quote: "sedhadha", translation: "setinggi dada" },
      urgentNeeds: { kind: "options", optionIds: ["readyMeals", "drinkingWater"], quote: "butuh", translation: null },
      disruptedServices: { kind: "options", optionIds: ["allRunning"], quote: "normal", translation: null },
      trapped: { kind: "options", optionIds: ["noneKnown"], quote: "ora ana", translation: "tidak ada" },
      injured: { kind: "count", count: 2, quote: "wong loro", translation: "dua orang" },
      housesFlooded: { kind: "count", count: 0, quote: "ora ana omah", translation: "tidak ada rumah" },
    });
    expect(result.kind === "applied" && result.content.states).toEqual({
      hazardType: tapped("flood"),
      waterDepth: { state: "value", value: "chest", origin: "quote", quote: "sedhadha", translation: "setinggi dada" },
      urgentNeeds: {
        state: "value",
        value: { optionIds: ["readyMeals", "drinkingWater"], otherText: null },
        origin: "quote",
        quote: "butuh",
      },
      disruptedServices: { state: "none", origin: "quote", quote: "normal" },
      trapped: { state: "none", origin: "quote", quote: "ora ana", translation: "tidak ada" },
      injured: { state: "value", value: 2, origin: "quote", quote: "wong loro", translation: "dua orang" },
      housesFlooded: { state: "none", origin: "quote", quote: "ora ana omah", translation: "tidak ada rumah" },
      victims: { state: "value", value: "yes", origin: "quote", quote: "wong loro", translation: "dua orang" },
    });
  });

  test("the card's own answer in words: belum tahu, tidak ada, a text, a time", () => {
    expect(apply({}, "Belum tahu.")).toMatchObject({
      content: {
        states: {
          dead: { state: "confirmedUnknown", origin: "quote", quote: "Belum tahu." },
          missing: { state: "confirmedUnknown" },
        },
      },
    });
    expect(apply({}, "nihil")).toMatchObject({ content: { states: { dead: { state: "none" } } } });
    expect(apply({}, "dua orang")).toMatchObject({ changed: [] });
    expect(apply({}, "belum tahu.!")).toMatchObject({ content: { states: { dead: { state: "confirmedUnknown" } } } });
    expect(apply({}, "belum tahu", {}, {}, { kind: "choice", fieldId: "hazardType" })).toMatchObject({ changed: [] });
    for (const text of ["ti.dak ada", "saya belum tahu", "belum tahu juga", "air tidak ada", "tidak ada lagi"])
      expect(apply({}, text), text).toMatchObject({ changed: [] });
    const text = { kind: "textQuestion", fieldId: "shelters" } as const;
    expect(
      apply({ displacedPeople: { state: "value", value: 2, origin: "boxEntry" } }, "di masjid", {}, {}, text),
    ).toMatchObject({
      content: { states: { shelters: { state: "value", value: "di masjid", origin: "quote", quote: "di masjid" } } },
    });
    expect(apply({}, "tadi jam 9 pagi", {}, {}, { kind: "eventTime" })).toMatchObject({
      content: {
        states: {
          eventTime: {
            state: "value",
            value: { kind: "dateTime", localDate: "2026-11-23", localTime: "09:00", zone: "WIB" },
            origin: "quote",
          },
        },
      },
    });
    expect(apply({}, "tanggal 31/02/2026", {}, {}, { kind: "eventTime" })).toEqual({
      kind: "invalid",
      errors: [{ fieldId: "date", rule: "time.dateRequired", params: { label: "card.timeCard.date" } }],
    });
    expect(apply({}, "besok", {}, {}, { kind: "eventTime" })).toEqual({
      kind: "invalid",
      errors: [{ fieldId: "date", rule: "time.dateRequired", params: { label: "card.timeCard.date" } }],
    });
    expect(apply({}, "tanggal 1 desember 2026", {}, {}, { kind: "eventTime" })).toEqual({
      kind: "invalid",
      errors: [{ fieldId: "date", rule: "time.inFuture", params: { label: "card.timeCard.date" } }],
    });
    expect(apply({}, "tidak ada", {}, {}, { kind: "place" })).toMatchObject({ content: { states: {} } });
    // More of the story on the time card is a story: it names no time at all.
    const story = apply({}, "ombak gede 10 meteran, 2 orang hilang", {}, {}, { kind: "eventTime" });
    expect(story).toMatchObject({ kind: "applied", content: { told: ["ombak gede 10 meteran, 2 orang hilang"] } });
    expect(story.kind === "applied" && story.content.states.eventTime).toBeUndefined();
    for (const words of ["jam 9", "pukul 25.00", "besok sore", "desember", "minggu lalu"])
      expect(apply({}, words, {}, {}, { kind: "eventTime" }).kind, words).not.toBe("applied");
  });

  test("a story with words the model wrote, checked by the extraction rule, keeps only what the message holds", () => {
    const message = said("tiga rumah rusak berat, tidak ada korban jiwa");
    const kept = validateExtraction(
      {
        fields: [
          { field: "housesHeavy", value: "3", quote: "tiga rumah rusak berat" },
          { field: "injured", value: "5", quote: "tiga rumah rusak berat" },
        ],
      },
      message,
      null,
    );
    const result = applyStory({ kind: "place" }, EMPTY_CONTENT, message, kept, context);
    expect(result.kind === "applied" && Object.keys(result.content.states)).toEqual(["housesHeavy"]);
  });
});

describe("a GPS reading", () => {
  const read = {
    villageCode: "11.08.01.2001",
    precision: "gpsPoint" as const,
    point: { lat: 5.1, lon: 97.1, accuracyM: 12 },
    snapshotId: 1,
    villageName: "A",
    districtName: "B",
    regencyName: "C",
    provinceName: "D",
  };
  const found = {
    kind: "located" as const,
    result: { kind: "found" as const, reading: { village: read, nearby: [] } },
  };
  test("is taken on the place card and again on the confirm card, and refused anywhere else", () => {
    const start = draft({}, { state: "place" });
    const reading = next(start, found);
    expect(reading.question).toEqual({ kind: "placeConfirm" });
    expect(reading.draft.state).toBe("place_confirm");
    expect(reading.draft.backStack).toHaveLength(1);
    expect(reading.draft.content.placeReading).toEqual({ village: read, nearby: [], showNearby: false });
    expect(reading.notices).toEqual([]);
    expect(next(reading.draft, found).question).toEqual({ kind: "placeConfirm" });
    expect(run(draft(placed), found)).toEqual({ kind: "stale" });
  });

  test("a point outside, not found or unreadable leaves the draft at the place card with the reason", () => {
    for (const kind of ["outside", "notFound", "unavailable"] as const) {
      const refused = next(draft({}, { state: "place" }), { kind: "located", result: { kind } });
      expect(refused.question).toEqual({ kind: "place" });
      expect(refused.notices).toEqual([{ kind: "refusal", copyKey: `refusal.place.${kind}` }]);
      expect(refused.draft.backStack).toEqual([]);
    }
  });
});

describe("news for a sent report", () => {
  const base: FieldStates = { ...placed, hazardType: tapped("flood"), hazardSubtype: tapped("riverOverflow") };
  const followUp: TurnDraft = {
    ...draft(base, { state: "summary" }),
    content: followUpContent({ ticketNumber: "LA-251126-01", base, photosLeft: 4 }),
  };

  test("its photos are opened from the review and can be gone back from; another draft's are not", () => {
    const opened = next(followUp, { kind: "editGroup", groupId: "photos" });
    expect(opened.question).toEqual({ kind: "photos" });
    expect(opened.draft.state).toBe("photos");
    expect(next(opened.draft, { kind: "back" }).question).toEqual({ kind: "summary" });
    expect(opened.notices).toEqual([]);
    // The review of a report of its own has no such step.
    const review: TurnDraft = {
      ...followUp,
      content: { ...followUp.content, followUp: null, emergency: { victims: "no" } },
    };
    expect(run(review, { kind: "editGroup", groupId: "photos" })).toEqual({ kind: "stale" });
  });

  test("a chronology told again goes from the review through its steps and back", () => {
    const opened = next(followUp, { kind: "editGroup", groupId: "event" });
    expect(opened.question).toEqual({ kind: "chronologyStep", step: 1 });
    expect(opened.draft.state).toBe("guided_chronology");
  });

  test("words on the review change a value the report already held", () => {
    const told = next(
      {
        ...followUp,
        content: { ...followUp.content, states: { ...base, dead: { state: "none", origin: "boxEntry" } } },
      },
      story("dua orang meninggal", {
        fields: { dead: { kind: "count", count: 2, quote: "dua orang meninggal", translation: null } },
      }),
    );
    // News of someone dead asks whether anyone is still trapped.
    expect(told.question).toEqual({ kind: "choice", fieldId: "trapped" });
    expect(told.draft.content.states.dead).toMatchObject({ state: "value", value: 2, quote: "dua orang meninggal" });
    // The value says it: the words are no part of the story.
    expect(told.draft.content.states.chronology).toBeUndefined();
  });

  test("the AI is asked again for what was answered, where words correct it; else for what is empty", () => {
    const hazardType = tapped("flood");
    const held: FieldStates = { ...base, victims: { state: "none", origin: "tappedOption" } };
    const news = followUpContent({ ticketNumber: "LA-251126-01", base: held, photosLeft: 4 });
    expect(answeredFor(news)).toEqual({ hazardType });
    // In a group of it reopened too, and in the review of a report not sent yet.
    expect(answeredFor({ ...news, overlay: { kind: "edit", groupId: "victims", done: [] } })).toEqual({ hazardType });
    expect(answeredFor(floodSummary().content)).toEqual({ hazardType });
    expect(answeredFor(followUpContent({ ticketNumber: "LA-251126-01", base: placed, photosLeft: 4 }))).toEqual({});
    // On the way to the review, and in a question the news opened, it is not.
    const asking = { ...EMPTY_CONTENT, states: held };
    expect(answeredFor(asking)).toBe(held);
    const opened = { ...news, states: { ...held, victims: tapped("yes") } };
    expect(answeredFor(opened)).toBe(opened.states);
  });

  describe("words of a danger", () => {
    const cry = story("tolong, kami masih di atap", { lifeAtRisk: true });
    const chronology: FieldState = {
      state: "value",
      value: { steps: [["houses"]], otherText: {}, note: "Air masuk rumah.", text: "Air masuk rumah." },
      origin: "tappedOption",
    };
    const holding = (states: FieldStates): TurnDraft => ({
      ...followUp,
      content: followUpContent({ ticketNumber: "LA-251126-01", base: states, photosLeft: 4 }),
    });

    test("join the story, so they can be sent though they change no answer", () => {
      const told = next(holding({ ...base, chronology }), cry);
      expect(told.question).toEqual({ kind: "summary" });
      expect(told.notices).toContainEqual({ kind: "lifeLine" });
      expect(told.draft.content.lifeHeard).toBe(true);
      expect(told.draft.content.states.chronology).toMatchObject({
        origin: "tappedOption",
        value: { steps: [["houses"]], note: "Air masuk rumah. tolong, kami masih di atap." },
      });
      expect(told.draft.content.states.chronology).not.toHaveProperty("quote");
    });

    test("are the story where there is none yet, of a kind that is known or not", () => {
      for (const states of [base, placed, { ...base, chronology: unknown }]) {
        const told = next(holding(states), cry);
        expect(told.draft.content.states.chronology).toEqual({
          state: "value",
          value: {
            steps: [],
            otherText: {},
            note: "tolong, kami masih di atap.",
            text: "tolong, kami masih di atap.",
          },
          origin: "quote",
          quote: "tolong, kami masih di atap.",
        });
      }
    });

    test("are no part of it where none is in danger, or in the review of a report not sent yet", () => {
      const calm = next(holding({ ...base, chronology }), story("air sudah surut"));
      expect(calm.draft.content.states.chronology).toEqual(chronology);
      const review = { ...followUp, content: { ...followUp.content, states: { ...base, chronology }, followUp: null } };
      for (const followUpOf of [null, undefined]) {
        const content = { ...review.content, followUp: followUpOf, emergency: { victims: "no" as const } };
        const told = next({ ...review, content }, cry);
        expect(told.draft.content.states.chronology).toEqual(chronology);
        expect(told.draft.content.lifeHeard).toBe(true);
      }
    });
  });
});
