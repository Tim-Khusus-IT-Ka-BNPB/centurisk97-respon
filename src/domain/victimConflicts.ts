import { chronologySteps } from "./chronology";
import { type ChronologyValue, countOf, type FieldStates } from "./fieldState";
import { applicableFields, chosenHazardType } from "./fields/applicable";
import type { FieldId } from "./fields/catalogue";
import { PEOPLE_STEPS } from "./triage";

// An answer that names someone dead, missing, hurt or trapped; a chronology answer by its step, from 1.
export type VictimConflict =
  | { readonly fieldId: "dead" | "missing" | "injured" | "trapped" | "medicalHelp" }
  | { readonly fieldId: "chronology"; readonly step: number; readonly optionId: string };

const COUNTS = ["dead", "missing", "injured"] as const;

// "Ada orang yang meninggal, hilang, luka, atau terjebak?" answered "Tidak ada", and what the other answers say
// against it. Someone taken ill is not in that question, so illness alone is no conflict; "tidak tahu" never is.
export function victimConflicts(states: FieldStates): readonly VictimConflict[] {
  if (states.victims?.state !== "none") return [];
  const shown = new Set(applicableFields(states).map((field) => field.id as FieldId));
  const value = (id: FieldId) => (shown.has(id) && states[id]?.state === "value" ? states[id].value : null);
  const hazard = chosenHazardType(states);
  const told = (value("chronology") as ChronologyValue | null)?.steps;
  const steps = (hazard === null ? [] : chronologySteps(hazard)).flatMap(({ options }, index) =>
    options
      .filter(({ id }) => told?.[index]?.includes(id) && PEOPLE_STEPS.some((step) => step === id))
      .map(({ id }) => ({ fieldId: "chronology", step: index + 1, optionId: id }) as const),
  );
  return [
    ...steps,
    ...COUNTS.filter((id) => shown.has(id) && (countOf(states[id]) ?? 0) > 0).map((fieldId) => ({ fieldId })),
    ...(value("trapped") === null ? [] : [{ fieldId: "trapped" } as const]),
    ...(["seriousInjuries", "both"].includes(value("medicalHelp") as string)
      ? [{ fieldId: "medicalHelp" } as const]
      : []),
  ];
}
