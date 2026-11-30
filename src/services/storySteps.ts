import type { DraftRecord } from "../adapters/postgres/drafts";
import { claimModelCall } from "../adapters/postgres/limits";
import { copy } from "../copy";
import { type StoryPick, storyStepsRequest, TOLD_READ, validateStorySteps } from "../domain/chronology/fromStory";
import { chosenHazardType } from "../domain/fields/applicable";
import type { HazardTypeId } from "../domain/hazards";
import { LIMITS } from "../domain/limits";
import { ticketDay } from "../domain/ticketNumber";
import { currentQuestion, type TurnDraft } from "../domain/turn/engine";
import { chronologyFromStory } from "../domain/turn/forms";
import { stateFor } from "../domain/turn/next";
import type { ServiceBindings } from "./bindings";
import { MODEL_DEADLINE_MS, withinDeadline } from "./extract";
import { phraseOf } from "./summary";

async function readSteps(
  bindings: ServiceBindings,
  draft: DraftRecord,
  after: TurnDraft,
  told: readonly string[],
): Promise<readonly (StoryPick | null)[]> {
  if (bindings.settings.model.mode === "off" || after.templatesOnly) return [];
  const caps = { draft: LIMITS["model.draft"].max, day: LIMITS["model.day"].max };
  if (!(await claimModelCall(bindings.db, draft.id, draft.numberKey, ticketDay(bindings.clock.now()), caps))) return [];
  const hazardType = chosenHazardType(after.content.states) as HazardTypeId;
  const recent = told.slice(-TOLD_READ);
  const request = storyStepsRequest(recent, hazardType, (key) => copy.text(key));
  const signal = AbortSignal.timeout(MODEL_DEADLINE_MS);
  const output = await withinDeadline(bindings.model.extract(request, signal), MODEL_DEADLINE_MS);
  return validateStorySteps(output, recent, hazardType);
}

// Values the reporter's words gave, besides the steps.
const toldValues = (draft: TurnDraft) =>
  Object.values(draft.content.states).some((state) => state && "origin" in state && state.origin === "quote");

// As the guided steps start, a reporter who told the event is asked none of them. What their words
// answer is read, once: the model names steps and answers with the words that say them, and code
// keeps only what those words hold. Anything read is shown on "Dari cerita Anda" to take; with
// nothing read the story is kept as the chronology at once. The steps are reached only by a tap (a
// subtype, a report joined, a group reopened), so this turn has not asked the model yet.
export async function withStorySteps(
  bindings: ServiceBindings,
  draft: DraftRecord,
  after: TurnDraft,
): Promise<TurnDraft> {
  const { content } = after;
  if (content.storySteps !== undefined) return after;
  const question = currentQuestion(after);
  if (question.kind !== "chronologyStep" || (content.chronology?.steps.length ?? 0) > 0) return after;
  const told = content.told ?? [];
  if (told.length === 0) return { ...after, content: { ...content, storySteps: null } };
  const picks = await readSteps(bindings, draft, after, told);
  const offered = picks.some((pick) => pick !== null) || toldValues(after);
  const next = offered
    ? { ...content, storySteps: { picks, checked: "offered" as const } }
    : chronologyFromStory({ ...content, storySteps: null }, phraseOf);
  const settled = { ...after, content: next };
  return { ...settled, state: stateFor(currentQuestion(settled), after.state) };
}
