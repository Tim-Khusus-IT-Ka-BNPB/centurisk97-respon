import type { ChronologyValue, FieldStates } from "./fieldState";
import type { FieldId } from "./fields/catalogue";
import { DOUBTING, type Reading } from "./level";
import type { TriageSignals } from "./triage";

// Why a report rings at its desk at once (docs: data-processor-plan, section 3).

// A life at risk, of every kind of disaster. And of landslides, since nobody publishes them as they happen and a
// report is the first word of one: cracks or rumbling with nothing down yet ("tanda longsor"), a phone's own
// reading of the place, or another phone telling the same.
export const ALARMS = ["lifeAtRisk", "signs", "gps", "phones"] as const;
export type Alarm = (typeof ALARMS)[number];

// What rings now: a report for one of these, or news of a life at risk on one that is already there.
export const RINGS = [...ALARMS, "news"] as const;
export type Ring = (typeof RINGS)[number];

const SIGNS: ReadonlySet<string> = new Set(["newCracks", "rumblingFromSlope", "otherSlopesCracked"]);
const NOT_YET: ReadonlySet<string> = new Set(["newCracksNotMoving"]);
// Steps that tell of something that has come down.
const DOWN: ReadonlySet<string> = new Set([
  "suddenCollapse",
  "mudFlow",
  "sinking",
  "houses",
  "roads",
  "farmland",
  "smallFurtherSlides",
]);
const DOWN_SUBTYPES: ReadonlySet<string> = new Set(["slide", "rockfall", "debrisFlow"]);

const told = (states: FieldStates, id: FieldId): unknown => {
  const state = states[id];
  return state?.state === "value" ? state.value : null;
};

const tells = (states: FieldStates, steps: ReadonlySet<string>): boolean =>
  (told(states, "chronology") as ChronologyValue | null)?.steps.flat().some((id) => steps.has(id)) === true;

// Cracks or rumbling are told, and nothing that has come down.
export function slideSigns(states: FieldStates): boolean {
  if (tells(states, DOWN)) return false;
  const subtype = String(told(states, "hazardSubtype"));
  if (subtype === "slowCreep" || tells(states, NOT_YET)) return true;
  return !DOWN_SUBTYPES.has(subtype) && tells(states, SIGNS);
}

// Null when it does not ring. A life at risk rings whatever the AI thinks; a landslide does not for anything less
// when the AI's reading of what its sender wrote doubts it: no report at all, or a ground for doubt.
export function alarmOf(
  states: FieldStates,
  signals: Pick<TriageSignals, "lifeAtRisk" | "place" | "otherReporters">,
  reading: Reading | null,
): Alarm | null {
  if (signals.lifeAtRisk) return "lifeAtRisk";
  if (told(states, "hazardType") !== "landslide") return null;
  if (reading !== null && DOUBTING.includes(reading.reading)) return null;
  if (slideSigns(states)) return "signs";
  if (signals.place === "gps") return "gps";
  return signals.otherReporters > 0 ? "phones" : null;
}
