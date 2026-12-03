import type { BackingState, HazardGroup } from "./backing";
import type { FieldState, FieldStates } from "./fieldState";
import { FIELDS, type FieldDefinition } from "./fields/catalogue";
import { distanceKm, type Point } from "./geo";
import type { FieldError } from "./identityForm";
import { LENGTHS } from "./limits";
import { textError } from "./ticketMoves";
import { DAY_MS, HOUR_MS } from "./time";
import { lifeAtRiskOf, type ModelConcern, type ModelJudgement, type TriageReason } from "./triage";

// Reports the AI doubts and nothing backs up: they wait in the Diragukan folder until an officer
// decides by hand. The machine only sets them aside, and never a life at risk.

const MISUSE: readonly ModelConcern[] = ["test", "joke", "abuse"];
const CLEAR: readonly ModelConcern[] = [...MISUSE, "notADisaster"];
// The same, as the reasons a triage keeps.
export const CLEAR_REASONS: readonly TriageReason[] = [
  "modelUnlikely",
  ...CLEAR.map((concern) => `concern.${concern}` as const),
];

// "Unsure" is never a doubt: models answer it far too often for short, emotional or regional words. Nor is a
// kind that does not match the words: a wrong tap is not a lie.
export const clearDoubt = (judgement: ModelJudgement): boolean =>
  judgement.plausible === "unlikely" || judgement.concerns.some((concern) => CLEAR.includes(concern));

export const plainMisuse = ({ concerns }: ModelJudgement): boolean =>
  concerns.some((concern) => MISUSE.includes(concern));

// What the triage kept of the model's first answer, as the words of its reasons.
export function judgementOfReasons(reasons: readonly TriageReason[]): ModelJudgement | null {
  const plausible = reasons.includes("modelUnlikely")
    ? "unlikely"
    : reasons.includes("modelUnsure")
      ? "unsure"
      : reasons.includes("modelLikely")
        ? "likely"
        : null;
  if (plausible === null) return null;
  const concerns = (["test", "joke", "abuse", "notADisaster", "inconsistentHazard", "pastEvent"] as const).filter(
    (one) => reasons.includes(`concern.${one}`),
  );
  return { plausible, concerns };
}

// What else the report has: another phone saying the same, a fresh photo at the place. A GPS reading is none: it
// says where the phone is, and a joke is sent from somewhere too.
export type Support = { readonly otherPhones: boolean; readonly freshPhoto: boolean };

// A report nobody has checked this long after it was sent is left alone.
export const DOUBT_LOOK_BACK_MS = DAY_MS;

export type DoubtKind = "misuse" | "suspect";

// What the report may go into Diragukan as: a plain test, joke or abuse with no support, or a
// doubted one of a kind data could back that no other phone and no photo backs. Null when neither.
export function doubtKind(
  group: HazardGroup,
  first: ModelJudgement,
  { otherPhones, freshPhoto }: Support,
): DoubtKind | null {
  if (otherPhones || freshPhoto) return null;
  if (plainMisuse(first)) return "misuse";
  return group !== "C" && clearDoubt(first) ? "suspect" : null;
}

// What outside data says to a report that may go in: "in", "stays", or "wait" while data cannot be asked. A
// suspect goes in only when data that could back it is silent. A plain test, joke or abuse goes in whatever
// danger is near, unless data saw the event there; so it waits only for data that sees events (A).
export function dataSays(kind: DoubtKind, group: HazardGroup, state: BackingState): "in" | "stays" | "wait" {
  if (state === "unchecked") return kind === "misuse" && group !== "A" ? "in" : "wait";
  if (kind === "misuse") return state === "data" ? "stays" : "in";
  return state === "none" ? "in" : "stays";
}

// The AI's second answer must doubt it too, in the same way as the first.
export const agrees = (kind: DoubtKind, second: ModelJudgement): boolean =>
  kind === "misuse" ? plainMisuse(second) : clearDoubt(second);

// A report that may never go in, whatever else is known: a life at risk told, anyone told hurt or worse,
// or a danger the AI heard in the reporter's words.
export const neverDoubted = (states: FieldStates, reasons: readonly TriageReason[]): boolean =>
  lifeAtRiskOf(states, false) || victimsTold(states) || reasons.includes("lifeAtRisk") || reasons.includes("lifeHeard");

export const victimsTold = (states: FieldStates): boolean =>
  states.victims?.state === "value" && states.victims.value === "yes";

// A photo backs a report up when it was taken within 3 hours of its sending, and in its village or within
// 1 km of its place. A position that may not be the phone's own counts for nothing.
export const PHOTO_NEAR_KM = 1;
export const PHOTO_WITHIN_MS = 3 * HOUR_MS;

export function photoBacks(
  photo: { readonly point: Point | null; readonly takenAtMs: number; readonly doubts: readonly unknown[] },
  place: { readonly point: Point | null; readonly sentMs: number },
  inVillage: boolean,
): boolean {
  const { point } = photo;
  if (point === null || photo.doubts.length > 0) return false;
  if (Math.abs(photo.takenAtMs - place.sentMs) > PHOTO_WITHIN_MS) return false;
  // Stryker disable next-line EqualityOperator: two points exactly 1 km apart are not writable in floats
  return inVillage || (place.point !== null && distanceKm(point, place.point) <= PHOTO_NEAR_KM);
}

// What has come to a report since it was set aside, so it stands at the top of the folder: a photo that
// backs it, another phone, or data. Never the sender's own word, which anyone can type or tap.
export const FRESH_KINDS = ["photo", "otherPhone", "data"] as const;
export type FreshKind = (typeof FRESH_KINDS)[number];

// Why an officer decided: how they found out.
export const DOUBT_REASONS = ["reporterCall", "bpbdCall", "news", "photo", "newData", "other"] as const;
export type DoubtReason = (typeof DOUBT_REASONS)[number];

export type Decision = "real" | "notTrue";

// What is wrong with a decision, or the note it keeps. A report marked not true must say why, as its
// reporter reads it; one made a real report must when the reason is none of those listed.
export function checkDecision(
  decision: Decision,
  reason: string,
  typed: string,
):
  | { readonly kind: "ok"; readonly reason: DoubtReason; readonly note: string | null }
  | { readonly kind: "invalid"; readonly error: FieldError } {
  const known = DOUBT_REASONS.find((one) => one === reason);
  if (known === undefined) return { kind: "invalid", error: { fieldId: "reason", rule: "doubt.reason", params: {} } };
  const note = typed.trim();
  const asked = decision === "notTrue" || known === "other";
  const label = decision === "notTrue" ? "desk.move.note.reason" : "desk.doubt.note";
  const error = textError("note", label, note, asked ? LENGTHS.staffReason.min : 0);
  return error === null ? { kind: "ok", reason: known, note: note === "" ? null : note } : { kind: "invalid", error };
}

// When an undecided report should be decided by, reminded of, and, long undecided, stripped of its
// reporter's name, number, words and photos.
export const DECIDE_WITHIN_MS = 3 * DAY_MS;
export const REMIND_AFTER_MS = DAY_MS;
export const ERASE_AFTER_MS = 90 * DAY_MS;

type FieldValue = Extract<FieldState, { readonly state: "value" }>["value"];

const KIND_OF: ReadonlyMap<string, FieldDefinition["kind"]> = new Map(FIELDS.map((field) => [field.id, field.kind]));

// A report's values with nothing in its reporter's own words left: no quote, no note, no free text, no
// RT or RW. Its kind, place, time, counts and the answers they tapped stay.
export function withoutWords(states: FieldStates): FieldStates {
  const kept: Record<string, FieldState> = {};
  for (const [id, state] of Object.entries(states)) {
    const kind = KIND_OF.get(id);
    if (kind === "text" || kind === "neighbourhood") continue;
    if (state.state === "notYetKnown") kept[id] = state;
    else if (state.state === "value") kept[id] = { state: "value", value: wordless(state.value), origin: "system" };
    else kept[id] = { state: state.state, origin: "system" };
  }
  return kept;
}

function wordless(value: FieldValue): FieldValue {
  if (typeof value !== "object") return value;
  if ("steps" in value) return { ...value, otherText: {}, note: null, text: "" };
  return "otherText" in value ? { ...value, otherText: null } : value;
}

// More than one in twenty real reports passed through the folder: it takes no more until fixed.
const STOP_SHARE = 1 / 20;
const STOP_LEAST = 20;
export const ruleStopped = (released: number, real: number): boolean =>
  real >= STOP_LEAST && released / real > STOP_SHARE;
