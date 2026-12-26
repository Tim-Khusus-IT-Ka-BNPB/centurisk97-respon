import type { Signal } from "../backing";
import type { StoryPick } from "../chronology/fromStory";
import type { ChronologyAnswers } from "../chronology/sentence";
import type { VictimAnswer } from "../emergency";
import type { EventTimeValue, FieldStates, PlaceValue } from "../fieldState";
import type { FieldId, GroupId } from "../fields/catalogue";
import type { HazardTypeId } from "../hazards";
import { PHOTO } from "../photoChecks";

// A card shown over the question: the cancel confirm, or a group reopened from the summary.
type Overlay =
  | { readonly kind: "cancelConfirm" }
  | { readonly kind: "edit"; readonly groupId: GroupId; readonly done: readonly FieldId[] };

// A GPS reading waiting for the reporter to confirm it, with the villages nearest to it.
export type PlaceReading = {
  readonly village: PlaceValue;
  readonly nearby: readonly { readonly village: PlaceValue; readonly km: number }[];
  // "Bukan, pilih desa/kelurahan lain" was tapped: the nearby list shows.
  readonly showNearby: boolean;
};

// How the photo step ended: photos taken, or the reporter said they cannot send any.
type PhotosDone = "continued" | "cannotSend";

// News for a report already sent: what its newest version held when the follow-up was opened, and
// how many photos it may still add.
export type FollowUpOf = {
  readonly ticketNumber: string;
  readonly base: FieldStates;
  readonly photosLeft: number;
};

// A sent report of the same district the reporter may be telling of too (K66, D103 to D105): what
// is shown names no person, number or ticket.
export type SameEventOffer = {
  readonly ticketNumber: string;
  readonly hazardType: HazardTypeId;
  readonly hazardSubtype: string | null;
  readonly eventTime: EventTimeValue | null;
  // Since when it is known: its event time, or its send.
  readonly sinceMs: number;
  readonly reporters: number;
};

// Offered once, after the place: the report it joins, or none.
// One of those as the card tells it, its time in the place's zone.
export type NearbyEvent = {
  readonly hazardType: HazardTypeId;
  readonly date: string;
  readonly time: string;
  readonly zone: string;
  readonly reporters: number;
};

export type SameEvent = {
  readonly districtName: string;
  readonly offers: readonly SameEventOffer[];
  readonly answered: boolean;
  readonly joined: string | null;
};

// The quakes that could be felt at the place, offered once the reporter says it was one: which they felt, or
// "other" or "unsure". It only says which, and changes nothing else of the report.
export type QuakePick = {
  readonly offers: readonly { readonly quake: Signal; readonly km: number }[];
  readonly answer: "other" | "unsure" | number | null;
};

// The guided steps read once from the reporter's words as the steps start, by step: shown on one card
// to check while "offered", then taken for the steps they answer ("accepted"), or only marked on each
// step as it is asked ("review").
export type StorySteps = {
  readonly picks: readonly (StoryPick | null)[];
  readonly checked: "offered" | "accepted" | "review";
};

// Everything a draft holds while it is being filled. All of it is removed when the draft ends.
export type DraftContent = {
  readonly states: FieldStates;
  // Guided chronology answers while the steps are still being answered.
  readonly chronology: ChronologyAnswers | null;
  // Hazard types guessed from the reporter's words, shown first on the hazard card.
  readonly guesses: readonly HazardTypeId[];
  // The kind within each, where the words named one too: "banjir bandang". Marked on its card, never settled.
  readonly subtypes?: Readonly<Partial<Record<HazardTypeId, string>>>;
  readonly overlay: Overlay | null;
  // A dangerous option was picked: its warning shows once under the next question.
  readonly danger: string | null;
  // Absent in drafts stored before the GPS and photo steps existed, read as null.
  readonly placeReading?: PlaceReading | null;
  readonly photosDone?: PhotosDone | null;
  // An emergency report: whether anyone is hurt, missing or trapped, null until asked.
  readonly emergency?: { readonly victims: VictimAnswer | null } | null;
  readonly followUp?: FollowUpOf | null;
  // Absent until the place is known; null when no report nearby was offered.
  readonly sameEvent?: SameEvent | null;
  // Absent until the reporter says it was an earthquake; null when none could be felt there.
  readonly quakes?: QuakePick | null;
  // The reporter's own messages, masked, newest last: what the guided steps are read from.
  readonly told?: readonly string[];
  // The words the time held was read from, in Indonesian and masked, and when they were typed: read again in the zone
  // of the place once it is known. Null for a time told by other words too. With a quote, the message they stand for,
  // they told no time as the clock stood in the west, and may in the zone of the place.
  readonly timeRead?: { readonly words: string; readonly atMs: number; readonly quote?: string } | null;
  // Typed on "Kronologi tersusun", masked: kept when the chronology is answered again, or for another kind of disaster.
  readonly note?: string;
  // Absent until the guided steps start; null when the reporter's words answer none of them.
  readonly storySteps?: StorySteps | null;
  // The AI heard someone in danger now in the reporter's words: the report never goes into the folder.
  readonly lifeHeard?: true;
  // And all it heard was of someone missing: once they are found, nobody is in danger any more.
  readonly heardMissing?: true;
};

// How many times each field was answered while still empty. No longer read: nothing is asked twice.
export type AskedCounts = Readonly<Partial<Record<FieldId, number>>>;

export const EMPTY_CONTENT: DraftContent = { states: {}, chronology: null, guesses: [], overlay: null, danger: null };

export const EMERGENCY_CONTENT: DraftContent = { ...EMPTY_CONTENT, emergency: { victims: null } };

// A follow-up starts on its review: what the report holds, and nothing new yet.
export const followUpContent = (followUp: FollowUpOf): DraftContent => ({
  ...EMPTY_CONTENT,
  states: followUp.base,
  photosDone: "continued",
  followUp,
});

// How many photos this draft may hold.
export const photoMax = (content: DraftContent): number => content.followUp?.photosLeft ?? PHOTO.maxPerDraft;

export type Question =
  | { readonly kind: "place" }
  | { readonly kind: "placeConfirm" }
  | { readonly kind: "neighbourhood" }
  | { readonly kind: "choice"; readonly fieldId: FieldId }
  | { readonly kind: "emergencyVictims" }
  | { readonly kind: "sameEvent" }
  | { readonly kind: "quakePick" }
  | { readonly kind: "multiChoice"; readonly fieldId: FieldId }
  | { readonly kind: "chronologyStep"; readonly step: number }
  // "Dari cerita Anda": the steps the reporter's words already answer, to check at once.
  | { readonly kind: "chronologyCheck" }
  | { readonly kind: "chronologyReview" }
  | { readonly kind: "eventTime" }
  | { readonly kind: "numberForm"; readonly groupId: GroupId; readonly fieldIds: readonly FieldId[] }
  | { readonly kind: "textQuestion"; readonly fieldId: FieldId }
  | { readonly kind: "photos" }
  | { readonly kind: "summary" }
  | { readonly kind: "cancelConfirm" };

// The fields a question settles when it is answered.
export function questionFields(question: Question): readonly FieldId[] {
  switch (question.kind) {
    case "place":
    case "neighbourhood":
    case "eventTime":
      return [question.kind];
    case "placeConfirm":
      return ["place"];
    case "choice":
    case "multiChoice":
    case "textQuestion":
      return [question.fieldId];
    case "chronologyStep":
    case "chronologyCheck":
    case "chronologyReview":
      return ["chronology"];
    case "numberForm":
      return question.fieldIds;
    default:
      return [];
  }
}
