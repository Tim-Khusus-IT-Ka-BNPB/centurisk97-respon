import { DRAFT_LIFE_MS, type DraftRecord, type TranscriptRow } from "../adapters/postgres/drafts";
import type { PhotoRecord } from "../adapters/postgres/photos";
import type { Card } from "../contract/card";
import type { AnswerPart, DraftBody } from "../contract/draft";
import type { Tracking } from "../contract/tracking";
import { isFinal } from "../domain/draftStates";
import { provinceZone, type Zone } from "../domain/eventTime";
import { completePercent } from "../domain/fields/applicable";
import type { ReporterRole } from "../domain/identityForm";
import type { NearFacility } from "../domain/nearFacilities";
import { EMPTY_CONTENT } from "../domain/turn/content";
import { currentQuestion } from "../domain/turn/engine";
import { flowOf, stepOf } from "../domain/turn/steps";
import { cardFor } from "./cards";
import { summaryGroups } from "./summary";

export type Notice = DraftBody["notices"][number];
export const LIFE_LINE: Notice = { kind: "lifeLine", copyKey: "notice.lifeLine", params: {}, retryAt: null };
const RESUMED: Notice = { kind: "resumed", copyKey: "notice.resumed", params: {}, retryAt: null };

// What a read of an open draft shows: the notices the last turn left for it, once; or, when the
// reporter comes back to the draft later, the 112 line at the top and the resumed signal.
export function noticesOnRead(pending: readonly Notice[] | null): readonly Notice[] {
  return pending ?? [LIFE_LINE, RESUMED];
}

export const at = (ms: number | Date, zone: Zone) => ({ utc: new Date(ms).toISOString(), zone });

export function draftZone(villageCode: string | null): Zone {
  return provinceZone(villageCode === null ? null : villageCode.slice(0, 2));
}

export type SentTicket = {
  readonly ticketNumber: string;
  readonly sentAt: Date;
  readonly firstName: string;
  readonly grave: boolean;
  readonly rating: number | null;
  readonly trackingToken: string;
  readonly tracking: Tracking;
  readonly nearest: readonly NearFacility[];
};

type ViewInput = {
  readonly draft: DraftRecord;
  readonly transcript: readonly TranscriptRow[];
  readonly notices: readonly Notice[];
  readonly turnKey: string | null;
  readonly nowMs: number;
  readonly ticket: SentTicket | null;
  readonly photos: readonly PhotoRecord[];
  readonly videos: number;
  // When the chat opens again for a blocked device or number; null when it is open.
  readonly chatClosedUntilMs: number | null;
};

function endedCard(draft: DraftRecord, ticket: SentTicket | null, cardId: string): Card {
  if (draft.followUpOf !== null) {
    // Its time ran out: told so, never as cancelled. Dropped for a newer draft, it was given up.
    const outcome = draft.state === "sent" ? "sent" : draft.timedOut ? "expired" : "cancelled";
    return {
      cardId,
      kind: "followUpEnded",
      titleKey: outcome === "expired" ? "followUp.saved.expired" : `card.followUp.${outcome}.title`,
      promptKey: outcome === "expired" ? null : `card.followUp.${outcome}.body`,
      params: { ticketNumber: draft.followUpOf },
      ticketNumber: draft.followUpOf,
      outcome,
    };
  }
  if (ticket)
    return {
      cardId,
      kind: "sent",
      titleKey: "card.sent.title",
      promptKey: "card.sent.body",
      params: { ticketNumber: ticket.ticketNumber, firstName: ticket.firstName },
      ticketNumber: ticket.ticketNumber,
      sentAt: at(ticket.sentAt, "WIB"),
      firstName: ticket.firstName,
      grave: ticket.grave,
      rating: ticket.rating,
      trackingToken: ticket.trackingToken,
      tracking: ticket.tracking,
      nearest: [...ticket.nearest],
    };
  return { cardId, kind: "cancelled", titleKey: "card.cancelled.title", promptKey: "card.cancelled.body", params: {} };
}

// The draft as the client draws it: the card code picked, the conversation so far and the notices.
export function draftView(input: ViewInput): DraftBody {
  const { draft } = input;
  const zone = draftZone(draft.villageCode);
  const content = draft.content ?? EMPTY_CONTENT;
  const final = isFinal(draft.state);
  const cardId = `c-${draft.revision}`;
  const percent = completePercent(content.states);
  const question = final ? null : currentQuestion({ state: draft.state, content, asked: draft.asked });
  const flow = draft.followUpOf !== null ? "news" : flowOf(content);
  const beneath = () =>
    currentQuestion({ state: draft.state, content: { ...content, overlay: null }, asked: draft.asked });
  const card =
    question === null
      ? endedCard(draft, input.ticket, cardId)
      : cardFor(question, content, {
          cardId,
          nowMs: input.nowMs,
          zone,
          // An open draft always has its profile: removing a profile ends its draft.
          reporter: { name: draft.name as string, role: draft.role as ReporterRole },
          completePercent: percent,
          asked: draft.asked,
          photos: input.photos,
          videos: input.videos,
        });
  return {
    draftId: draft.id,
    revision: draft.revision,
    state: draft.state,
    card,
    transcript: input.transcript.map((row) =>
      row.speaker === "reporter"
        ? {
            speaker: "reporter",
            textMasked: row.text_masked as string,
            ...(row.params && { parts: [...(row.params as readonly AnswerPart[])] }),
            at: at(row.created_at, zone),
          }
        : {
            speaker: "assistant",
            cardKind: row.card_kind,
            copyKey: row.copy_key as string,
            promptKey: row.prompt_key,
            params: row.params as Record<string, string | number>,
            at: at(row.created_at, zone),
          },
    ),
    notices: [...input.notices],
    completePercent: final ? 0 : percent,
    villageCode: final ? null : draft.villageCode,
    noted: final
      ? []
      : summaryGroups(content.states).flatMap(({ rows }) => rows.filter((row) => row.state === "value")),
    keptUntil: at(draft.lastActedAt.getTime() + DRAFT_LIFE_MS, zone),
    canGoBack: !final && (draft.backStack.length > 0 || content.overlay !== null),
    freeTextAllowed: !final,
    chatClosedUntil: input.chatClosedUntilMs === null ? null : at(input.chatClosedUntilMs, zone),
    followUpOf: draft.followUpOf,
    flow,
    step: question === null ? null : stepOf(flow, question, question.kind === "cancelConfirm" ? beneath() : question),
    turnKey: input.turnKey,
  };
}
