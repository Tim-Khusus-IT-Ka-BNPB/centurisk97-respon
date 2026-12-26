import { isVictimAnswer } from "../emergency";
import { parseEventTimeText, provinceZone, type Zone } from "../eventTime";
import type { FieldState, PlaceValue } from "../fieldState";
import { fieldsForHazard } from "../fields/applicable";
import type { FieldId } from "../fields/catalogue";
import type { HazardTypeId } from "../hazards";
import { maskText } from "../masking";
import { tidy } from "../text";
import {
  type DraftContent,
  type PlaceReading,
  type QuakePick,
  type Question,
  questionFields,
  type SameEvent,
} from "./content";
import {
  type AnswerContext,
  type Applied,
  answerChronologyCheck,
  answerChronologyReview,
  answerChronologyStep,
  answerEventTime,
  answerNumbers,
  answerText,
  type CardAnswer,
  invalid,
  STALE,
  withStates,
} from "./forms";
import { choiceOptions, isExclusiveOption } from "./options";

export type { AnswerContext, Applied, CardAnswer } from "./forms";

const applied = (content: DraftContent): Applied => ({ kind: "applied", content });
type FieldStatesPatch = { -readonly [Id in FieldId]?: FieldState };
const NEIGHBOURHOOD_BOX = /^\d{1,3}$/;

// The report's place, and the time its reporter told in words before it was known: read again in the zone of the place,
// as of when they were typed. Where those words no longer tell it, the time card asks. A time set on the card stays, and
// words that told none in the west may tell it here.
function atPlace(content: DraftContent, value: PlaceValue): DraftContent {
  const placed = withStates(content, { place: { state: "value", value, origin: "tappedOption" } });
  const { eventTime, ...states } = placed.states;
  const zone = provinceZone(value.villageCode.slice(0, 2));
  const { timeRead } = content;
  const read = timeRead ? parseEventTimeText(timeRead.words, timeRead.atMs, zone) : null;
  const told = read !== null && "value" in read ? read.value : null;
  if (eventTime === undefined && timeRead?.quote && told !== null)
    return withStates(placed, {
      eventTime: { state: "value", value: told, origin: "quote", quote: timeRead.quote },
    });
  if (eventTime?.state !== "value" || eventTime.origin !== "quote") return placed;
  if ((eventTime.value as { readonly zone: Zone }).zone === zone) return placed;
  if (told === null) return { ...placed, states };
  const { quote = eventTime.quote } = timeRead as { readonly quote?: string };
  return withStates(placed, { eventTime: { ...eventTime, value: told, quote } });
}

function answerPlace(answer: CardAnswer, content: DraftContent, village: PlaceValue | null): Applied {
  if (answer.optionIds.length > 0) return STALE;
  if (village === null)
    return invalid({ fieldId: "villageCode", rule: "required", params: { label: "field.place.label" } });
  return applied(atPlace(content, village));
}

// "Benar" takes the village read from GPS, "Bukan" opens the nearby list, and a village of that
// list replaces the read one while keeping the reading. Each is the reporter's tap on a read place.
function answerPlaceConfirm(answer: CardAnswer, content: DraftContent, village: PlaceValue | null): Applied {
  // The confirm card is asked only while a reading waits.
  const reading = content.placeReading as PlaceReading;
  const [option, ...rest] = answer.optionIds;
  if (rest.length > 0) return STALE;
  const placed = (value: PlaceValue) => applied({ ...atPlace(content, value), placeReading: null });
  if (village !== null && option === undefined) return reading.showNearby ? placed(village) : STALE;
  // "Benar" and "Bukan" are on screen only until the nearby list opens.
  if (reading.showNearby) return STALE;
  if (option === "confirm") return placed(reading.village);
  if (option === "other") return applied({ ...content, placeReading: { ...reading, showNearby: true } });
  return STALE;
}

// "Lanjut" needs a photo or a video taken; "Tidak bisa mengirim foto" needs none.
function answerPhotos(answer: CardAnswer, content: DraftContent, takenCount: number): Applied {
  const [option, ...rest] = answer.optionIds;
  if (rest.length > 0) return STALE;
  if (option === "continue" && takenCount > 0) return applied({ ...content, photosDone: "continued" });
  if (option === "cannotSend" && takenCount === 0) return applied({ ...content, photosDone: "cannotSend" });
  return STALE;
}

// "Ada orang terluka, hilang, atau terjebak?": one of three taps.
function answerVictims(answer: CardAnswer, content: DraftContent): Applied {
  const [victims, ...rest] = answer.optionIds;
  if (rest.length > 0 || !isVictimAnswer(victims)) return STALE;
  return applied({ ...content, emergency: { victims } });
}

// The same event as a report nearby: its kind, subtype and time are taken from it, but for a time the reporter told, the
// rest asked as usual, and so is a kind that report does not know yet. "none" goes on as a report of its own.
function answerSameEvent(answer: CardAnswer, content: DraftContent): Applied {
  const [picked, ...rest] = answer.optionIds;
  const sameEvent = content.sameEvent as SameEvent;
  const offer = sameEvent.offers.find((one) => one.hazardType === picked);
  if (rest.length > 0 || (offer === undefined && picked !== "none")) return STALE;
  if (offer === undefined) return applied({ ...content, sameEvent: { ...sameEvent, answered: true } });
  const taken: FieldStatesPatch =
    offer.hazardType === "other"
      ? {}
      : { hazardType: { state: "value", value: offer.hazardType, origin: "tappedOption" } };
  if (offer.hazardSubtype !== null)
    taken.hazardSubtype = { state: "value", value: offer.hazardSubtype, origin: "system" };
  if (offer.eventTime !== null && content.states.eventTime?.state !== "value")
    taken.eventTime = { state: "value", value: offer.eventTime, origin: "system" };
  return applied({
    ...withStates(content, taken),
    sameEvent: { ...sameEvent, answered: true, joined: offer.ticketNumber },
  });
}

// Which quake was felt, by its place in the list, or that it was another or they are not sure.
function answerQuake(answer: CardAnswer, content: DraftContent): Applied {
  const [picked, ...rest] = answer.optionIds;
  const quakes = content.quakes as QuakePick;
  const index = quakes.offers.findIndex((_, at) => String(at) === picked);
  if (rest.length > 0 || (index === -1 && picked !== "other" && picked !== "unsure")) return STALE;
  return applied({ ...content, quakes: { ...quakes, answer: index === -1 ? (picked as "other" | "unsure") : index } });
}

function answerNeighbourhood(answer: CardAnswer, content: DraftContent): Applied {
  const [option, ...rest] = answer.optionIds;
  if (rest.length > 0 || (option !== undefined && option !== "unknown")) return STALE;
  const rt = tidy(answer.values.rt ?? "");
  const rw = tidy(answer.values.rw ?? "");
  // "Tidak tahu" is for what is left empty: an RT typed without its RW is kept.
  if (rt === "" && rw === "")
    return applied(
      withStates(content, {
        neighbourhood: { state: "confirmedUnknown", origin: option ? "tappedOption" : "boxEntry" },
      }),
    );
  const errors = (
    [
      ["rt", rt],
      ["rw", rw],
    ] as const
  )
    .filter(([, value]) => value !== "" && !NEIGHBOURHOOD_BOX.test(value))
    .map(([fieldId]) => ({ fieldId, rule: "digits", params: { label: `field.neighbourhood.${fieldId}` } }));
  if (errors.length > 0) return invalid(...errors);
  const value = { rt: rt === "" ? null : rt, rw: rw === "" ? null : rw };
  return applied(withStates(content, { neighbourhood: { state: "value", value, origin: "boxEntry" } }));
}

// A changed hazard type makes its subtype, its guided chronology and what was read for it meaningless.
function chooseHazard(content: DraftContent, value: string): DraftContent {
  const previous = content.states.hazardType;
  const changed = previous?.state === "value" && previous.value !== value;
  const states = { ...content.states, hazardType: { state: "value", value, origin: "tappedOption" } as FieldState };
  if (changed) {
    delete states.hazardSubtype;
    delete states.chronology;
  }
  // Values told before the type was known stay only where the type asks for them.
  const kept = new Set(fieldsForHazard(value as HazardTypeId).map((field) => field.id));
  for (const fieldId of Object.keys(states) as FieldId[]) if (!kept.has(fieldId)) delete states[fieldId];
  if (!changed) return { ...content, states };
  const { storySteps: _read, ...rest } = content;
  return { ...rest, states, chronology: null };
}

function answerChoice(
  fieldId: FieldId,
  answer: CardAnswer,
  content: DraftContent,
  multiple: boolean,
  context: AnswerContext,
): Applied {
  const offered = choiceOptions(fieldId, content.states);
  const picked = answer.optionIds.map((id) => offered.find((option) => option.id === id));
  if (picked.some((option) => option === undefined)) return STALE;
  const options = picked as NonNullable<(typeof picked)[number]>[];
  const label = `field.${fieldId}.label`;
  if (options.length === 0) return invalid({ fieldId, rule: "required", params: { label } });
  if (!multiple && options.length > 1) return STALE;
  const exclusive = options.find(isExclusiveOption);
  if (exclusive && options.length > 1)
    return invalid({
      fieldId,
      rule: "exclusiveWithOthers",
      params: { label, option: `option.${fieldId}.${exclusive.id}.label` },
    });
  if (fieldId === "hazardType") return applied(chooseHazard(content, (options[0] as { id: string }).id));
  let state: FieldState;
  if (exclusive?.meaning === "none") state = { state: "none", origin: "tappedOption" };
  else if (exclusive?.meaning === "unknown") state = { state: "confirmedUnknown", origin: "tappedOption" };
  else if (!multiple) state = { state: "value", value: (options[0] as { id: string }).id, origin: "tappedOption" };
  else {
    const other = options.find((option) => option.freeTextMaxLength !== undefined);
    let otherText: string | null = null;
    if (other) {
      const typed = tidy(answer.values.other ?? "");
      const max = other.freeTextMaxLength as number;
      const otherLabel = `option.${fieldId}.${other.id}.label`;
      if (typed === "") return invalid({ fieldId: "other", rule: "required", params: { label: otherLabel } });
      if (typed.length > max)
        return invalid({
          fieldId: "other",
          rule: "text.tooLong",
          params: { label: otherLabel, length: typed.length, max },
        });
      otherText = maskText(typed, context.reporter);
    }
    state = {
      state: "value",
      value: { optionIds: options.map((option) => option.id), otherText },
      origin: "tappedOption",
    };
  }
  return applied(withStates(content, { [fieldId]: state }));
}

function dispatch(
  question: Question,
  answer: CardAnswer,
  content: DraftContent,
  context: AnswerContext,
  village: PlaceValue | null,
): Applied {
  switch (question.kind) {
    case "place":
      return answerPlace(answer, content, village);
    case "placeConfirm":
      return answerPlaceConfirm(answer, content, village);
    case "photos":
      return answerPhotos(answer, content, context.takenCount);
    case "emergencyVictims":
      return answerVictims(answer, content);
    case "sameEvent":
      return answerSameEvent(answer, content);
    case "quakePick":
      return answerQuake(answer, content);
    case "neighbourhood":
      return answerNeighbourhood(answer, content);
    case "choice":
      return answerChoice(question.fieldId, answer, content, false, context);
    case "multiChoice":
      return answerChoice(question.fieldId, answer, content, true, context);
    case "chronologyStep":
      return answerChronologyStep(question.step, answer, content, context);
    case "chronologyCheck":
      return answerChronologyCheck(answer, content, context);
    case "chronologyReview":
      return answerChronologyReview(answer, content, context);
    case "eventTime":
      return answerEventTime(answer, content, context);
    case "numberForm":
      return answerNumbers(question.fieldIds, answer, content);
    case "textQuestion":
      return answerText(question.fieldId, answer, content, context.reporter);
    default:
      return STALE;
  }
}

// Applies an answer to the card on screen. In a group reopened from the summary, the fields
// answered are marked done so the next card of the group follows.
export function applyAnswer(
  question: Question,
  answer: CardAnswer,
  content: DraftContent,
  context: AnswerContext,
  village: PlaceValue | null = null,
): Applied {
  const result = dispatch(question, answer, { ...content, danger: null }, context, village);
  if (result.kind !== "applied") return result;
  const overlay = result.content.overlay;
  const finished = question.kind !== "chronologyStep" && question.kind !== "chronologyCheck";
  const next =
    overlay?.kind === "edit" && finished
      ? { ...result.content, overlay: { ...overlay, done: [...overlay.done, ...questionFields(question)] } }
      : result.content;
  return { kind: "applied", content: next };
}
