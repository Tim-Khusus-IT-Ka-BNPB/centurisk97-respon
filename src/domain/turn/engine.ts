import { canMove, type DraftState } from "../draftStates";
import type { Extraction } from "../extraction";
import type { PlaceValue } from "../fieldState";
import type { GroupId } from "../fields/catalogue";
import { changesNews } from "../followUp";
import type { FieldError } from "../identityForm";
import { asksForHelpNow } from "../lifeWords";
import { BACK_STEPS } from "../limits";
import type { MaskedText } from "../masking";
import { OFF_TOPIC_LIMIT, type TopicVerdict } from "../topicGate";
import { riskTold } from "../triage";
import { versionChanges } from "../versions";
import { type AnswerContext, applyAnswer, type CardAnswer } from "./answer";
import type { AskedCounts, DraftContent, PlaceReading, Question } from "./content";
import { applyStory, hearsDanger } from "./freeText";
import { nextQuestion, stateFor } from "./next";

export type DraftSnapshot = {
  readonly state: DraftState;
  readonly content: DraftContent;
  readonly asked: AskedCounts;
  // The last history line before the step this snapshot undoes; kept by the service.
  readonly transcriptSeq?: number;
  // The step it undoes was a tap, with nothing typed in the chat nor in a box.
  readonly tapped?: true;
};

export type TurnDraft = DraftSnapshot & {
  readonly backStack: readonly DraftSnapshot[];
  readonly offTopicCount: number;
  readonly templatesOnly: boolean;
};

// What a GPS reading resolved to, decided by the service from the outlines.
export type LocateResult =
  | { readonly kind: "found"; readonly reading: Omit<PlaceReading, "showNearby"> }
  | { readonly kind: "outside" | "notFound" | "unavailable" };

export type TurnInput =
  | { readonly kind: "answer"; readonly answer: CardAnswer; readonly village: PlaceValue | null }
  // Words that wish to send a photo too open the photo card from the review once they are read.
  | {
      readonly kind: "story";
      readonly message: MaskedText;
      readonly extraction: Extraction;
      readonly wishesPhoto?: boolean;
    }
  // Words to Sigap himself, which tell the officers nothing.
  | { readonly kind: "chatter" }
  | { readonly kind: "located"; readonly result: LocateResult }
  // "cek status": the sent reports of this number on this device, newest first.
  | { readonly kind: "status"; readonly tickets: readonly string[] }
  | { readonly kind: "refused"; readonly topic: TopicVerdict }
  | { readonly kind: "back" }
  // A group of the summary, or the photos of news for a sent report.
  | { readonly kind: "editGroup"; readonly groupId: GroupId | "photos" }
  | { readonly kind: "cancel" }
  | { readonly kind: "confirm" }
  | { readonly kind: "dismiss" };

export type TurnNotice =
  | { readonly kind: "refusal"; readonly copyKey: string; readonly params?: Readonly<Record<string, string | number>> }
  | { readonly kind: "danger"; readonly copyKey: string }
  | { readonly kind: "lifeLine" };

export type TurnOutcome =
  | {
      readonly kind: "next";
      readonly draft: TurnDraft;
      readonly question: Question;
      readonly notices: readonly TurnNotice[];
    }
  | { readonly kind: "cancelled" }
  | { readonly kind: "invalid"; readonly errors: readonly FieldError[] }
  | { readonly kind: "backRefused"; readonly code: "draft.nothingToUndo" | "draft.backLimit" }
  | { readonly kind: "stale" };

export function currentQuestion(draft: DraftSnapshot): Question {
  return nextQuestion(draft.content);
}

// Moves the draft to the question code picks next. A danger warning shows once, under that question.
function settle(draft: TurnDraft, notices: TurnNotice[]): TurnOutcome {
  const question = nextQuestion(draft.content);
  const state = stateFor(question, draft.state);
  if (state !== draft.state && !canMove(draft.state, state)) throw new Error(`No move from ${draft.state} to ${state}`);
  if (draft.content.danger) notices.push({ kind: "danger", copyKey: draft.content.danger });
  if (question.kind === "summary") notices.push({ kind: "lifeLine" });
  return { kind: "next", draft: { ...draft, state, content: { ...draft.content, danger: null } }, question, notices };
}

// A step back never asks again whether to cancel: words typed at that question are undone at the one under it.
function remembered(draft: TurnDraft, content: DraftContent, isTap = false): TurnDraft {
  const { overlay } = draft.content;
  const before = overlay?.kind === "cancelConfirm" ? { ...draft.content, overlay: null } : draft.content;
  const { state, asked } = draft;
  const snapshot: DraftSnapshot = { state, content: before, asked, ...(isTap ? { tapped: true } : {}) };
  return { ...draft, content, backStack: [...draft.backStack, snapshot].slice(-BACK_STEPS) };
}

// Photos skipped earlier can still be added from the review.
const withPhotosAgain = (content: DraftContent): DraftContent => ({ ...content, photosDone: null });

// Something told that no step takes back any more. News starts from what the sent report holds, which it did not tell.
const hasAnswers = ({ states, chronology, followUp }: DraftContent) =>
  followUp
    ? versionChanges(followUp.base, states).length > 0
    : Object.keys(states).length > 0 || (chronology?.steps.length ?? 0) > 0;

// The overlay is closed only while it still asks something of its own. An "Ubah" whose questions are all answered
// shows what is there without it, so a step back undoes its last answer.
function goBack(draft: TurnDraft): TurnOutcome {
  const closed = { ...draft, content: { ...draft.content, overlay: null } };
  if (JSON.stringify(currentQuestion(closed)) !== JSON.stringify(currentQuestion(draft))) return settle(closed, []);
  const previous = draft.backStack.at(-1);
  if (!previous)
    return { kind: "backRefused", code: hasAnswers(draft.content) ? "draft.backLimit" : "draft.nothingToUndo" };
  return settle({ ...draft, ...previous, backStack: draft.backStack.slice(0, -1) }, []);
}

// Orders and requests for data count toward templates only, but not at the review: the reporter is finishing a report,
// not wandering off.
function refuse(draft: TurnDraft, topic: TopicVerdict, counts = true, beside: TurnNotice[] = []): TurnOutcome {
  const counted = counts && currentQuestion(draft).kind !== "summary";
  const offTopicCount = draft.offTopicCount + (counted ? 1 : 0);
  const notices: TurnNotice[] = [{ kind: "refusal", copyKey: `refusal.${topic}` }, ...beside];
  const templatesOnly = draft.templatesOnly || offTopicCount >= OFF_TOPIC_LIMIT;
  if (templatesOnly && !draft.templatesOnly) notices.push({ kind: "refusal", copyKey: "refusal.templatesOnly" });
  return settle({ ...draft, offTopicCount, templatesOnly, content: { ...draft.content, danger: null } }, notices);
}

// Once a typed message left a report ringing, no later one ends that, whatever it says: an officer does. News rings by
// what the sent report did not hold. But a typed "kembali" takes back a wrong tap as the button does: no word told of it.
function ringsOn({ content: before, backStack }: TurnDraft, input: TurnInput, outcome: TurnOutcome): TurnOutcome {
  const rings = ({ states }: DraftContent) => riskTold(before.followUp?.base ?? {}, states);
  if (outcome.kind !== "next") return outcome;
  const { draft } = outcome;
  const undoesTap = input.kind === "back" && backStack.at(-1)?.tapped === true;
  const isLeft = before.lifeHeard || (!undoesTap && rings(before) && !rings(draft.content));
  return isLeft ? { ...outcome, draft: { ...draft, content: { ...draft.content, lifeHeard: true } } } : outcome;
}

// One turn of the conversation, pure. The model's part arrives already checked as an extraction;
// everything about what comes next is decided here.
export function runTurn(draft: TurnDraft, input: TurnInput, context: AnswerContext): TurnOutcome {
  const outcome = take(draft, input, context);
  return context.typed || input.kind === "story" ? ringsOn(draft, input, outcome) : outcome;
}

function take(draft: TurnDraft, input: TurnInput, context: AnswerContext): TurnOutcome {
  const question = currentQuestion(draft);
  switch (input.kind) {
    case "back":
      return goBack(draft);
    case "cancel":
      return settle({ ...draft, content: { ...draft.content, overlay: { kind: "cancelConfirm" }, danger: null } }, []);
    case "confirm":
      return question.kind === "cancelConfirm" ? { kind: "cancelled" } : { kind: "stale" };
    case "dismiss":
      return question.kind === "cancelConfirm" ? goBack(draft) : { kind: "stale" };
    case "editGroup":
      if (question.kind !== "summary") return { kind: "stale" };
      if (input.groupId === "photos") return settle(remembered(draft, withPhotosAgain(draft.content)), []);
      return settle(
        { ...draft, content: { ...draft.content, overlay: { kind: "edit", groupId: input.groupId, done: [] } } },
        [],
      );
    case "refused":
      return refuse(draft, input.topic);
    case "chatter": {
      if (question.kind !== "summary") return settle(draft, []);
      // "Kirim" typed at the review sends nothing: its button does, once the news holds something.
      const { followUp, states } = draft.content;
      if (followUp && context.takenCount === 0 && !changesNews(followUp.base, followUp.base, states))
        return settle(draft, [{ kind: "refusal", copyKey: "error.followUp.nothingNew" }]);
      const [copyKey, button] = followUp
        ? ["reply.pressSendNews", "card.followUp.send"]
        : ["reply.pressSend", "card.summary.send"];
      return settle(draft, [{ kind: "refusal", copyKey, params: { button } }]);
    }
    case "status": {
      // Answered in the chat; the question on screen stays as it was.
      const copyKey = input.tickets.length > 0 ? "reply.status.list" : "reply.status.none";
      const params = { count: input.tickets.length, tickets: input.tickets.join(", ") };
      return settle(draft, [{ kind: "refusal", copyKey, params }]);
    }
    case "located": {
      // A reading is taken on the place card, or again from the nearby list.
      if (question.kind !== "place" && question.kind !== "placeConfirm") return { kind: "stale" };
      if (input.result.kind !== "found")
        return settle(draft, [{ kind: "refusal", copyKey: `refusal.place.${input.result.kind}` }]);
      const placeReading = { ...input.result.reading, showNearby: false };
      return settle(remembered(draft, { ...draft.content, placeReading }), []);
    }
    case "story": {
      // The model's label refuses a message only when no checked value of it survives, nor anyone in danger whom it
      // hears: code holds the flow.
      const kept = Object.keys(input.extraction.fields).length + input.extraction.hazardGuesses.length;
      const { topic } = input.extraction;
      const photos = question.kind === "summary" && input.wishesPhoto === true;
      // Attacked at home is no disaster, and 112 is still the number that helps.
      const help: TurnNotice[] = asksForHelpNow(input.message) ? [{ kind: "lifeLine" }] : [];
      if (topic !== "disaster" && kept === 0 && !hearsDanger(input.extraction)) {
        // A photo asked for in idle words is still a photo asked for.
        if (photos && topic === "offTopic") return settle(remembered(draft, withPhotosAgain(draft.content)), []);
        // Once a story has begun, a line that sounds like none is a piece of it: "anak saya tadi main di kali". Before
        // that, idle words are not counted: a danger told after three greetings must still be read.
        const isIdle = topic === "offTopic";
        if (!isIdle || (draft.content.told ?? []).length === 0)
          return refuse(draft, topic === "dataRequest" ? "dataRequest" : "offTopic", !isIdle, help);
      }
      const result = applyStory(question, draft.content, input.message, input.extraction, context);
      if (result.kind === "invalid") return result;
      // An answer the words changed brings 112 as the same answer tapped does.
      const risk = result.heard || riskTold(draft.content.states, result.content.states);
      // Someone in danger, told at "Batalkan laporan ini?", is a no to it.
      const told =
        question.kind === "cancelConfirm" && result.heard ? { ...result.content, overlay: null } : result.content;
      const content = photos ? withPhotosAgain(told) : told;
      return settle(remembered(draft, content), risk ? [{ kind: "lifeLine" }] : help);
    }
    default: {
      const result = applyAnswer(question, input.answer, draft.content, context, input.village);
      if (result.kind !== "applied") return result;
      // A tap that tells of a life at risk brings 112 at once, as words do. The guided steps carry warnings of their own.
      const risk = riskTold(draft.content.states, result.content.states);
      const isTap = !context.typed && Object.values(input.answer.values).every((typed) => typed.trim() === "");
      return settle(remembered(draft, result.content, isTap), risk ? [{ kind: "lifeLine" }] : []);
    }
  }
}
