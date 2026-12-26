import { describe, expect, test } from "vitest";
import { draft, floodSummary, next, placed, story, tapped } from "../../testing/turn";
import type { HazardTypeId } from "../hazards";
import { type DraftContent, followUpContent } from "./content";

const answer = (...optionIds: string[]) =>
  ({ kind: "answer", answer: { optionIds, values: {} }, village: null }) as const;
const KIND = { kind: "choice", fieldId: "hazardType" };
const named = (words: string, kinds: readonly (readonly [HazardTypeId, string | null])[], extra = {}) =>
  story(words, { hazardGuesses: kinds.map(([hazardType, subtype]) => ({ hazardType, subtype })), ...extra });

describe("the kind within the disaster that the words named", () => {
  test("is kept beside each guess, the newest told, and settles nothing", () => {
    const first = next(
      draft(placed),
      named("banjir bandang, tanah longsor", [
        ["flood", "flashFlood"],
        ["landslide", null],
      ]),
    ).draft;
    expect(first.content).toMatchObject({ guesses: ["flood", "landslide"], subtypes: { flood: "flashFlood" } });
    expect(first.content.states.hazardSubtype).toBeUndefined();
    const more = next(first, named("tanggulnya jebol", [["flood", "riverOverflow"]])).draft;
    expect(more.content.subtypes).toEqual({ flood: "riverOverflow" });
    const other = next(more, named("tanah gerak", [["landslide", "x"]])).draft;
    expect(other.content.subtypes).toEqual({ flood: "riverOverflow", landslide: "x" });
    expect(next(other, story("tolong cepat")).draft.content.subtypes).toEqual(other.content.subtypes);
    for (const subtype of [null, "unknown"])
      expect(next(draft(placed), named("banjir", [["flood", subtype]])).draft.content).not.toHaveProperty("subtypes");
  });
});

describe("the kind of disaster put right in words", () => {
  const words = "eh bukan banjir tapi longsor pak";
  const kinds = [
    ["flood", null],
    ["landslide", null],
  ] as const;
  const { content } = floodSummary();

  test("opens its question with the other one marked, and never asks the time again", () => {
    const asked = next({ ...floodSummary(), content: { ...content, guesses: ["flood"] } }, named(words, kinds));
    expect(asked.question).toEqual(KIND);
    expect(asked.draft.content).toMatchObject({ guesses: ["landslide"], told: [words] });
    expect(asked.draft.content.states.hazardType).toEqual(tapped("flood"));
    const picked = next(asked.draft, answer("landslide"));
    expect(picked.draft.content.states).toMatchObject({
      hazardType: tapped("landslide"),
      eventTime: { state: "value" },
    });
    expect(picked.question).toEqual({ kind: "choice", fieldId: "hazardSubtype" });
    expect(picked.draft.content.overlay).toMatchObject({ done: ["eventTime", "hazardType"] });
  });

  test("on any card after the kind, in an emergency, and as it was translated", () => {
    const flood = { ...placed, hazardType: tapped("flood") };
    expect(next(draft(flood), named(words, kinds)).question).toEqual(KIND);
    const emergency = draft(flood, { state: "summary" }, { emergency: { victims: "no" } });
    expect(next(emergency, named(words, kinds)).question).toEqual(KIND);
    const javanese = named("dudu banjir ning longsor", kinds, { indonesian: words });
    expect(next(floodSummary(), javanese).question).toEqual(KIND);
    for (const other of ["longsor bukan banjir", "ini bukan banjir, longsor"])
      expect(next(floodSummary(), named(other, kinds)).question, other).toEqual(KIND);
  });

  test.each([
    "bukan cuma banjir tapi longsor",
    "Bukan banjir saja tapi longsor juga",
    "jalan putus bukan karena banjir tapi longsor",
    "bukan banjir biasa tapi banjir bandang dan longsor",
    "bukan 3 rumah tapi 5 kena longsor",
    "banjir dan longsor",
  ])("%s: leaves it", (other) => {
    expect(next(floodSummary(), named(other, kinds)).question).toEqual({ kind: "summary" });
  });

  test("nor where no other kind is named, in news, before the kind is known, or while the cancel is asked about", () => {
    const old: Partial<DraftContent> = { guesses: ["landslide"] };
    const from = { ...floodSummary(), content: { ...content, ...old } };
    expect(next(from, named("saya bukan korban banjir tapi relawan", [["flood", null]])).question.kind).toBe("summary");
    const news = followUpContent({ ticketNumber: "LA-251126-01", base: content.states, photosLeft: 4 });
    expect(next(draft({}, { state: "summary" }, news), named(words, kinds)).question).toEqual({ kind: "summary" });
    const unknownKind = next(draft(placed), named(words, kinds));
    expect(unknownKind.draft.content).toMatchObject({ overlay: null, guesses: ["flood", "landslide"] });
    const cancel = next(floodSummary(), { kind: "cancel" });
    expect(next(cancel.draft, named(words, kinds)).question).toEqual({ kind: "cancelConfirm" });
  });
});
