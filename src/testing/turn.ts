import type { Extraction } from "../domain/extraction";
import type { FieldState, FieldStates } from "../domain/fieldState";
import { type MaskedText, maskText } from "../domain/masking";
import type { AnswerContext } from "../domain/turn/answer";
import { type DraftContent, EMPTY_CONTENT } from "../domain/turn/content";
import { runTurn, type TurnDraft, type TurnInput } from "../domain/turn/engine";

const NOW = Date.parse("2026-11-23T03:00:00.000Z");
export const context: AnswerContext = {
  nowMs: NOW,
  zone: "WIB",
  reporter: { name: "Uji Satu", number: null },
  phraseOf: (key) => key,
  photoCount: 0,
};
export const tapped = (value: string): FieldState => ({ state: "value", value, origin: "tappedOption" });
export const unknown: FieldState = { state: "confirmedUnknown", origin: "tappedOption" };
export const placed: FieldStates = {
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
export const draft = (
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
export const said = (text: string): MaskedText => maskText(text, { name: null, number: null });
export const nothing: Extraction = {
  fields: {},
  hazardGuesses: [],
  lifeAtRisk: false,
  reply: null,
  topic: "disaster",
  language: null,
  indonesian: null,
  correction: false,
  place: null,
  placeSearch: null,
};
export const story = (text: string, extraction: Partial<Extraction> = {}): TurnInput => ({
  kind: "story",
  message: said(text),
  extraction: { ...nothing, ...extraction },
});
export const run = (from: TurnDraft, input: TurnInput) => runTurn(from, input, context);
export const next = (from: TurnDraft, input: TurnInput) => {
  const outcome = run(from, input);
  if (outcome.kind !== "next") throw new Error(outcome.kind);
  return outcome;
};
export function floodSummary(): TurnDraft {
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
