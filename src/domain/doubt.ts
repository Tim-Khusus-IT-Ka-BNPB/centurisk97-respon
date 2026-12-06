import type { BackingState, HazardGroup } from "./backing";
import type { FieldState, FieldStates } from "./fieldState";
import { FIELDS, type FieldDefinition } from "./fields/catalogue";
import { distanceKm, type Point } from "./geo";
import type { FieldError } from "./identityForm";
import { LENGTHS } from "./limits";
import { textError } from "./ticketMoves";
import { DAY_MS, HOUR_MS } from "./time";
import { lifeAtRiskOf, type TriageReason } from "./triage";

// The folder: reports whose words are no report at all. The AI read them so twice, nothing confirms them and no
// life is at risk, which is the level Sampah (src/domain/level.ts, decision 0021). They wait there, out of every
// list, until an officer makes one a report again or proof comes to it. The machine only sets them aside.

// What a report in the folder was set aside as. Only "misuse" is written now: words that are no report. "suspect",
// a report doubted and backed by nothing, went in until levels came, and old rows may still say so.
export type DoubtKind = "misuse" | "suspect";

// Data that sees events of this kind (group A) was down when asked. It may yet confirm a report read as no
// report, which waits outside the folder until that data was asked.
export const dataOwed = (group: HazardGroup, state: BackingState): boolean => group === "A" && state === "unchecked";

// A report nobody has checked this long after it was sent is left alone.
export const DOUBT_LOOK_BACK_MS = DAY_MS;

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
  | { readonly kind: "ok"; readonly reason: DoubtReason | null; readonly note: string | null }
  | { readonly kind: "invalid"; readonly error: FieldError } {
  const known = DOUBT_REASONS.find((one) => one === reason) ?? null;
  // Making it a report again takes one tap: no reason is asked for.
  const needed = decision === "notTrue" || reason !== "";
  if (known === null && needed)
    return { kind: "invalid", error: { fieldId: "reason", rule: "doubt.reason", params: {} } };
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
