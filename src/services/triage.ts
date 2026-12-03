import type { PhotoRecord } from "../adapters/postgres/photos";
import { subjectStruck } from "../adapters/postgres/strikes";
import { otherReporters, reporterLines, senderHistory } from "../adapters/postgres/triage";
import type { FieldStates } from "../domain/fieldState";
import { chosenHazardType, completePercent } from "../domain/fields/applicable";
import { strikeSubject } from "../domain/strikes";
import { DAY_MS, HOUR_MS } from "../domain/time";
import { lifeAtRiskOf, livePhotoCount, type ModelJudgement, placeSignal, type Triage, triage } from "../domain/triage";
import { type TriageInput, triageInput, triageRequest, validateJudgement } from "../domain/triageRequest";
import type { ServiceBindings } from "./bindings";
import { MODEL_DEADLINE_MS, withinDeadline } from "./extract";

type Sending = {
  readonly draftId: string;
  readonly numberKey: string;
  readonly ownerSlot: string;
  readonly villageCode: string;
  readonly states: FieldStates;
  readonly emergency: boolean;
  // The AI heard someone in danger in the reporter's words.
  readonly lifeHeard: boolean;
  readonly photos: readonly PhotoRecord[];
};

async function judgement(bindings: ServiceBindings, input: TriageInput): Promise<ModelJudgement | null> {
  if (bindings.settings.model.mode === "off") return null;
  const signal = AbortSignal.timeout(MODEL_DEADLINE_MS);
  return validateJudgement(
    await withinDeadline(bindings.model.extract(triageRequest(input), signal), MODEL_DEADLINE_MS),
  );
}

// A report is lowered when its device or account misused the chat this week.
const STRUCK_WITHIN_MS = 7 * DAY_MS;

// How sure the desk can be of a report being sent: code reads the signals, the model reads the words.
export async function triageOnSend(bindings: ServiceBindings, sending: Sending): Promise<Triage> {
  const nowMs = bindings.clock.now();
  const sender = strikeSubject(sending);
  const [others, history, words] = await Promise.all([
    otherReporters(bindings.db, {
      hazardType: String(chosenHazardType(sending.states)),
      districtCode: sending.villageCode.slice(0, 8),
      sender,
      since: new Date(nowMs - 24 * HOUR_MS),
    }),
    senderHistory(bindings.db, sender),
    reporterLines(bindings.db, sending.draftId, sending.emergency || tellsAStory(sending.states)),
  ]);
  const struck = await subjectStruck(bindings.db, sender, new Date(nowMs - STRUCK_WITHIN_MS), new Date(nowMs));
  return triage({
    lifeAtRisk: lifeAtRiskOf(sending.states, sending.emergency),
    place: placeSignal(sending.states, sending.photos),
    livePhotos: livePhotoCount(sending.photos),
    otherReporters: others,
    history,
    completePercent: completePercent(sending.states),
    struck,
    model: await judgement(bindings, triageInput(sending.states, words, nowMs)),
  });
}
