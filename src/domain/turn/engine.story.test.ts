import { describe, expect, test } from "vitest";
import { context, nothing, said, tapped } from "../../testing/turn";
import { type Extraction, validateExtraction } from "../extraction";
import type { FieldStates } from "../fieldState";
import { type DraftContent, EMPTY_CONTENT } from "./content";
import { applyStory } from "./freeText";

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
