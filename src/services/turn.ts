import {
  addMessages,
  DRAFT_LIFE_MS,
  type DraftRecord,
  endDraft,
  expireDraft,
  loadDraft,
  type NewMessage,
  type StoredReply,
  storedReply,
  storeReply,
  type TranscriptRow,
  touchDraft,
  transcript,
  transcriptRows,
  truncateTranscript,
  updateDraft,
} from "../adapters/postgres/drafts";
import { draftPhotos, type PhotoRecord } from "../adapters/postgres/photos";
import { activeVillage, villageCentre } from "../adapters/postgres/places";
import { makeEmergency } from "../adapters/postgres/reporters";
import { type ReportRecord, referenceFile, reportByDraft } from "../adapters/postgres/reports";
import type { Seen } from "../adapters/postgres/strikes";
import { draftVideos } from "../adapters/postgres/videos";
import type { DraftBody } from "../contract/draft";
import { isFinal } from "../domain/draftStates";
import { checkFacilityFile } from "../domain/facilities";
import type { PlaceValue } from "../domain/fieldState";
import { chosenHazardType } from "../domain/fields/applicable";
import type { FieldId, GroupId } from "../domain/fields/catalogue";
import { saysHurt } from "../domain/hurt";
import type { FieldError, ReporterRole } from "../domain/identityForm";
import { LENGTHS, LIMITS, type SendLimitId } from "../domain/limits";
import { maskText } from "../domain/masking";
import { nearestFacilities } from "../domain/nearFacilities";
import { ownsDraft } from "../domain/ownership";
import { placeTries } from "../domain/placeText";
import { strikeReason } from "../domain/strikes";
import { tidy, visible } from "../domain/text";
import { topicGate } from "../domain/topicGate";
import {
  changedNothing,
  leftOpen,
  newlyChosenHazard,
  notedFacts,
  typedWords,
  withTranslation,
} from "../domain/turn/acknowledge";
import type { DraftContent, PlaceReading, Question } from "../domain/turn/content";
import {
  currentQuestion,
  type DraftSnapshot,
  runTurn,
  type TurnDraft,
  type TurnInput,
  type TurnOutcome,
} from "../domain/turn/engine";
import { classifyFreeText, isChatter, isRemark, wishesPhoto } from "../domain/turn/freeText";
import { nextQuestion } from "../domain/turn/next";
import { atomically, changedOne, inTurn, type Query, run, sql } from "../platform/database";
import type { Principal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { cardFor } from "./cards";
import { at, draftView, draftZone, LIFE_LINE, type Notice, noticesOnRead, type SentTicket } from "./draftView";
import { answerLine, extractFrom } from "./extract";
import { checkLimits, type LimitCheck, type LimitRefusal, sendLimitOf, sendOpensAt } from "./limits";
import { type ModelBudget, turnBudget } from "./modelCall";
import { locatePlace, searchPlaces } from "./places";
import { decidedInWords, pressedInWords, reopenedInWords } from "./pressed";
import { withQuakes } from "./quakes";
import { withSameEvent } from "./sameEvent";
import { withStorySteps } from "./storySteps";
import { chatBlockedUntil, strike } from "./strikes";
import { phraseOf, summaryGroups } from "./summary";
import { myReports, trackingOf, trackingToken } from "./tracking";

export type TurnRequest = {
  readonly revision: number;
  readonly turnKey: string;
  readonly kind: "answer" | "freeText" | "locate" | "back" | "editGroup" | "cancel" | "confirm" | "dismiss";
  readonly cardId: string | null;
  readonly optionIds: readonly string[];
  readonly values: Readonly<Record<string, string>>;
  readonly text: string;
  readonly groupId: GroupId | "photos" | null;
  readonly villageCode: string | null;
};

export type Answer =
  | { readonly kind: "ok"; readonly status: number; readonly body: unknown }
  | { readonly kind: "notFound" }
  | { readonly kind: "expired" }
  | { readonly kind: "keyReused"; readonly draft: DraftBody }
  | { readonly kind: "changed"; readonly draft: DraftBody }
  | {
      readonly kind: "invalid";
      readonly code: string;
      readonly errors: readonly FieldError[];
      readonly draft: DraftBody;
    }
  | { readonly kind: "limit"; readonly refusal: LimitRefusal; readonly draft: DraftBody };

export type Owned =
  | { readonly kind: "owned"; readonly draft: DraftRecord }
  | { readonly kind: "notFound" }
  | { readonly kind: "expired" };

// Loads a draft for its owner. A draft past 24 hours since the reporter last acted is emptied
// here, in this request, and its owner is told it expired; anyone else is told it does not exist.
export async function ownedDraft(bindings: ServiceBindings, principal: Principal, draftId: string): Promise<Owned> {
  const draft = await loadDraft(bindings.db, draftId);
  if (!draft || !ownsDraft(principal, draft)) return { kind: "notFound" };
  const nowMs = bindings.clock.now();
  // News that expired leaves its report as it was, so its owner is led back there, not told it is gone.
  if (draft.state === "expired") return draft.followUpOf === null ? { kind: "expired" } : { kind: "owned", draft };
  if (!isFinal(draft.state) && nowMs > draft.lastActedAt.getTime() + DRAFT_LIFE_MS) {
    await expireDraft(bindings.db, draft, new Date(nowMs));
    // Read again: it is expired now, unless a tap landed first and keeps it.
    return ownedDraft(bindings, principal, draftId);
  }
  return { kind: "owned", draft };
}

// The numbers near a sent report's point, or its village's centre; none when the file is not read.
async function nearestOf(bindings: ServiceBindings, report: ReportRecord) {
  const place = (report.states.place as { readonly value: PlaceValue }).value;
  const point = place.point ?? (await villageCentre(bindings.db, place.snapshotId, place.villageCode));
  const file = checkFacilityFile(await referenceFile(bindings.db, "facilityNumbers"));
  return file === null || point === null ? [] : nearestFacilities(file, point);
}

// What the sent card shows: the ticket, the thank-you name, the rating, the tracking link and view,
// and the numbers to call near the report.
async function sentDetails(bindings: ServiceBindings, draftId: string): Promise<SentTicket> {
  const report = (await reportByDraft(bindings.db, draftId)) as ReportRecord;
  return {
    nearest: await nearestOf(bindings, report),
    ticketNumber: report.ticketNumber,
    sentAt: report.sentAt,
    firstName: report.reporterName.split(" ")[0] as string,
    grave: saysHurt(summaryGroups(report.states).flatMap(({ rows }) => rows)),
    rating: report.rating,
    trackingToken: await trackingToken(bindings.settings.keyHmacSecret, report.id),
    tracking: await trackingOf(bindings, report),
  };
}

export async function viewOf(
  bindings: ServiceBindings,
  draft: DraftRecord,
  notices: readonly Notice[],
  turnKey: string | null,
  photos?: readonly PhotoRecord[],
): Promise<DraftBody> {
  const ticket = draft.state === "sent" && draft.followUpOf === null ? await sentDetails(bindings, draft.id) : null;
  const chatClosedUntilMs = isFinal(draft.state) ? null : await chatBlockedUntil(bindings, draft);
  return draftView({
    draft,
    transcript: await transcript(bindings.db, draft.id),
    notices,
    turnKey,
    nowMs: bindings.clock.now(),
    ticket,
    photos: photos ?? (await draftPhotos(bindings.db, draft.id)),
    videos: (await draftVideos(bindings.db, draft.id)).length,
    chatClosedUntilMs,
  });
}

// Told as a report is started or come back to, never first at its last step: its number has used up what it may send
// in 24 hours. News of a sent report is no report of its own.
async function sentEnough(bindings: ServiceBindings, draft: DraftRecord): Promise<Notice[]> {
  const opened = draft.pendingNotices === null || draft.revision === 0;
  if (!opened || draft.followUpOf !== null) return [];
  const told = (copyKey: string, limitId: SendLimitId, opensAt: number): Notice[] => [
    {
      kind: "limit",
      copyKey,
      params: { limit: LIMITS[limitId].max },
      retryAt: at(opensAt, draftZone(draft.villageCode)),
    },
  ];
  const full = await sendOpensAt(bindings, "send.urgent", draft);
  if (full !== null) return told("limit.send.full", "send.urgent", full);
  if (sendLimitOf(draft.content as DraftContent) === "send.urgent") return [];
  const opensAt = await sendOpensAt(bindings, "send.rolling", draft);
  return opensAt === null ? [] : told("limit.send.ahead", "send.rolling", opensAt);
}

// Opening a draft counts as acting on it, so its 24 hours start again. Every turn ends in a
// redirect, so the notices the turn raised are shown by this read, once.
export async function readDraft(bindings: ServiceBindings, principal: Principal, draftId: string): Promise<Answer> {
  const owned = await ownedDraft(bindings, principal, draftId);
  if (owned.kind !== "owned") return owned;
  if (isFinal(owned.draft.state))
    return { kind: "ok", status: 200, body: await viewOf(bindings, owned.draft, [], null) };
  const notices = [...noticesOnRead(owned.draft.pendingNotices), ...(await sentEnough(bindings, owned.draft))];
  await touchDraft(bindings.db, draftId, new Date(bindings.clock.now()));
  const draft = (await loadDraft(bindings.db, draftId)) as DraftRecord;
  return { kind: "ok", status: 200, body: await viewOf(bindings, draft, notices, null) };
}

// "Lapor darurat" gone on with in the report begun before: it is that emergency from here, its answers kept.
export async function goOnAsEmergency(
  bindings: ServiceBindings,
  principal: Principal,
  draftId: string,
): Promise<Answer> {
  const owned = await ownedDraft(bindings, principal, draftId);
  if (owned.kind !== "owned") return owned;
  await run(bindings.db, makeEmergency(draftId));
  return readDraft(bindings, principal, draftId);
}

// Every message counts against the number, the device and the address; a photo is a message.
export function messageLimits(
  principal: Principal,
  address: string,
  draft: Pick<DraftRecord, "numberKey" | "ownerSlot">,
): readonly LimitCheck[] {
  const numberSlot = { kind: "numberSlot", numberKey: draft.numberKey, ownerSlot: draft.ownerSlot } as const;
  return [
    ["message.minute", numberSlot],
    ["message.hour", numberSlot],
    ["message.day", numberSlot],
    ...(principal.kind === "device"
      ? ([["device.messageHour", { kind: "device", deviceId: principal.deviceId }]] as const)
      : []),
    ["address.messages", { kind: "address", bucket: address }],
  ];
}

export const checkMessageLimits = (
  bindings: ServiceBindings,
  principal: Principal,
  address: string,
  draft: Pick<DraftRecord, "numberKey" | "ownerSlot">,
): Promise<LimitRefusal | null> => checkLimits(bindings, messageLimits(principal, address, draft));

// A turn key seen before: the stored reply for the same request. Another request under it is told the
// first one stands, with the draft as it is now, so the page moves on to the newest question.
export async function replayOf(
  stored: StoredReply,
  requestHash: string,
  view: () => Promise<DraftBody>,
): Promise<Answer> {
  return stored.requestHash === requestHash
    ? { kind: "ok", status: stored.status, body: stored.body }
    : { kind: "keyReused", draft: await view() };
}

function turnDraft(draft: DraftRecord): TurnDraft {
  return {
    state: draft.state,
    content: draft.content as DraftContent,
    asked: draft.asked,
    backStack: draft.backStack,
    offTopicCount: draft.offTopicCount,
    templatesOnly: draft.templatesOnly,
  };
}

function noticesOf(outcome: Extract<TurnOutcome, { kind: "next" }>, extraLife: boolean): Notice[] {
  const notices: Notice[] = [];
  let life = extraLife;
  for (const notice of outcome.notices) {
    if (notice.kind === "lifeLine") life = true;
    else
      notices.push({
        kind: notice.kind,
        copyKey: notice.copyKey,
        params: "params" in notice ? { ...notice.params } : {},
        retryAt: null,
      });
  }
  return life ? [LIFE_LINE, ...notices] : notices;
}

// A text typed on a card in another language, and how it reads in Indonesian.
type Typed = { readonly fieldId: FieldId | null; readonly indonesian: string };

type Prepared =
  | { readonly input: TurnInput; readonly messages: NewMessage[]; readonly typed?: Typed | null }
  | { readonly errors: FieldError[] };

// A reading the page took: coordinates and accuracy as numbers, accuracy never negative.
function readingOf(values: Readonly<Record<string, string>>) {
  // An empty box is no number, not 0.
  const [lat, lon, accuracyM] = ["lat", "lon", "accuracy"].map((name) => Number(values[name]?.trim() || Number.NaN));
  const point = { lat: lat as number, lon: lon as number };
  const valid = [lat, lon, accuracyM].every((value) => Number.isFinite(value)) && (accuracyM as number) >= 0;
  return valid ? { ...point, accuracyM: accuracyM as number } : null;
}

// The village picked from the nearby list, which carries the reading it came from.
function nearbyVillage(content: DraftContent, code: string | null) {
  const reading = content.placeReading as PlaceReading | null | undefined;
  return reading?.nearby.find((one) => one.village.villageCode === code)?.village ?? null;
}

// A line the reporter typed always keeps a language, since that is how the SI's reading tells it from a tapped
// label: this one when no model said which, because it was down, slow or off.
const UNKNOWN_LANGUAGE = "und";

// Words typed on a card are read for their Indonesian only, whatever the page's language, so the
// desk reads every report in Indonesian: the card's own answer decides the values. Words code refuses,
// or typed while the chat is closed, reach no model and keep no language.
async function typedTranslation(
  bindings: ServiceBindings,
  draft: DraftRecord,
  question: Question,
  values: Readonly<Record<string, string>>,
  budget: ModelBudget,
): Promise<{ readonly language: string; readonly indonesian: string | null } | null> {
  const typed = typedWords(question, values);
  if (typed === null || typed.length > LENGTHS.message.max) return null;
  if (topicGate(typed) !== null || (await chatBlockedUntil(bindings, draft)) !== null) return null;
  const reporter = { name: draft.name, number: draft.number };
  const message = maskText(typed, reporter);
  const read = await extractFrom(bindings, draft, draft.content as DraftContent, message, draft.templatesOnly, budget);
  return { language: read.language ?? UNKNOWN_LANGUAGE, indonesian: read.indonesian };
}

async function prepare(
  bindings: ServiceBindings,
  principal: Principal,
  draft: DraftRecord,
  request: TurnRequest,
  question: Question,
  photos: readonly PhotoRecord[],
  videos: number,
  budget: ModelBudget,
): Promise<Prepared> {
  const reporter = { name: draft.name, number: draft.number };
  const content = draft.content as DraftContent;
  const card = cardFor(question, content, {
    cardId: "",
    nowMs: bindings.clock.now(),
    zone: draftZone(draft.villageCode),
    reporter: { name: "", role: "citizen" },
    completePercent: 0,
    asked: draft.asked,
    photos,
    videos,
  });
  if (request.kind === "freeText") {
    // Nothing written is no message: the box says so, and no bubble is drawn.
    if (tidy(request.text) === "")
      return { errors: [{ fieldId: "text", rule: "required", params: { label: "chat.box.label" } }] };
    // Its length is told before anything reads it.
    const kind = classifyFreeText(request.text);
    if (kind.kind === "tooLong")
      return { errors: [{ fieldId: "text", rule: "message.tooLong", params: { length: kind.length } }] };
    const decided = decidedInWords(card, request.text);
    if (decided) return { input: { kind: decided }, messages: [] };
    if (kind.kind === "back" || kind.kind === "cancel") return { input: { kind: kind.kind }, messages: [] };
    const pressed = pressedInWords(card, request.text);
    if (pressed)
      return prepare(
        bindings,
        principal,
        draft,
        { ...request, kind: "answer", ...pressed },
        question,
        photos,
        videos,
        budget,
      );
    // The reporter sees what they typed above the refusal, masked; it never reaches the model or the story.
    if (kind.kind === "refused")
      return {
        input: { kind: "refused", topic: kind.topic },
        messages: [{ speaker: "reporter", textMasked: maskText(visible(request.text), reporter) }],
      };
    // At the review a photo wish alone opens the photo card; anywhere else, and with more in it, it is read as the
    // story. "Ubah korban" opens that part there, as its own "Ubah" does.
    const reopened =
      kind.kind === "photos" && question.kind === "summary" ? "photos" : reopenedInWords(card, request.text);
    if (reopened)
      return {
        input: { kind: "editGroup", groupId: reopened as GroupId | "photos" },
        messages: [{ speaker: "reporter", textMasked: maskText(visible(request.text), reporter) }],
      };
    if (kind.kind === "status") {
      const reports = await myReports(bindings, principal);
      return {
        input: { kind: "status", tickets: reports.map((report) => report.ticketNumber) },
        messages: [{ speaker: "reporter", textMasked: maskText(visible(request.text), reporter) }],
      };
    }
    const message = maskText(visible(request.text), reporter);
    if (isChatter(question, message))
      return { input: { kind: "chatter" }, messages: [{ speaker: "reporter", textMasked: message }] };
    // Words code keeps from the model come here only with someone in danger in them: code reads those.
    const byCode = draft.templatesOnly || isRemark(message) || topicGate(message) !== null;
    const extraction = await extractFrom(bindings, draft, content, message, byCode, budget);
    const messages: NewMessage[] = [
      {
        speaker: "reporter",
        textMasked: message,
        language: extraction.language ?? UNKNOWN_LANGUAGE,
        indonesian: extraction.indonesian,
      },
    ];
    if (extraction.reply && extraction.reply !== "none" && extraction.topic === "disaster")
      messages.push({ speaker: "assistant", copyKey: `reply.${extraction.reply}`, params: {}, cardKind: null });
    return { input: { kind: "story", message, extraction, wishesPhoto: wishesPhoto(message) }, messages };
  }
  if (request.kind === "locate") {
    const reading = readingOf(request.values);
    if (reading === null) return { errors: [{ fieldId: "location", rule: "location.invalid", params: {} }] };
    return { input: { kind: "located", result: await locatePlace(bindings, reading) }, messages: [] };
  }
  if (request.kind === "answer") {
    let village = null;
    if (question.kind === "place" && request.villageCode)
      village = await activeVillage(bindings.db, request.villageCode);
    if (question.kind === "placeConfirm") village = nearbyVillage(content, request.villageCode);
    // A video that came in after the card was drawn makes its "Tidak bisa mengirim foto" the "Lanjut" it now is.
    const optionIds = request.optionIds.map((id) => (id === "cannotSend" && videos > 0 ? "continue" : id));
    // A place taken shows as the village's name, whether picked, read from GPS or confirmed.
    const confirmed =
      question.kind === "placeConfirm" && request.optionIds[0] === "confirm"
        ? (content.placeReading as PlaceReading).village
        : null;
    const named = village ?? confirmed;
    const line = named ? { textMasked: named.villageName } : answerLine(card, optionIds, request.values, reporter);
    const translated = await typedTranslation(bindings, draft, question, request.values, budget);
    return {
      input: { kind: "answer", answer: { optionIds, values: request.values }, village },
      messages: line.textMasked === "" ? [] : [{ speaker: "reporter", ...line, ...translated }],
      typed:
        translated === null || translated.indonesian === null
          ? null
          : { fieldId: question.kind === "textQuestion" ? question.fieldId : null, indonesian: translated.indonesian },
    };
  }
  if (request.kind === "editGroup")
    return { input: { kind: "editGroup", groupId: request.groupId as GroupId | "photos" }, messages: [] };
  return { input: { kind: request.kind }, messages: [] };
}

// The turns this process is taking, by draft and turn key. A second send of one key (a double tap, a
// retry while the first still runs) waits for the first, then replays its answer or is told the first
// one stands: the limits and the model are passed once. With more than one process it is today's race,
// still recorded once.
const inFlight = new Map<string, Promise<unknown>>();

export async function takeTurn(...args: Parameters<typeof takeOneTurn>): Promise<Answer> {
  const [, , , , draftId, typed] = args;
  const key = `${draftId} ${typed.turnKey}`;
  const running = inFlight.get(key);
  if (running) {
    // However the first one ends, the second then runs and finds its answer stored, or not.
    await Promise.allSettled([running]);
    return takeOneTurn(...args);
  }
  const turn = takeOneTurn(...args);
  inFlight.set(key, turn);
  try {
    return await turn;
  } finally {
    inFlight.delete(key);
  }
}

// One turn: replay by turn key, the message limits, the stale check, then code decides the next
// card. The model runs before anything is written; the write holds only at the revision it was decided on.
async function takeOneTurn(
  bindings: ServiceBindings,
  principal: Principal,
  address: string,
  seen: Seen,
  draftId: string,
  typed: TurnRequest,
  requestHash: string,
): Promise<Answer> {
  // What a reader cannot see is no answer: hidden characters go from every box before anything reads it.
  const values = Object.fromEntries(Object.entries(typed.values).map(([name, value]) => [name, visible(value)]));
  const request = { ...typed, values };
  const owned = await ownedDraft(bindings, principal, draftId);
  if (owned.kind !== "owned") return owned;
  const { draft } = owned;
  const stored = await storedReply(bindings.db, draft.id, request.turnKey);
  if (stored) return replayOf(stored, requestHash, () => viewOf(bindings, draft, [], request.turnKey));
  if (isFinal(draft.state))
    return { kind: "ok", status: 200, body: await viewOf(bindings, draft, [], request.turnKey) };
  const refusal =
    (await checkMessageLimits(bindings, principal, address, draft)) ?? (await chatRefusal(bindings, draft, request));
  if (refusal) return { kind: "limit", refusal, draft: await viewOf(bindings, draft, [LIFE_LINE], request.turnKey) };
  const changed = async () => ({ kind: "changed" as const, draft: await viewOf(bindings, draft, [], request.turnKey) });
  if (request.revision !== draft.revision) return changed();
  if (request.kind === "answer" && request.cardId !== `c-${draft.revision}`) return changed();
  const before = turnDraft(draft);
  const question = currentQuestion(before);
  const photos = await draftPhotos(bindings.db, draft.id);
  const videos = (await draftVideos(bindings.db, draft.id)).length;
  // The model's time for this turn, shared by every call it makes.
  const budget = turnBudget(bindings.clock.now());
  const prepared = await prepare(bindings, principal, draft, request, question, photos, videos, budget);
  if ("errors" in prepared)
    return {
      kind: "invalid",
      code: "request.invalidFields",
      errors: prepared.errors,
      draft: await viewOf(bindings, draft, [], request.turnKey),
    };
  const nowMs = bindings.clock.now();
  const context = {
    nowMs,
    // Opening a draft counts as acting on it, and so does every turn that drew its card.
    drawnMs: draft.lastActedAt.getTime(),
    zone: draftZone(draft.villageCode),
    reporter: { name: draft.name, number: draft.number },
    phraseOf,
    takenCount: photos.length + videos,
    typed: request.kind === "freeText",
  };
  const outcome = runTurn(before, prepared.input, context);
  if (outcome.kind === "stale") return changed();
  if (outcome.kind === "invalid")
    return {
      kind: "invalid",
      code: "request.invalidFields",
      errors: outcome.errors,
      draft: await viewOf(bindings, draft, [], request.turnKey),
    };
  if (outcome.kind === "backRefused")
    return {
      kind: "invalid",
      code: outcome.code,
      errors: [],
      draft: await viewOf(bindings, draft, [], request.turnKey),
    };
  const reason = outcome.kind === "next" ? strikeReason(prepared.input, outcome.notices) : null;
  const struck = reason === null ? null : await strike(bindings, draft, reason, reporterWords(prepared.messages), seen);
  const offered =
    outcome.kind === "next"
      ? {
          ...outcome,
          notices: struck?.notice ? [...outcome.notices, struck.notice] : outcome.notices,
          draft: await withStorySteps(
            bindings,
            draft,
            await withQuakes(
              bindings,
              await withSameEvent(bindings, before, translatedDraft(outcome.draft, prepared.typed)),
            ),
            budget,
          ),
        }
      : outcome;
  const lines =
    offered.kind === "next"
      ? [
          ...prepared.messages,
          ...acknowledgement(before, offered, prepared.input, await namedPlace(bindings, offered, prepared.input)),
        ]
      : prepared.messages;
  const chatClosedUntilMs = struck?.blockedUntilMs ?? (await chatBlockedUntil(bindings, draft));
  return commit(bindings, draft, request, requestHash, offered, lines, photos, videos, {
    writes: struck?.writes ?? [],
    chatClosedUntilMs,
  });
}

// Words typed to Sigap from a device or number its strikes (or an officer) kept from the chat are
// refused before they reach the model; commands and the cards' own answers still go through.
async function chatRefusal(
  bindings: ServiceBindings,
  draft: DraftRecord,
  request: TurnRequest,
): Promise<LimitRefusal | null> {
  if (request.kind !== "freeText" || !["story", "refused"].includes(classifyFreeText(request.text).kind)) return null;
  const until = await chatBlockedUntil(bindings, draft);
  return until === null ? null : { limitId: "chat.blocked", retryAtMs: until };
}

// The reporter's own line of a turn, masked: the words a strike keeps.
const reporterWords = (messages: readonly NewMessage[]): string =>
  (messages.find((message) => message.speaker === "reporter") as Extract<NewMessage, { speaker: "reporter" }>)
    .textMasked;

// A text answer typed on a card in another language keeps its Indonesian, for the desk.
function translatedDraft(next: TurnDraft, typed: Typed | null | undefined): TurnDraft {
  const fieldId = typed?.fieldId ?? null;
  if (fieldId === null) return next;
  const states = withTranslation(next.content.states, fieldId, (typed as Typed).indonesian);
  return { ...next, content: { ...next.content, states } };
}

type Named = { readonly place: string; readonly search: string };

// The place the reporter named, and what to search for it, when the place is asked next and the place
// data knows it, so the page can search it for them; null otherwise. Their own words first, read with
// their short names; then the official name the model read for them (Kota Kembang: Bandung), which the
// page asks about; then a name their words nearly spell, or places spelled close to them.
async function namedPlace(
  bindings: ServiceBindings,
  { question }: { readonly question: Question },
  input: TurnInput,
): Promise<Named | null> {
  if (input.kind !== "story" || question.kind !== "place") return null;
  const { place, placeSearch } = input.extraction;
  if (place === null) return null;
  const found = async (search: string) => {
    const answer = await searchPlaces(bindings, search, async () => null);
    return answer.kind === "ok" ? answer.value : null;
  };
  const near: Named[] = [];
  for (const tried of placeTries(place)) {
    const places = await found(tried);
    if (places === null || places.total === 0) continue;
    if (!places.similar && !places.suggestion?.listed) return { place: tried, search: tried };
    near.push({ place: tried, search: tried });
  }
  for (const tried of placeSearch === null ? [] : placeTries(placeSearch))
    if (((await found(tried))?.total ?? 0) > 0) return { place, search: tried };
  return near[0] ?? null;
}

// What Sigap says back before the next question: what it read from the reporter's words, the place
// they named, and the safety line of a hazard type chosen this turn; for words that changed nothing,
// that they go to the desk with the report; and for words that answered something else, or nothing, that the
// question stays.
function acknowledgement(
  before: TurnDraft,
  { draft: after, notices, question }: Pick<Extract<TurnOutcome, { kind: "next" }>, "draft" | "notices" | "question">,
  input: TurnInput,
  place: Named | null,
): NewMessage[] {
  const lines: NewMessage[] = [];
  const facts = input.kind === "story" ? notedFacts(before.content.states, after.content.states) : [];
  if (facts.length > 0)
    lines.push({
      speaker: "assistant",
      copyKey: "reply.noted",
      params: { facts: JSON.stringify(facts) },
      cardKind: null,
    });
  if (place !== null)
    lines.push({ speaker: "assistant", copyKey: "reply.notedPlace", params: { ...place }, cardKind: null });
  const hazard = newlyChosenHazard(before.content.states, after.content.states);
  if (hazard !== null) lines.push({ speaker: "assistant", copyKey: `safety.${hazard}`, params: {}, cardKind: null });
  const refused = notices.some((notice) => notice.kind === "refusal");
  if (
    input.kind === "story" &&
    place === null &&
    !refused &&
    changedNothing(before.content.states, after.content.states)
  )
    lines.push({ speaker: "assistant", copyKey: "reply.kept", params: {}, cardKind: null });
  const asked = { question: nextQuestion(before.content), states: before.content.states };
  if (
    (facts.length > 0 && leftOpen(asked, { question, states: after.content.states })) ||
    (input.kind === "chatter" && question.kind !== "summary")
  )
    lines.push({ speaker: "assistant", copyKey: "reply.stillOpen", params: {}, cardKind: null });
  return lines;
}

async function commit(
  bindings: ServiceBindings,
  draft: DraftRecord,
  request: TurnRequest,
  requestHash: string,
  outcome: Exclude<TurnOutcome, { kind: "stale" | "invalid" | "backRefused" }>,
  messages: NewMessage[],
  photos: readonly PhotoRecord[],
  videos: number,
  chat: { readonly writes: readonly Query[]; readonly chatClosedUntilMs: number | null },
): Promise<Answer> {
  const db = bindings.db;
  const at = new Date(bindings.clock.now());
  // A retry with the same key that landed while this one was decided loses the race below and replays.
  if (outcome.kind === "cancelled") {
    const ended = await atomically(db, [
      inTurn(draft.id),
      ...endDraft(draft.id, "cancelled", at, sql`revision = ${draft.revision}`),
    ]);
    if (ended === null) return lostRace(bindings, draft.id, request, requestHash);
    const fresh = (await loadDraft(db, draft.id)) as DraftRecord;
    return { kind: "ok", status: 200, body: await viewOf(bindings, fresh, [], request.turnKey) };
  }
  const history = await transcript(db, draft.id);
  const { draft: next, undoneAfter } = withHistoryMarks(history, draft, outcome.draft);
  const village = next.content.states.place;
  const villageCode = village?.state === "value" ? (village.value as { villageCode: string }).villageCode : null;
  const notices = noticesOf(outcome, false);
  const lines: NewMessage[] = [];
  if (undoneAfter === null) {
    lines.push(...messages);
    for (const notice of notices)
      if (notice.kind === "refusal")
        lines.push({ speaker: "assistant", copyKey: notice.copyKey, params: notice.params, cardKind: null });
    const card = cardFor(currentQuestion(next), next.content, {
      cardId: "",
      nowMs: at.getTime(),
      zone: draftZone(villageCode),
      reporter: { name: draft.name as string, role: draft.role as ReporterRole },
      completePercent: 0,
      asked: next.asked,
      photos,
      videos,
    });
    lines.push({
      speaker: "assistant",
      copyKey: card.titleKey,
      promptKey: card.promptKey,
      params: card.params,
      cardKind: card.kind,
    });
  }
  const write = { ...next, villageCode, hazardType: chosenHazardType(next.content.states), pendingNotices: notices };
  // The reply is the draft as this write leaves it, so a retry with the same key answers the same.
  const body = draftView({
    draft: { ...draft, ...write, revision: draft.revision + 1, lastActedAt: at },
    transcript: undoneAfter === null ? [...history, ...transcriptRows(lines, at)] : history.slice(0, undoneAfter),
    notices,
    turnKey: request.turnKey,
    nowMs: bindings.clock.now(),
    ticket: null,
    photos,
    videos,
    chatClosedUntilMs: chat.chatClosedUntilMs,
  });
  const done = await atomically(db, [
    inTurn(draft.id),
    updateDraft(draft.id, draft.revision, write, at),
    changedOne,
    ...(undoneAfter === null ? addMessages(draft.id, lines, at) : [truncateTranscript(draft.id, undoneAfter)]),
    storeReply(draft.id, request.turnKey, { requestHash, status: 200, body }, at),
    ...chat.writes,
  ]);
  if (done === null) return lostRace(bindings, draft.id, request, requestHash);
  return { kind: "ok", status: 200, body };
}

// Another turn was written first: the same key replays its reply, any other turn is told the draft changed.
async function lostRace(
  bindings: ServiceBindings,
  draftId: string,
  request: TurnRequest,
  requestHash: string,
): Promise<Answer> {
  const again = await storedReply(bindings.db, draftId, request.turnKey);
  const fresh = (await loadDraft(bindings.db, draftId)) as DraftRecord;
  const view = () => viewOf(bindings, fresh, [], request.turnKey);
  if (again) return replayOf(again, requestHash, view);
  return { kind: "changed", draft: await view() };
}

// A step that can be undone remembers where the history stood before it; undoing it ("kembali")
// takes back the lines it wrote, so the history never holds a question left without its answer.
// History lines are numbered 1 to n, so where it stands is its length.
function withHistoryMarks(
  history: readonly TranscriptRow[],
  before: DraftRecord,
  next: TurnDraft,
): { readonly draft: TurnDraft; readonly undoneAfter: number | null } {
  // "Lanjutkan mengisi": the question whether to cancel goes with its card, or it would stand there as if it were done.
  const asked =
    (before.content as DraftContent).overlay?.kind === "cancelConfirm" && history.at(-1)?.card_kind === "confirm";
  // Where the history stood under it, which words typed at it go back to as well.
  const stood = history.length - (asked ? 1 : 0);
  if (asked && next.content.overlay === null) return { draft: next, undoneAfter: stood };
  const previous = before.backStack.at(-1);
  if (next.backStack.length < before.backStack.length)
    // A step stored before the history was marked keeps its lines.
    return { draft: next, undoneAfter: (previous as DraftSnapshot).transcriptSeq ?? null };
  const pushed = next.backStack.at(-1);
  if (pushed === undefined || pushed === previous) return { draft: next, undoneAfter: null };
  const marked = { ...pushed, transcriptSeq: stood };
  return { draft: { ...next, backStack: [...next.backStack.slice(0, -1), marked] }, undoneAfter: null };
}
