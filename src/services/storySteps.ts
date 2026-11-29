import type { DraftRecord } from "../adapters/postgres/drafts";
import { claimModelCall } from "../adapters/postgres/limits";
import { copy } from "../copy";
import { type StoryPick, storyStepsRequest, validateStorySteps } from "../domain/chronology/fromStory";
import { chosenHazardType } from "../domain/fields/applicable";
import type { HazardTypeId } from "../domain/hazards";
import { LIMITS } from "../domain/limits";
import { ticketDay } from "../domain/ticketNumber";
import type { StorySteps } from "../domain/turn/content";
import { currentQuestion, type TurnDraft } from "../domain/turn/engine";
import type { ServiceBindings } from "./bindings";
import { MODEL_DEADLINE_MS, withinDeadline } from "./extract";

// Two steps or more answered in words earn a card to take them at once; one is only marked on its step.
const CHECK_FROM = 2;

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
  const request = storyStepsRequest(told, hazardType, (key) => copy.text(key));
  const signal = AbortSignal.timeout(MODEL_DEADLINE_MS);
  const output = await withinDeadline(bindings.model.extract(request, signal), MODEL_DEADLINE_MS);
  return validateStorySteps(output, told, hazardType);
}

// As the guided steps start, what the reporter's own words already answer is read, once: the model
// names steps and answers with the words that say them, and code keeps only what those words hold.
// A turn that already asked the model reads nothing, so it stays inside its time.
export async function withStorySteps(
  bindings: ServiceBindings,
  draft: DraftRecord,
  after: TurnDraft,
  modelAsked: boolean,
): Promise<TurnDraft> {
  const { content } = after;
  if (content.storySteps !== undefined) return after;
  const question = currentQuestion(after);
  if (question.kind !== "chronologyStep" || question.step !== 0) return after;
  const told = content.told ?? [];
  const picks = told.length === 0 || modelAsked ? [] : await readSteps(bindings, draft, after, told);
  const count = picks.filter((pick) => pick !== null).length;
  const storySteps: StorySteps | null =
    count === 0 ? null : { picks, checked: count >= CHECK_FROM ? "offered" : "review" };
  return { ...after, content: { ...content, storySteps } };
}
