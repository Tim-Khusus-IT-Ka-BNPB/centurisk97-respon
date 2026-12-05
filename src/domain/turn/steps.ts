import type { DraftContent, Question } from "./content";

// The flows a draft runs: a report of its own, an emergency, or news added to a sent report.
export const FLOWS = ["report", "emergency", "news"] as const;
export type Flow = (typeof FLOWS)[number];

// The steps a reporter is told, in order: a report's six as its start step names them, and an
// emergency's five with the same start. News opens on its review and comes back to it, so it has none.
export const FLOW_STEPS = {
  report: ["identity", "place", "hazard", "story", "victims", "send"],
  emergency: ["identity", "place", "hazard", "victims", "send"],
} as const;
type StepKey = (typeof FLOW_STEPS)["report"][number];
export type Step = { readonly key: StepKey; readonly n: number; readonly total: number };

export const flowOf = (content: Pick<DraftContent, "followUp" | "emergency">): Flow =>
  content.followUp ? "news" : content.emergency ? "emergency" : "report";

// A stored draft's flow, from the report it adds news to and whether it holds an emergency.
export const draftKind = (followUpOf: string | null, emergency: boolean): Flow =>
  followUpOf !== null ? "news" : emergency ? "emergency" : "report";

// The step a question belongs to. Every question after the event's time is the victims step, whatever
// its group, so the count never goes back while the reporter moves forward.
function stepKey(question: Question): StepKey {
  switch (question.kind) {
    case "place":
    case "placeConfirm":
    case "neighbourhood":
    case "sameEvent":
      return "place";
    case "quakePick":
      return "hazard";
    case "choice":
      return question.fieldId === "hazardType" || question.fieldId === "hazardSubtype" ? "hazard" : "victims";
    case "chronologyStep":
    case "chronologyCheck":
    case "chronologyReview":
    case "eventTime":
      return "story";
    case "photos":
    case "summary":
      return "send";
    default:
      return "victims";
  }
}

// Where an open draft stands: its step's key, its place and the count of its flow's steps. A cancel
// question shows the step of the question under it; news has no step.
export function stepOf(flow: Flow, question: Question, beneath: Question): Step | null {
  if (flow === "news") return null;
  const steps: readonly StepKey[] = FLOW_STEPS[flow];
  const key = stepKey(question.kind === "cancelConfirm" ? beneath : question);
  // An emergency has no story step: what it asks of the event counts with its victims.
  const shown = flow === "emergency" && key === "story" ? "victims" : key;
  return { key: shown, n: steps.indexOf(shown) + 1, total: steps.length };
}
