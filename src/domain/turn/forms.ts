import { type ChronologyOption, type ChronologyStep, chronologySteps, isExclusive } from "../chronology";
import { asSentence, chronologyText, type PhraseOf } from "../chronology/sentence";
import { checkEventTime, localClock, localDate, type Zone } from "../eventTime";
import {
  type ChronologyValue,
  countState,
  type EventTimeValue,
  type FieldState,
  quoted,
  readCountBox,
} from "../fieldState";
import { chosenHazardType } from "../fields/applicable";
import { type FieldId, fieldById } from "../fields/catalogue";
import type { HazardTypeId } from "../hazards";
import type { FieldError } from "../identityForm";
import { LENGTHS } from "../limits";
import { type MaskedText, maskText, type Reporter } from "../masking";
import { tidy } from "../text";
import { DAY_MS, HOUR_MS } from "../time";
import type { DraftContent, StorySteps } from "./content";

export type CardAnswer = {
  readonly optionIds: readonly string[];
  readonly values: Readonly<Record<string, string>>;
};

export type AnswerContext = {
  readonly nowMs: number;
  // When the card on screen was drawn, where it is known.
  readonly drawnMs?: number;
  readonly zone: Zone;
  readonly reporter: Reporter;
  readonly phraseOf: PhraseOf;
  // Photos and videos already taken in this draft, which the photo step's two endings depend on.
  readonly takenCount: number;
  // Whether the answer was typed in the chat, as "ya" or "kembali", and not tapped.
  readonly typed?: boolean;
};

export type Applied =
  | { readonly kind: "applied"; readonly content: DraftContent }
  | { readonly kind: "invalid"; readonly errors: readonly FieldError[] }
  // The answer does not fit the card on screen: the tab is behind.
  | { readonly kind: "stale" };

export const invalid = (...errors: FieldError[]): Applied => ({ kind: "invalid", errors });
export const STALE: Applied = { kind: "stale" };
const labelOf = (fieldId: string) => `field.${fieldId}.label`;

export function withStates(content: DraftContent, states: Partial<Record<FieldId, FieldState>>): DraftContent {
  return { ...content, states: { ...content.states, ...states } };
}

const UNKNOWN_WORDS = /^(?:belum tahu|tidak tahu|tidak diketahui|belum diketahui)$/i;
const NONE_WORDS = /^(?:tidak ada|nihil|nol)$/i;

// An empty answer is "belum didata", and it is never asked again.
const NOT_YET_KNOWN: FieldState = { state: "notYetKnown" };

// A box filled from the reporter's words keeps its value when a form button settles the rest.
const keepsValue = (state: FieldState | undefined) => state?.state === "value" || state?.state === "none";

// A form button settles the boxes left empty. With none left empty it was pressed for what they hold.
export const answersAll = (values: Readonly<Record<string, string>>, ids: readonly string[]): boolean =>
  ids.every((id) => tidy(values[id] ?? "") !== "");

// One number form: a 0 is a none, an empty box is not yet known.
export function answerNumbers(fieldIds: readonly FieldId[], answer: CardAnswer, content: DraftContent): Applied {
  const action = answer.optionIds[0];
  if (answer.optionIds.length > 1 || (action !== undefined && action !== "allNone" && action !== "allUnknown"))
    return STALE;
  const states: Partial<Record<FieldId, FieldState>> = {};
  const errors: FieldError[] = [];
  const all = action !== undefined && answersAll(answer.values, fieldIds);
  for (const fieldId of fieldIds) {
    const { max } = fieldById(fieldId) as { max: number };
    const typed = all ? "" : tidy(answer.values[fieldId] ?? "");
    const box = readCountBox(typed, max);
    if (UNKNOWN_WORDS.test(typed)) states[fieldId] = { state: "confirmedUnknown", origin: "boxEntry" };
    else if (NONE_WORDS.test(typed)) states[fieldId] = { state: "none", origin: "boxEntry" };
    else if (box.kind === "error") errors.push({ fieldId, rule: box.rule, params: { label: labelOf(fieldId), max } });
    else if (box.kind === "count") states[fieldId] = countState(box.count, "boxEntry");
    else if (action !== undefined && !all && keepsValue(content.states[fieldId])) continue;
    else if (action === "allNone") states[fieldId] = { state: "none", origin: "tappedOption" };
    else if (action === "allUnknown") states[fieldId] = { state: "confirmedUnknown", origin: "tappedOption" };
    else states[fieldId] = NOT_YET_KNOWN;
  }
  if (errors.length > 0) return invalid(...errors);
  return { kind: "applied", content: withStates(content, states) };
}

// A typed answer to one text question. Left empty it stays "belum didata".
export function answerText(fieldId: FieldId, answer: CardAnswer, content: DraftContent, reporter: Reporter): Applied {
  const [option, ...rest] = answer.optionIds;
  if (rest.length > 0 || (option !== undefined && option !== "unknown")) return STALE;
  const text = tidy(answer.values[fieldId] ?? "");
  // "Tidak tahu" takes back what the box was drawn with, but never what was just typed into it.
  const drawn = content.states[fieldId];
  if (option === "unknown" && (text === "" || (drawn?.state === "value" && drawn.value === text)))
    return {
      kind: "applied",
      content: withStates(content, { [fieldId]: { state: "confirmedUnknown", origin: "tappedOption" } }),
    };
  const { maxLength: max } = fieldById(fieldId) as { maxLength: number };
  if (text.length > max)
    return invalid({ fieldId, rule: "text.tooLong", params: { label: labelOf(fieldId), length: text.length, max } });
  if (UNKNOWN_WORDS.test(text))
    return {
      kind: "applied",
      content: withStates(content, { [fieldId]: { state: "confirmedUnknown", origin: "boxEntry" } }),
    };
  if (NONE_WORDS.test(text))
    return {
      kind: "applied",
      content: withStates(content, { [fieldId]: { state: "none", origin: "boxEntry" } }),
    };
  if (text === "") return { kind: "applied", content: withStates(content, { [fieldId]: NOT_YET_KNOWN }) };
  const value: MaskedText = maskText(text, reporter);
  return {
    kind: "applied",
    content: withStates(content, { [fieldId]: { state: "value", value, origin: "boxEntry" } }),
  };
}

const HOUR = /^(\d{1,2})[.:](\d{2})$/;
const TIME_OPTIONS = new Set(["today", "yesterday", "otherDate", "hourUnknown", "olderThan30Days"]);

function typedHour(raw: string): string | null | "invalid" {
  const text = raw.trim();
  if (text === "") return null;
  const match = HOUR.exec(text);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return "invalid";
  return `${(match[1] as string).padStart(2, "0")}:${match[2]}`;
}

// "Hari ini" is the day the card was drawn on, pressed just past midnight too. One left open for longer is read anew.
function shownAt({ nowMs, drawnMs = nowMs }: AnswerContext): number {
  return nowMs - drawnMs <= HOUR_MS ? drawnMs : nowMs;
}

// An hour that has come since midnight is of the new day: 00.20, told at 00.31 on a card drawn before midnight.
function dayOfToday(hour: string | null | "invalid", context: AnswerContext): string {
  const { nowMs, zone } = context;
  return localDate((hour ?? "24:00") <= localClock(nowMs, zone) ? nowMs : shownAt(context), zone);
}

// The event time card. The date is required, the hour optional and never guessed. Values of
// inputs hidden for the answer picked are ignored, as a form with no script still sends them.
export function answerEventTime(answer: CardAnswer, content: DraftContent, context: AnswerContext): Applied {
  const picked = new Set(answer.optionIds);
  if ([...picked].some((id) => !TIME_OPTIONS.has(id))) return STALE;
  const dateError = (rule: string) =>
    invalid({ fieldId: "date", rule: `time.${rule}`, params: { label: "card.timeCard.date" } });
  let value: EventTimeValue;
  let origin: "tappedOption" | "boxEntry" = "tappedOption";
  if (picked.has("olderThan30Days")) value = { kind: "olderThan30Days" };
  else {
    const hour = picked.has("hourUnknown") ? null : typedHour(answer.values.hour ?? "");
    let date: string;
    if (picked.has("today")) date = dayOfToday(hour, context);
    else if (picked.has("yesterday")) date = localDate(shownAt(context) - DAY_MS, context.zone);
    else if (picked.has("otherDate")) {
      // An empty or unreadable date is refused below as a date not given.
      date = String(answer.values.date).trim();
      origin = "boxEntry";
    } else return dateError("dateRequired");
    if (hour === "invalid")
      return invalid({ fieldId: "hour", rule: "time.hourFormat", params: { label: "card.timeCard.hour" } });
    if (hour !== null) origin = "boxEntry";
    value =
      hour === null
        ? { kind: "dateOnly", localDate: date, zone: context.zone }
        : { kind: "dateTime", localDate: date, localTime: hour, zone: context.zone };
    const error = checkEventTime(value, context.nowMs);
    if (error) return dateError(error === "dateFormat" ? "dateRequired" : error);
  }
  return { kind: "applied", content: withStates(content, { eventTime: { state: "value", value, origin } }) };
}

// One step of the guided chronology. A typed "Lainnya" is masked and limited like the note.
export function answerChronologyStep(
  step: number,
  answer: CardAnswer,
  content: DraftContent,
  context: AnswerContext,
): Applied {
  const hazardType = chosenHazardType(content.states) as HazardTypeId;
  const definition = chronologySteps(hazardType)[step] as ChronologyStep;
  const base = `chronology.${hazardType}.step${step + 1}`;
  const options = answer.optionIds.map((id) => definition.options.find((option) => option.id === id));
  if (options.some((option) => option === undefined)) return STALE;
  const picked = options as NonNullable<(typeof options)[number]>[];
  const label = `${base}.question`;
  // Its label is a whole question, which no sentence about a box left empty can take in.
  if (picked.length === 0)
    return invalid({
      fieldId: "options",
      rule: definition.multiple ? "missing.chooseSome" : "missing.choose",
      params: {},
    });
  if (!definition.multiple && picked.length > 1) return STALE;
  const exclusive = picked.find((option) => isExclusive(definition, option));
  if (exclusive && picked.length > 1)
    return invalid({
      fieldId: "options",
      rule: "exclusiveWithOthers",
      params: { label, option: `${base}.option.${exclusive.id}.label` },
    });
  const otherText = { ...(content.chronology?.otherText ?? {}) };
  if (picked.some((option) => option.freeText)) {
    const typed = tidy(answer.values.other ?? "");
    const max = LENGTHS.chronologyNote.max;
    if (typed === "")
      return invalid({ fieldId: "other", rule: "required", params: { label: `${base}.option.other.label` } });
    if (typed.length > max)
      return invalid({
        fieldId: "other",
        rule: "text.tooLong",
        params: { label: `${base}.option.other.label`, length: typed.length, max },
      });
    otherText[step] = maskText(typed, context.reporter);
  }
  const prior = content.chronology?.steps ?? [];
  const steps = [...withTold(prior, step, content), picked.map((option) => option.id)];
  // The steps the words answered on the way here warn as the step tapped does.
  const danger = firstWarning(hazardType, steps, prior.length);
  // A tap on how it is now is the reporter's own answer to "Keadaan sekarang", above what was read from words.
  // "How is it now" steps take one pick, so the first is the answer.
  const told = (picked[0] as ChronologyOption).now;
  const states =
    told === undefined
      ? content.states
      : { ...content.states, currentState: { state: "value", value: told, origin: "tappedOption" } as const };
  return { kind: "applied", content: { ...content, states, chronology: { steps, otherText }, danger } };
}

// The warning of the first dangerous answer among the steps from one on; null when none is.
function firstWarning(hazardType: HazardTypeId, steps: readonly (readonly string[])[], from: number) {
  const definitions = chronologySteps(hazardType);
  const warned = steps.findIndex((ids, index) => {
    const definition = definitions[index] as ChronologyStep;
    return (
      index >= from &&
      definition.warning &&
      definition.options.some((option) => option.danger && ids.includes(option.id))
    );
  });
  return warned === -1 ? null : `chronology.${hazardType}.step${warned + 1}.warning`;
}

// The steps not asked up to this one hold what the reporter's words answer of them, or nothing.
function withTold(steps: readonly (readonly string[])[], upTo: number, content: DraftContent) {
  const picks = content.storySteps?.picks;
  const skipped = Array.from({ length: upTo - steps.length }, (_, offset) => {
    return picks?.[steps.length + offset]?.optionIds ?? [];
  });
  return [...steps, ...skipped];
}

// Every step the reporter's words answer, past the last one asked.
const lastTold = (content: DraftContent) =>
  (content.storySteps?.picks ?? []).findLastIndex((pick) => pick !== null) + 1;

// The reporter's own words in a chronology.
export const noteOf = (state: FieldState | undefined): string | null =>
  state?.state === "value" ? (state.value as ChronologyValue).note : null;

// The reporter's own words, oldest first: the story the chronology keeps, answered again or not. News goes on from
// what the report tells.
function storyOf(content: DraftContent): string | null {
  const words = [noteOf(content.followUp?.base.chronology), ...(content.told ?? []), content.note];
  return words.flatMap((one) => (one ? [asSentence(one)] : [])).join(" ") || null;
}

const NO_CHRONOLOGY = {
  state: "value",
  value: { steps: [], otherText: {}, note: null, text: "" },
  origin: "quote",
  quote: "",
} as const;

// The chronology with more of the reporter's words after its note, its text built again; the words alone where
// there is none.
export function chronologyWithWords(
  state: FieldState | undefined,
  words: string,
  hazardType: HazardTypeId,
  phraseOf: PhraseOf,
): FieldState {
  const { value, ...source } = state?.state === "value" ? state : NO_CHRONOLOGY;
  const chronology = value as ChronologyValue;
  const note = [chronology.note, asSentence(words)].filter((part) => part !== null).join(" ");
  const text = chronologyText(hazardType, chronology, note, phraseOf);
  const quote = source.origin === "quote" ? { quote: note } : {};
  return { ...source, ...quote, value: { ...chronology, note, text } } as FieldState;
}

// Words that tell how it is now take the place of a step that told how it was: "Sudah berhenti" is so no longer.
export function withoutOldNow(content: DraftContent, now: unknown): DraftContent {
  const definitions = chronologySteps(chosenHazardType(content.states) as HazardTypeId);
  const isOld = (id: string, step: number) =>
    ![undefined, now].includes(definitions[step]?.options.find((option) => option.id === id)?.now);
  const left = (steps: readonly (readonly string[])[]) =>
    steps.map((ids, step) => ids.filter((id) => !isOld(id, step)));
  const { chronology, storySteps } = content;
  const settled = content.states.chronology;
  const picksLeft = ({ picks }: StorySteps) =>
    picks.map((pick, step) => (pick?.optionIds.some((id) => isOld(id, step)) ? null : pick));
  const value = settled?.state === "value" ? (settled.value as ChronologyValue) : null;
  return {
    ...content,
    ...(chronology && { chronology: { ...chronology, steps: left(chronology.steps) } }),
    ...(storySteps && { storySteps: { ...storySteps, picks: picksLeft(storySteps) } }),
    ...(value &&
      withStates(content, { chronology: { ...settled, value: { ...value, steps: left(value.steps) } } as FieldState })),
  };
}

// The chronology of a reporter who is asked no more of it: the steps they tapped, what their words answer of the others,
// and the words themselves. A warning shows for the first dangerous answer among them.
export function chronologyFromStory(content: DraftContent, phraseOf: PhraseOf): DraftContent {
  const hazardType = chosenHazardType(content.states) as HazardTypeId;
  const { answers, story } = reviewedChronology(content);
  const text = chronologyText(hazardType, answers, story, phraseOf);
  const value = { ...answers, note: story, text };
  // Steps tapped are the reporter's own answer, whatever they told beside.
  const source = content.chronology ? ({ origin: "tappedOption" } as const) : quoted(story as string, null);
  return {
    ...withStates(content, { chronology: { state: "value", value, ...source } }),
    chronology: null,
    danger: firstWarning(hazardType, answers.steps, 0),
  };
}

// "Dari cerita Anda": "Benar, lanjut" keeps the story as the chronology and asks none of its steps;
// "Periksa satu per satu" asks the core steps, with what the words answer marked.
export function answerChronologyCheck(answer: CardAnswer, content: DraftContent, context: AnswerContext): Applied {
  const [option, ...rest] = answer.optionIds;
  const story = content.storySteps;
  if (story?.checked !== "offered" || rest.length > 0 || (option !== "accept" && option !== "review")) return STALE;
  if (option === "review")
    return { kind: "applied", content: { ...content, storySteps: { ...story, checked: "review" } } };
  const accepted = { ...content, storySteps: { ...story, checked: "accepted" as const } };
  return { kind: "applied", content: chronologyFromStory(accepted, context.phraseOf) };
}

// What the review shows and keeps: the steps asked, those the words answer, and the story told.
export function reviewedChronology(content: DraftContent) {
  const asked = content.chronology ?? { steps: [], otherText: {} };
  const steps = withTold(asked.steps, Math.max(asked.steps.length, lastTold(content)), content);
  return { answers: { ...asked, steps }, story: storyOf(content) };
}

// "Kronologi tersusun": the note is optional and has its own limit, as a typed "Lainnya" has on its
// step. The sentences built from the taps have none: a reporter cannot shorten what the app wrote.
export function answerChronologyReview(answer: CardAnswer, content: DraftContent, context: AnswerContext): Applied {
  const [option, ...rest] = answer.optionIds;
  if (rest.length > 0 || (option !== undefined && option !== "done" && option !== "add")) return STALE;
  const hazardType = chosenHazardType(content.states) as HazardTypeId;
  const { answers, story } = reviewedChronology(content);
  // A note typed is kept whichever button is pressed. A story told is kept before it.
  const typed = tidy(answer.values.note ?? "");
  if (typed.length > LENGTHS.chronologyNote.max)
    return invalid({
      fieldId: "note",
      rule: "text.tooLong",
      params: { label: "card.chronologyReview.add", length: typed.length, max: LENGTHS.chronologyNote.max },
    });
  const added = typed === "" ? null : maskText(typed, context.reporter);
  const note = [story, added].filter((part) => part !== null).join(" ") || null;
  const text = chronologyText(hazardType, answers, note, context.phraseOf);
  const value = { steps: answers.steps, otherText: answers.otherText, note, text };
  // The steps the words answered after the last one asked warn here, as they were never asked.
  const asked = content.chronology?.steps.length ?? 0;
  return {
    kind: "applied",
    content: {
      ...withStates(content, { chronology: { state: "value", value, origin: "tappedOption" } }),
      ...(added === null ? {} : { note: content.note ? `${asSentence(content.note)} ${added}` : added }),
      chronology: null,
      danger: firstWarning(hazardType, answers.steps, asked),
    },
  };
}
