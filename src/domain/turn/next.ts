import { nextCoreStep } from "../chronology";
import type { DraftState } from "../draftStates";
import type { VictimAnswer } from "../emergency";
import { applicableFields, chosenHazardType, fieldsForHazard, reporterFields } from "../fields/applicable";
import type { FieldDefinition, FieldId } from "../fields/catalogue";
import { isLocked, openedBy } from "../followUp";
import type { HazardTypeId } from "../hazards";
import type { DraftContent, FollowUpOf, Question } from "./content";

const isAsked = (field: FieldDefinition) => field.kind !== "place" && field.kind !== "neighbourhood";

// BPBD's fields come back to the reporter only to put right what their own words told.
const askable = (content: DraftContent) => (field: FieldDefinition) =>
  field.byDesk !== true || content.states[field.id as FieldId] !== undefined;

function questionFor(field: FieldDefinition, candidates: readonly FieldDefinition[], content: DraftContent): Question {
  const id = field.id as FieldId;
  switch (field.kind) {
    case "hazardType":
    case "hazardSubtype":
    case "choice":
      return { kind: "choice", fieldId: id };
    case "multiChoice":
      return { kind: "multiChoice", fieldId: id };
    case "eventTime":
      return { kind: "eventTime" };
    case "text":
      return { kind: "textQuestion", fieldId: id };
    case "chronology": {
      const answered = content.chronology?.steps.length ?? 0;
      if (answered === 0 && content.storySteps?.checked === "offered") return { kind: "chronologyCheck" };
      const step = nextCoreStep(chosenHazardType(content.states) as HazardTypeId, answered);
      return step === null ? { kind: "chronologyReview" } : { kind: "chronologyStep", step };
    }
    default: {
      // A follow-up count is asked alone; the other counts of its group, the candidates, share one form.
      const fieldIds = field.parent
        ? [id]
        : candidates.filter((other) => !other.parent).map((other) => other.id as FieldId);
      return { kind: "numberForm", groupId: field.group, fieldIds };
    }
  }
}

// After "Ada korban? Ya" an emergency asks who is still trapped and who needs medical help (K98).
const RESCUE: readonly FieldId[] = ["trapped", "medicalHelp"];

// An emergency asks only what happened and whether anyone is hurt, then for photos (K68).
function emergencyQuestion(content: DraftContent, victims: VictimAnswer | null): Question {
  const { overlay } = content;
  const reopened = overlay?.kind === "edit" && !overlay.done.includes("hazardType");
  if (reopened || content.states.hazardType === undefined) return { kind: "choice", fieldId: "hazardType" };
  if (victims === null) return { kind: "emergencyVictims" };
  const forHazard = fieldsForHazard(chosenHazardType(content.states));
  const rescue = RESCUE.find(
    (id) => victims === "yes" && content.states[id] === undefined && forHazard.some((field) => field.id === id),
  );
  if (rescue) return { kind: "choice", fieldId: rescue };
  return content.photosDone ? { kind: "summary" } : { kind: "photos" };
}

// News for a sent report asks only the group picked and what the news opens; what the report is
// about is never asked again.
function followUpQuestion(content: DraftContent, { base }: FollowUpOf): Question {
  const { overlay, states } = content;
  const fields = applicableFields(states).filter(
    (field) => askable(content)(field) && !isLocked(base, field.id as FieldId),
  );
  if (overlay?.kind === "edit") {
    const open = fields.filter(
      (field) => field.group === overlay.groupId && !overlay.done.includes(field.id as FieldId),
    );
    if (open[0]) return questionFor(open[0], open, content);
  }
  // A one-tap emergency holds no kind of disaster. News that names one asks for it: what is told of that kind alone,
  // as how deep the water is, would not be sent without.
  if (content.guesses.length > 0 && chosenHazardType(states) === null) return { kind: "choice", fieldId: "hazardType" };
  // News that the missing are found takes back the Ya told of them.
  if (base.victims !== undefined && states.victims === undefined) return { kind: "choice", fieldId: "victims" };
  const ids = openedBy(base, states);
  const opened = fields.filter((field) => ids.includes(field.id as FieldId));
  if (opened[0]) return questionFor(opened[0], opened, content);
  return content.photosDone ? { kind: "summary" } : { kind: "photos" };
}

// What the reporter is asked next. Code decides this from the field table alone: every field of the
// reporter's never asked, in table order, then the photos and the summary. Nothing is asked twice.
export function nextQuestion(content: DraftContent): Question {
  if (content.overlay?.kind === "cancelConfirm") return { kind: "cancelConfirm" };
  if (content.followUp) return followUpQuestion(content, content.followUp);
  if (content.states.place === undefined) return content.placeReading ? { kind: "placeConfirm" } : { kind: "place" };
  if (content.emergency) return emergencyQuestion(content, content.emergency.victims);
  if (content.states.neighbourhood === undefined) return { kind: "neighbourhood" };
  if (content.sameEvent && !content.sameEvent.answered) return { kind: "sameEvent" };
  if (content.quakes?.answer === null && chosenHazardType(content.states) === "earthquake")
    return { kind: "quakePick" };
  // The place and RT/RW are answered by now.
  const unasked = reporterFields(content.states).filter((field) => content.states[field.id as FieldId] === undefined);
  if (content.overlay?.kind === "edit") {
    const { groupId, done } = content.overlay;
    const open = applicableFields(content.states)
      .filter(isAsked)
      .filter(askable(content))
      .filter((field) => field.group === groupId && !done.includes(field.id as FieldId));
    if (open[0]) return questionFor(open[0], open, content);
  }
  // After "Ubah" the reporter returns to the summary, unless the change opened a new field or photos are to be added.
  if (unasked[0]) return questionFor(unasked[0], unasked, content);
  return content.photosDone ? { kind: "summary" } : { kind: "photos" };
}

// The stored state a question belongs to.
export function stateFor(question: Question, current: DraftState): DraftState {
  if (question.kind === "place" || question.kind === "neighbourhood" || question.kind === "photos")
    return question.kind;
  if (question.kind === "placeConfirm") return "place_confirm";
  if (question.kind === "cancelConfirm") return current;
  if (question.kind === "chronologyStep" || question.kind === "chronologyCheck" || question.kind === "chronologyReview")
    return "guided_chronology";
  return question.kind === "summary" ? "summary" : "asking";
}
