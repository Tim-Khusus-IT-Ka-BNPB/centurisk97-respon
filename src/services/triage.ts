import { pointOf } from "../adapters/postgres/backing";
import type { PhotoRecord } from "../adapters/postgres/photos";
import { subjectStruck } from "../adapters/postgres/strikes";
import { otherReporters, reporterLines, senderHistory } from "../adapters/postgres/triage";
import { type Alarm, alarmOf } from "../domain/alarm";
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

// A report is lowered when its device or account misused the chat this week.
const STRUCK_WITHIN_MS = 7 * DAY_MS;

export type SentTriage = { readonly triage: Triage; readonly alarm: Alarm | null };

// How sure the desk can be of a report being sent: what respon knows, and what data-processor's AI and data say of
// it. And whether it rings.
export async function triageOnSend(bindings: ServiceBindings, sending: Sending): Promise<SentTriage> {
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
  const signals: TriageSignals = {
    lifeAtRisk: lifeAtRiskOf(sending.states, sending.emergency, sending.lifeHeard),
    lifeHeard: sending.lifeHeard,
    place: placeSignal(sending.states, sending.photos),
    livePhotos: livePhotoCount(sending.photos),
    otherReporters: others,
    history,
    completePercent: completePercent(sending.states),
    struck,
  };
  const answer = await bindings.signals.check(
    reportQuestion({
      hazardType: String(chosenHazardType(sending.states)),
      states: sending.states,
      districtCode: sending.villageCode.slice(0, 8),
      point: await pointOf(bindings.db, sending.states, sending.villageCode),
      sentMs: nowMs,
      base: ownScore(signals).base,
      words: triageInput(sending.states, words, nowMs),
    }),
  );
  const checked = answer && { ...answer, state: answer.backing.state };
  return {
    triage: triage(signals, checked),
    // An emergency rings by itself.
    alarm: sending.emergency ? null : alarmOf(sending.states, signals, answer?.judgement ?? null),
  };
}
