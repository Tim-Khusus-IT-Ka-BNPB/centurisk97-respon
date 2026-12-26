import type { FieldStates } from "../fieldState";
import { isSettled } from "../fieldState";
import { type HazardTypeId, isHazardTypeId } from "../hazards";
import { FIELDS, type FieldDefinition, type FieldId } from "./catalogue";

// Fields that apply to a hazard type. A field tied to hazard types waits until the type is known.
export function fieldsForHazard(hazardType: HazardTypeId | null): readonly FieldDefinition[] {
  return FIELDS.filter((field: FieldDefinition) => {
    if (field.onlyFor && !field.onlyFor.some((id) => id === hazardType)) return false;
    return !field.exceptFor?.some((id) => id === hazardType);
  });
}

export function chosenHazardType(states: FieldStates): HazardTypeId | null {
  const state = states.hazardType;
  return state?.state === "value" && isHazardTypeId(state.value) ? state.value : null;
}

// A parent opens its follow-ups when it holds a value: a count above 0, or a Ya. A 0 and a Tidak
// are nones, and close them. A follow-up told of a parent nobody counted ("ngungsi ke masjid") stays.
const parentOpen = (states: FieldStates) => (field: FieldDefinition) => {
  const parent = states[field.parent as FieldId]?.state;
  const own = states[field.id as FieldId];
  return (
    field.parent === undefined ||
    parent === "value" ||
    (parent !== "none" && own?.state === "value") ||
    (field.keptOnceAnswered === true && own !== undefined)
  );
};

// Fields that apply to this draft: by hazard type, and a follow-up only when its parent opens it.
export function applicableFields(states: FieldStates): readonly FieldDefinition[] {
  return fieldsForHazard(chosenHazardType(states)).filter(parentOpen(states));
}

// Fields the reporter is asked: BPBD's are left to the desk.
export function reporterFields(states: FieldStates): readonly FieldDefinition[] {
  return applicableFields(states).filter((field) => field.byDesk !== true);
}

// Fields a value told in words may be kept for: those of the chosen type, or of any type before
// it is chosen. A follow-up is kept even while its parent is not above 0; it shows once it is.
export function keepableFields(states: FieldStates): readonly FieldDefinition[] {
  const hazardType = chosenHazardType(states);
  return hazardType === null ? FIELDS : fieldsForHazard(hazardType);
}

// "Lengkap N persen": the reporter's fields holding a value, a none or a confirmed unknown, rounded.
export function completePercent(states: FieldStates): number {
  const asked = reporterFields(states);
  const settled = asked.filter((field) => isSettled(states[field.id as FieldId])).length;
  return Math.round((100 * settled) / asked.length);
}
