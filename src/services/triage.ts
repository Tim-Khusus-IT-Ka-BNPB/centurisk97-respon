import { pointOf } from "../adapters/postgres/backing";
import type { PhotoRecord } from "../adapters/postgres/photos";
import { subjectStruck } from "../adapters/postgres/strikes";
import { otherReporters, reporterLines, senderHistory } from "../adapters/postgres/triage";
import { type Alarm, alarmOf } from "../domain/alarm";
import type { FieldStates } from "../domain/fieldState";
import { chosenHazardType, completePercent } from "../domain/fields/applicable";
import { evidenceOf, type Leveled, leveled, type Reading, settle } from "../domain/level";
import { strikeSubject } from "../domain/strikes";
import { DAY_MS, HOUR_MS } from "../domain/time";
import {
  lifeAtRiskOf,
  livePhotoCount,
  ownScore,
  placeSignal,
  type Triage,
  type TriageSignals,
  triage,
} from "../domain/triage";
import { tellsAStory, triageInput } from "../domain/triageRequest";
import { hmacKey } from "../platform/keys";
import type { ServiceBindings } from "./bindings";
import { photosBack } from "./photoBacking";
import { reportQuestion } from "./reportQuestion";

type Sending = {
  readonly draftId: string;
  readonly numberKey: string;
  readonly ownerSlot: string;
  readonly network: string;
  readonly villageCode: string;
  readonly states: FieldStates;
  readonly emergency: boolean;
  // The AI heard someone in danger in the reporter's words.
  readonly lifeHeard: boolean;
  readonly photos: readonly PhotoRecord[];
};

// The network a report is sent from, as kept with it: hashed with its hazard and district, so that it tells one sender
// from another there and nothing else.
export const networkOf = (
  { settings }: ServiceBindings,
  address: string,
  report: { readonly hazardType: string; readonly villageCode: string },
): Promise<string> =>
  hmacKey(settings.keyHmacSecret, "network", `${report.hazardType}:${report.villageCode.slice(0, 8)}:${address}`);

// A report is lowered when its device or account misused the chat this week.
const STRUCK_WITHIN_MS = 7 * DAY_MS;

export type SentTriage = {
  readonly triage: Triage;
  readonly alarm: Alarm | null;
  // How far it is confirmed, kept beside the score until the desk goes by it (decision 0021).
  readonly level: Leveled;
  // The AI's reading of what its sender wrote, as it came; null when data-processor gave none, and when nothing
  // was written: only an answer about words is kept, so one that failed can be asked for again.
  readonly reading: { readonly model: string | null; readonly reading: Reading | null } | null;
};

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
      numberKey: sending.numberKey,
      network: sending.network,
      since: new Date(nowMs - 24 * HOUR_MS),
      until: new Date(nowMs),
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
  const sent = triage(signals, checked);
  const reading = answer?.reading;
  const behind = {
    otherPhones: others,
    freshPhoto: await photosBack(bindings, sending.photos, sending.states, nowMs),
    data: answer?.backing.state ?? null,
  };
  return {
    triage: sent,
    // An emergency rings by itself.
    alarm: sending.emergency ? null : alarmOf(sending.states, signals, reading ?? null),
    level: leveled(
      evidenceOf(sent.reasons, sending.states, settle(reading ?? null, null, words.written.length > 0), behind),
    ),
    reading:
      answer === null || reading === undefined || words.written.length === 0 ? null : { model: answer.model, reading },
  };
}
