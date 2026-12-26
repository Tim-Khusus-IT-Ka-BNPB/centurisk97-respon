import type { Card } from "../contract/card";
import { copy } from "../copy";
import { localClockText } from "../copy/time";
import { type ChronologyStep, chronologySteps, coreSteps, isExclusive } from "../domain/chronology";
import { VICTIM_ANSWERS } from "../domain/emergency";
import { localClock, localDate, tellsOfMonths, type Zone } from "../domain/eventTime";
import type { FieldState, FieldStates, PlaceValue } from "../domain/fieldState";
import { applicableFields, chosenHazardType } from "../domain/fields/applicable";
import { type FieldId, fieldById } from "../domain/fields/catalogue";
import { isLocked, newsOf, withNews } from "../domain/followUp";
import type { HazardTypeId } from "../domain/hazards";
import { LENGTHS } from "../domain/limits";
import type { KeptPhoto } from "../domain/photoChecks";
import { DAY_MS, MINUTE_MS } from "../domain/time";
import {
  type AskedCounts,
  type DraftContent,
  type FollowUpOf,
  type NearbyEvent,
  type PlaceReading,
  photoMax,
  type QuakePick,
  type Question,
  type SameEvent,
  type StorySteps,
} from "../domain/turn/content";
import { reviewedChronology } from "../domain/turn/forms";
import { choiceOptions, isExclusiveOption } from "../domain/turn/options";
import { victimConflicts } from "../domain/victimConflicts";
import {
  allGroups,
  changeRows,
  chronologyRow,
  conflictRows,
  summaryGroups,
  summaryRow,
  withToldStory,
} from "./summary";

type CardField = Extract<Card, { kind: "numberForm" }>["fields"][number];
type CardOption = Extract<Card, { kind: "choice" }>["options"][number];

// A per-hazard variant of a key ("field.farmland.label.flood") when the catalogue has one.
function variantKey(key: string, hazardType: HazardTypeId | null): string {
  const variant = `${key}.${hazardType}`;
  return hazardType !== null && copy.has(variant) ? variant : key;
}

const keyIfAny = (key: string) => (copy.has(key) ? key : null);

function box(
  id: string,
  labelKey: string,
  inputKind: CardField["inputKind"],
  state?: FieldState,
  extra: Partial<CardField> = {},
): CardField {
  let value: string | number | null = null;
  if (state?.state === "none") value = 0;
  else if (state?.state === "value" && (typeof state.value === "number" || typeof state.value === "string"))
    value = state.value;
  return {
    id,
    inputKind,
    labelKey,
    definitionKey: null,
    min: null,
    max: null,
    maxLength: null,
    value,
    state: state?.state ?? "notAsked",
    origin: state && "origin" in state ? state.origin : null,
    ...extra,
  };
}

function option(id: string, labelKey: string, noteKey: string | null, extra: Partial<CardOption> = {}): CardOption {
  return { id, labelKey, noteKey, exclusive: false, danger: false, guess: false, freeTextMaxLength: null, ...extra };
}

type CardBase = { readonly cardId: string; readonly params: Readonly<Record<string, string | number>> };

function choiceCard(base: CardBase, fieldId: FieldId, content: DraftContent, multiple: boolean): Card {
  const hazardType = chosenHazardType(content.states);
  if (fieldId === "hazardType") {
    const ids = choiceOptions("hazardType", content.states).map((choice) => choice.id);
    const guessed = content.guesses.filter((id) => ids.includes(id));
    const ordered = [...guessed, ...ids.filter((id) => !content.guesses.includes(id as HazardTypeId))];
    return {
      ...base,
      kind: "choice",
      titleKey: content.emergency ? "card.emergency.type.title" : "card.choice.hazardType.title",
      promptKey: content.emergency ? null : "card.choice.hazardType.prompt",
      fieldId,
      confirm: guessed.length === 1 && !content.emergency && content.overlay?.kind !== "edit",
      options: ordered.map((id) =>
        option(id, `hazard.${id}.label`, keyIfAny(`hazard.${id}.note`), {
          guess: content.guesses.includes(id as HazardTypeId),
        }),
      ),
    };
  }
  if (fieldId === "hazardSubtype") {
    const prefix = `hazardSubtype.${hazardType}`;
    return {
      ...base,
      kind: "choice",
      titleKey: "card.choice.hazardSubtype.title",
      promptKey: "card.choice.hazardSubtype.prompt",
      params: { hazardType: `hazard.${hazardType}.label` },
      fieldId,
      options: choiceOptions(fieldId, content.states).map((choice) =>
        option(choice.id, `${prefix}.${choice.id}.label`, keyIfAny(`${prefix}.${choice.id}.note`), {
          guess: content.subtypes?.[hazardType as HazardTypeId] === choice.id,
        }),
      ),
    };
  }
  const options = choiceOptions(fieldId, content.states).map((choice) => {
    const key = `option.${fieldId}.${choice.id}`;
    // Only the "Tidak tahu" choice borrows the shared label; every other choice has its own key.
    const labelKey = choice.id === "unknown" ? "common.unknown" : `${key}.label`;
    // A note may differ by hazard type: "option.currentState.growing.note.flood".
    return option(choice.id, labelKey, keyIfAny(variantKey(`${key}.note`, hazardType)), {
      exclusive: multiple && isExclusiveOption(choice),
      freeTextMaxLength: choice.freeTextMaxLength ?? null,
    });
  });
  return {
    ...base,
    kind: multiple ? "multiChoice" : "choice",
    titleKey: variantKey(`field.${fieldId}.label`, hazardType),
    promptKey: keyIfAny(variantKey(`field.${fieldId}.question`, hazardType)),
    fieldId,
    options,
  };
}

// What the reporter's words told besides the steps, in table order, as the summary shows it.
const toldRows = (states: FieldStates) =>
  applicableFields(states).flatMap((field) => {
    const state = states[field.id as FieldId];
    const row = state && "origin" in state && state.origin === "quote" ? summaryRow(states, field) : null;
    return row ? [row] : [];
  });

// "Dari cerita Anda": the story, the steps it answers with their questions, and what else it told.
// Checking one by one is offered only when the story answers a step.
function chronologyCheckCard(base: CardBase, content: DraftContent): Card {
  const hazardType = chosenHazardType(content.states) as HazardTypeId;
  const picks = (content.storySteps as StorySteps).picks;
  const rows = picks.flatMap((pick, index) => {
    if (pick === null) return [];
    const prefix = `chronology.${hazardType}.step${index + 1}`;
    const answerKeys = pick.optionIds.map((id) => `${prefix}.option.${id}.label`);
    return [{ step: index + 1, questionKey: `${prefix}.question`, answerKeys, quote: pick.quote }];
  });
  return {
    ...base,
    kind: "chronologyCheck",
    titleKey: "card.chronologyCheck.title",
    promptKey: "card.chronologyCheck.prompt",
    hazardType,
    story: reviewedChronology(content).story as string,
    rows,
    told: toldRows(content.states),
    options: [
      option("accept", "card.chronologyCheck.accept", null),
      ...(rows.length > 0 ? [option("review", "card.chronologyCheck.review", null)] : []),
    ],
  };
}

// A guided step, counted among the core steps the reporter is asked.
function chronologyStepCard(base: CardBase, step: number, content: DraftContent): Card {
  const hazardType = chosenHazardType(content.states) as HazardTypeId;
  const definition = chronologySteps(hazardType)[step] as ChronologyStep;
  const core = coreSteps(hazardType);
  const prefix = `chronology.${hazardType}.step${step + 1}`;
  // Answers the reporter's words gave are marked, and come first.
  const told = content.storySteps?.picks[step]?.optionIds ?? [];
  return {
    ...base,
    kind: "chronologyStep",
    titleKey: "card.chronologyStep.progress",
    promptKey: `${prefix}.question`,
    params: { step: core.indexOf(step) + 1, total: core.length },
    hazardType,
    step: step + 1,
    total: core.length,
    multiple: definition.multiple,
    options: definition.options.map((choice) =>
      option(choice.id, `${prefix}.option.${choice.id}.label`, null, {
        exclusive: isExclusive(definition, choice),
        danger: choice.danger === true,
        guess: told.includes(choice.id),
        freeTextMaxLength: choice.freeText ? LENGTHS.chronologyNote.max : null,
      }),
    ),
  };
}

function numberCard(base: CardBase, question: Extract<Question, { kind: "numberForm" }>, content: DraftContent): Card {
  const hazardType = chosenHazardType(content.states);
  return {
    ...base,
    kind: "numberForm",
    titleKey: `group.${question.groupId}.label`,
    promptKey: keyIfAny(variantKey(`group.${question.groupId}.prompt`, hazardType)),
    groupId: question.groupId,
    fields: question.fieldIds.map((fieldId) => {
      const field = fieldById(fieldId) as { max: number };
      return box(fieldId, variantKey(`field.${fieldId}.label`, hazardType), "integer", content.states[fieldId], {
        definitionKey: keyIfAny(variantKey(`field.${fieldId}.definition`, hazardType)),
        min: 0,
        max: field.max,
      });
    }),
    formActions: ["allNone", "allUnknown"],
  };
}

export type CardContext = {
  readonly cardId: string;
  readonly nowMs: number;
  readonly zone: Zone;
  readonly reporter: { readonly name: string; readonly role: "citizen" | "claimedOfficer" };
  readonly completePercent: number;
  readonly asked: AskedCounts;
  // The draft's photos in the order they arrived.
  readonly photos: readonly (KeptPhoto & { readonly id: string })[];
  // How many videos it holds beside them.
  readonly videos: number;
};

const readVillage = (village: PlaceReading["village"]) => ({
  code: village.villageCode,
  villageName: village.villageName,
  districtName: village.districtName,
  regencyName: village.regencyName,
  provinceName: village.provinceName,
});

function placeConfirmCard(base: CardBase, reading: PlaceReading): Card {
  const point = reading.village.point as NonNullable<PlaceReading["village"]["point"]>;
  return {
    ...base,
    kind: "placeConfirm",
    titleKey: reading.showNearby ? "card.placeConfirm.nearbyTitle" : "card.placeConfirm.title",
    promptKey: reading.showNearby ? "card.placeConfirm.nearbyPrompt" : "card.placeConfirm.prompt",
    village: readVillage(reading.village),
    point,
    precision: reading.village.precision as Exclude<PlaceReading["village"]["precision"], "villageLevel">,
    options: reading.showNearby
      ? []
      : [option("confirm", "card.placeConfirm.confirm", null), option("other", "card.placeConfirm.other", null)],
    nearby: reading.showNearby ? reading.nearby.map((one) => ({ ...readVillage(one.village), km: one.km })) : null,
  };
}

function photosCard(base: CardBase, content: DraftContent, context: CardContext): Card {
  const count = context.photos.length;
  const max = photoMax(content);
  return {
    ...base,
    kind: "photos",
    titleKey: "card.photos.title",
    promptKey: "card.photos.prompt",
    params: { count, max },
    photos: context.photos.map((photo) => ({
      photoId: photo.id,
      badge: photo.badge,
      far: photo.far,
      takenAt: { utc: new Date(photo.takenAtMs).toISOString(), zone: context.zone },
      timeSource: photo.timeSource,
      point: photo.point,
      accuracyM: photo.accuracyM,
    })),
    max,
    options: [
      count + context.videos > 0
        ? option("continue", "card.photos.continue", null)
        : option("cannotSend", "card.photos.cannotSend", null),
    ],
  };
}

// The review of news for a sent report: what it would change, and what the report holds.
function followUpCard(base: CardBase, content: DraftContent, followUp: FollowUpOf, context: CardContext): Card {
  const news = newsOf(followUp.base, content.states);
  const after = withNews(followUp.base, news);
  return {
    ...base,
    kind: "summary",
    titleKey: "card.followUp.title",
    promptKey: "card.followUp.prompt",
    params: { ticketNumber: followUp.ticketNumber },
    reporter: context.reporter,
    // What news may change: what the report is about stays, so it is not listed.
    groups: allGroups(content.states, news).map((group) => ({
      ...group,
      rows: group.rows.filter((row) => !isLocked(followUp.base, row.fieldId as FieldId)),
    })),
    // Only what the news itself brought: the chronology tells how it began, which later news may outgrow.
    conflicts: conflictRows(
      after,
      victimConflicts(after).filter(({ fieldId }) => fieldId !== "chronology" && (news.victims || news[fieldId])),
    ),
    emergency: null,
    photos: {
      count: context.photos.length,
      withPlace: context.photos.filter((photo) => photo.point !== null).length,
    },
    videos: context.videos,
    followUp: {
      ticketNumber: followUp.ticketNumber,
      hazardType: chosenHazardType(content.states),
      changes: changeRows(followUp.base, after),
      mayAddPhotos: context.photos.length < followUp.photosLeft,
    },
  };
}

// The card for the question code picked. Copy keys only; the client fills the text.
// What is already reported in the district, each as its kind, since when and from how many people:
// no name, number, ticket or words of another reporter (D104).
function sameEventCard(base: CardBase, sameEvent: SameEvent, states: FieldStates, zone: Zone): Card {
  const offers = sameEvent.offers.map(
    ({ hazardType, sinceMs, reporters }): NearbyEvent => ({
      hazardType,
      date: localDate(sinceMs, zone),
      time: localClock(sinceMs, zone),
      zone,
      reporters,
    }),
  );
  // A time the reporter told is theirs, and is not taken from the other report.
  const tellsTime = states.eventTime?.state === "value";
  return {
    ...base,
    params: { district: sameEvent.districtName, offers: JSON.stringify(offers) },
    kind: "choice",
    titleKey: "card.sameEvent.title",
    promptKey: "card.sameEvent.prompt",
    fieldId: "sameEvent",
    options: [
      ...sameEvent.offers.map((offer) =>
        option(
          offer.hazardType,
          `card.sameEvent.yes.${offer.hazardType}`,
          // A report whose kind or time is not known yet has none to give.
          tellsTime || offer.hazardType === "other" || offer.eventTime === null ? null : "card.sameEvent.yesNote",
        ),
      ),
      option("none", "card.sameEvent.no", "card.sameEvent.noNote"),
    ],
  };
}

// Each quake by its strength, when it was and how far, as the list had it when it was offered.
function quakeCard(base: CardBase, quakes: QuakePick, content: DraftContent, zone: Zone): Card {
  const place = (content.states.place as { readonly value: PlaceValue }).value;
  return {
    ...base,
    params: { village: place.villageName },
    kind: "choice",
    titleKey: "card.quake.title",
    promptKey: "card.quake.prompt",
    fieldId: "quake",
    options: [
      ...quakes.offers.map(({ quake, km }, index) =>
        option(String(index), "card.quake.option", null, {
          labelParams: {
            magnitude: Number(quake.value.magnitude).toFixed(1).replace(".", ","),
            date: localDate(quake.startsAtMs, zone),
            time: localClockText(localClock(quake.startsAtMs, zone)),
            zone,
            km: Math.round(km),
          },
        }),
      ),
      option("other", "card.quake.other", null),
      option("unsure", "card.quake.unsure", null),
    ],
  };
}

// An RT or RW told in words. A number before it counts them, "3 rt 9 rumah", unless the one after is written "04"; one
// after its number makes it a list or a pair, "rt 4 dan 5" and "rt 04/07".
const RT_RW = /(?<![\p{L}\d])(\d+\s*)?(rt|rw)[\s.:]*(\d{1,3})(?!\d)(\s*(?:[/&-]|dan|sampai|s\/?d|,(?=\s*0))\s*\d)?/giu;

// The RT the words told, and its RW, for the reporter to confirm: only where they name one and can be read one way.
function neighbourhoodTold(told: readonly string[] = []) {
  const found = told
    .flatMap((words) => [...words.matchAll(RT_RW)])
    .filter(([, count, , number]) => !count || number?.startsWith("0"));
  const named = (unit: string) =>
    new Map(found.filter((one) => one[2]?.toLowerCase() === unit).map((one) => [Number(one[3]), one[3]]));
  const [rt, rw] = [named("rt"), named("rw")];
  const isClear = rt.size === 1 && rw.size <= 1 && !found.some((one) => one[4]);
  return isClear ? { rt: [...rt.values()][0], rw: [...rw.values()][0] } : {};
}

export function cardFor(question: Question, content: DraftContent, context: CardContext): Card {
  const base: CardBase = { cardId: context.cardId, params: {} };
  const hazardType = chosenHazardType(content.states);
  switch (question.kind) {
    case "placeConfirm":
      return placeConfirmCard(base, content.placeReading as PlaceReading);
    case "photos":
      return photosCard(base, content, context);
    case "place":
      return {
        ...base,
        kind: "placeSearch",
        titleKey: "card.placeSearch.title",
        promptKey: "card.placeSearch.prompt",
        query: null,
        places: null,
      };
    case "sameEvent":
      return sameEventCard(base, content.sameEvent as SameEvent, content.states, context.zone);
    case "quakePick":
      return quakeCard(base, content.quakes as QuakePick, content, context.zone);
    case "emergencyVictims":
      return {
        ...base,
        kind: "choice",
        titleKey: "card.emergency.victims.title",
        promptKey: null,
        fieldId: "emergencyVictims",
        options: VICTIM_ANSWERS.map((id) => option(id, `card.emergency.victims.${id}`, null)),
      };
    case "neighbourhood": {
      const told = neighbourhoodTold(content.told);
      return {
        ...base,
        kind: "neighbourhood",
        titleKey: "card.neighbourhood.title",
        promptKey: "card.neighbourhood.prompt",
        fields: (["rt", "rw"] as const).map((id) =>
          box(id, `field.neighbourhood.${id}`, "digits", undefined, {
            maxLength: LENGTHS.neighbourhood.max,
            value: told[id] ?? null,
          }),
        ),
      };
    }
    case "choice":
      return choiceCard(base, question.fieldId, content, false);
    case "multiChoice":
      return choiceCard(base, question.fieldId, content, true);
    case "chronologyStep":
      return chronologyStepCard(base, question.step, content);
    case "chronologyCheck":
      return chronologyCheckCard(base, content);
    case "chronologyReview":
      return {
        ...base,
        kind: "chronologyReview",
        titleKey: "card.chronologyReview.title",
        promptKey: "card.chronologyReview.prompt",
        chronology: chronologyRow(
          hazardType as HazardTypeId,
          reviewedChronology(content).answers,
          reviewedChronology(content).story,
        ),
        fields: [
          box("note", "card.chronologyReview.noteHint", "text", undefined, { maxLength: LENGTHS.chronologyNote.max }),
        ],
      };
    case "eventTime":
      return {
        ...base,
        kind: "timeCard",
        titleKey: "card.timeCard.title",
        promptKey: "card.timeCard.prompt",
        params: { zone: context.zone },
        zone: context.zone,
        fields: [
          box("date", "card.timeCard.date", "date", undefined, {
            min: localDate(context.nowMs - 30 * DAY_MS, context.zone),
            max: localDate(context.nowMs + 10 * MINUTE_MS, context.zone),
          }),
          box("hour", "card.timeCard.hour", "hour"),
        ],
        options: ["today", "yesterday", "otherDate", "hourUnknown", "olderThan30Days"].map((id) =>
          // A drought told to have gone on for months began that long ago: marked for the reporter to confirm.
          option(id, `card.timeCard.${id}`, null, {
            guess: id === "olderThan30Days" && hazardType === "drought" && (content.told ?? []).some(tellsOfMonths),
          }),
        ),
      };
    case "numberForm":
      return numberCard(base, question, content);
    case "textQuestion": {
      const { maxLength: max } = fieldById(question.fieldId) as { maxLength: number };
      return {
        ...base,
        kind: "textQuestion",
        titleKey: variantKey(`field.${question.fieldId}.label`, hazardType),
        promptKey: keyIfAny(variantKey(`field.${question.fieldId}.question`, hazardType)),
        params: { max },
        fieldId: question.fieldId,
        fields: [
          box(
            question.fieldId,
            variantKey(`field.${question.fieldId}.label`, hazardType),
            "text",
            content.states[question.fieldId],
            { maxLength: max },
          ),
        ],
      };
    }
    case "summary":
      if (content.followUp) return followUpCard(base, content, content.followUp, context);
      return {
        ...base,
        kind: "summary",
        titleKey: "card.summary.title",
        promptKey: null,
        params: { percent: context.completePercent },
        reporter: context.reporter,
        groups: summaryGroups(withToldStory(content).states),
        // An emergency goes out as it is: there "Ubah" opens the kind of disaster alone.
        conflicts: content.emergency ? [] : conflictRows(content.states),
        emergency: content.emergency ?? null,
        photos: {
          count: context.photos.length,
          withPlace: context.photos.filter((photo) => photo.point !== null).length,
        },
        videos: context.videos,
      };
    default:
      return {
        ...base,
        kind: "confirm",
        ...(content.followUp
          ? {
              titleKey: "card.confirm.cancelFollowUp.title",
              promptKey: "card.confirm.cancelFollowUp.body",
              params: { ticketNumber: content.followUp.ticketNumber },
              confirmId: "cancelFollowUp",
            }
          : {
              titleKey: "card.confirm.cancelDraft.title",
              promptKey: "card.confirm.cancelDraft.body",
              confirmId: "cancelDraft",
            }),
      };
  }
}
