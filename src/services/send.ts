import { pickedTie } from "../adapters/postgres/backing";
import { type DraftRecord, endDraft, loadDraft, storedReply, storeReply } from "../adapters/postgres/drafts";
import { draftPhotos } from "../adapters/postgres/photos";
import { latestConsent, profileById } from "../adapters/postgres/reporters";
import { insertReport, linkReport, sendsBelow, sentTicket, takeSequence } from "../adapters/postgres/send";
import { emergencyStates, type VictimAnswer } from "../domain/emergency";
import { applicableFields, completePercent } from "../domain/fields/applicable";
import type { FieldId } from "../domain/fields/catalogue";
import type { SendLimitId } from "../domain/limits";
import { formatTicketNumber, ticketDay } from "../domain/ticketNumber";
import { DAY_MS } from "../domain/time";
import type { DraftContent } from "../domain/turn/content";
import { chronologyFromStory } from "../domain/turn/forms";
import { atomically, changedOne, decide, holds, inTurn, row, sql } from "../platform/database";
import { sha256Hex } from "../platform/keys";
import type { Principal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { draftZone, LIFE_LINE } from "./draftView";
import { type FollowUpSent, sendFollowUp } from "./followUp";
import { sendLimitOf, sendOpensAt } from "./limits";
import { phraseOf } from "./summary";
import { trackingToken } from "./tracking";
import { networkOf, type SentTriage, triageOnSend } from "./triage";
import { ownedDraft, viewOf } from "./turn";

// The fault switch of local and test: the send fails after its inserts, before commit.
class SendFault extends Error {}

// A condition that never holds, last in the batch: everything before it is rolled back.
const ROLL_BACK = holds(sql`1 = 0`);

const ticketBody = (ticket: { ticketNumber: string; sentAt: Date }) => ({
  ticketNumber: ticket.ticketNumber,
  sentAt: { utc: ticket.sentAt.toISOString(), zone: "WIB" as const },
});

type Sent =
  | { readonly kind: "sent"; readonly body: ReturnType<typeof ticketBody> }
  | { readonly kind: "already"; readonly body: ReturnType<typeof ticketBody> }
  | { readonly kind: "replay"; readonly status: number; readonly body: unknown; readonly hash: string }
  | { readonly kind: "changed" }
  // Removed with its number ("Hapus dari perangkat ini") before this send was written.
  | { readonly kind: "gone" }
  | { readonly kind: "limit"; readonly limitId: SendLimitId; readonly retryAtMs: number };

// An emergency is never asked for its chronology: the words told in its chat are it.
const withToldStory = (content: DraftContent): DraftContent =>
  content.told?.length && content.states.chronology === undefined ? chronologyFromStory(content, phraseOf) : content;

async function sendOnce(
  bindings: ServiceBindings,
  principal: Principal,
  address: string,
  draftId: string,
  revision: number,
  turnKey: string,
  requestHash: string,
  // Decided once per send, however often the write is tried again.
  triaged: (sending: Parameters<typeof triageOnSend>[1]) => Promise<SentTriage>,
): Promise<Sent | null> {
  const db = bindings.db;
  const nowMs = bindings.clock.now();
  const at = new Date(nowMs);
  const draft = await loadDraft(db, draftId);
  if (draft === null) return { kind: "gone" };
  const stored = await storedReply(db, draftId, turnKey);
  if (stored) return { kind: "replay", status: stored.status, body: stored.body, hash: stored.requestHash };
  const ticket = await sentTicket(db, draftId);
  if (ticket) return { kind: "already", body: ticketBody(ticket) };
  const profile = await profileById(db, draft.profileId);
  if (draft.state !== "summary" || draft.revision !== revision || profile === null) return { kind: "changed" };
  const content = draft.content as DraftContent;
  const limitId = sendLimitOf(content);
  const opensAt = await sendOpensAt(bindings, limitId, draft, nowMs);
  // The full limit holds an ordinary report too, and it goes once both have room.
  const full = await sendOpensAt(bindings, "send.urgent", draft, nowMs);
  if (full !== null) return { kind: "limit", limitId: "send.urgent", retryAtMs: Math.max(full, opensAt ?? full) };
  if (opensAt !== null) return { kind: "limit", limitId, retryAtMs: opensAt };
  const emergency = content.emergency ?? null;
  const states =
    emergency === null
      ? content.states
      : emergencyStates(withToldStory(content).states, nowMs, draftZone(draft.villageCode));
  const reportId = crypto.randomUUID();
  const trackingHash = await sha256Hex(await trackingToken(bindings.settings.keyHmacSecret, reportId));
  const consent = await latestConsent(db, profile.id);
  // Removed with its number between the reads: decide again on what is there now.
  if (consent === null) return null;
  const hazardType = draft.hazardType as string;
  const villageCode = draft.villageCode as string;
  const network = await networkOf(bindings, address, { hazardType, villageCode });
  const { triage, alarm, level, reading } = await triaged({
    draftId: draft.id,
    numberKey: draft.numberKey,
    ownerSlot: draft.ownerSlot,
    network,
    villageCode,
    states,
    emergency: emergency !== null,
    lifeHeard: content.lifeHeard === true,
    photos: await draftPhotos(db, draft.id),
  });
  const joined = content.sameEvent?.joined ?? null;
  const joinedAt =
    joined === null
      ? null
      : await row<{ sent_at: string }>(db, sql`select sent_at from report where ticket_number = ${joined}`);
  const day = ticketDay(nowMs);
  const body = ticketBody({ ticketNumber: formatTicketNumber(day, await takeSequence(db, day)), sentAt: at });
  const done = await atomically(db, [
    inTurn(`${draft.numberKey}:${draft.ownerSlot}`),
    // The draft is still the summary that was read, its binding is still there, and the limits still hold.
    sql`update report_draft set revision = revision where id = ${draft.id} and revision = ${revision}
      and state = 'summary' and profile_id = ${profile.id}`,
    changedOne,
    holds(sendsBelow(limitId, draft.numberKey, draft.ownerSlot, new Date(nowMs - DAY_MS))),
    holds(sendsBelow("send.urgent", draft.numberKey, draft.ownerSlot, new Date(nowMs - DAY_MS))),
    ...insertReport({
      reportId,
      trackingHash,
      ticketNumber: body.ticketNumber,
      draftId: draft.id,
      reporterId: draft.reporterId,
      numberKey: draft.numberKey,
      ownerSlot: draft.ownerSlot,
      numberUnverified: principal.kind === "device",
      network,
      hazardType,
      villageCode,
      sentAt: at,
      // The version holds what the summary showed: fields hidden by type or by a parent of 0 are left out.
      content: {
        ...content,
        states: Object.fromEntries(applicableFields(states).map((field) => [field.id, states[field.id as FieldId]])),
      },
      emergency: emergency && { kind: "chat", victims: emergency.victims as VictimAnswer },
      reporter: {
        name: profile.name,
        number: profile.number,
        role: profile.role,
        officerRegency: profile.officer_regency,
        officerPosition: profile.officer_position,
      },
      consent,
      completePercent: completePercent(states),
      triage,
      alarm,
      level,
      reading,
    }),
    ...endDraft(draft.id, "sent", at),
    ...(joined !== null && joinedAt !== null
      ? linkReport(reportId, joined, ticketDay(Date.parse(joinedAt.sent_at)), at)
      : []),
    ...(content.quakes && draft.hazardType === "earthquake" ? [pickedTie(reportId, content.quakes, at)] : []),
    storeReply(draft.id, turnKey, { requestHash, status: 201, body }, at),
    ...(bindings.settings.faultSend ? [ROLL_BACK] : []),
  ]);
  if (done === null) {
    if (bindings.settings.faultSend) throw new SendFault();
    return null;
  }
  return { kind: "sent", body };
}

// "Kirim": one ticket per draft however often it is tapped. A retry with the same turn key, or a
// send on a draft already sent, answers with the same ticket.
export async function sendDraft(
  bindings: ServiceBindings,
  principal: Principal,
  address: string,
  draftId: string,
  revision: number,
  turnKey: string,
  requestHash: string,
): Promise<FollowUpSent | { kind: "failed"; draft: Awaited<ReturnType<typeof viewOf>> }> {
  const owned = await ownedDraft(bindings, principal, draftId);
  if (owned.kind !== "owned") return owned;
  if (owned.draft.followUpOf !== null) return sendFollowUp(bindings, owned.draft, revision, turnKey, requestHash);
  let sent: Sent;
  let triaged: Promise<SentTriage> | null = null;
  const triageOnce = (sending: Parameters<typeof triageOnSend>[1]) => {
    triaged ??= triageOnSend(bindings, sending);
    return triaged;
  };
  try {
    sent = await decide(() =>
      sendOnce(bindings, principal, address, draftId, revision, turnKey, requestHash, triageOnce),
    );
  } catch (error) {
    if (!(error instanceof SendFault)) throw error;
    return { kind: "failed", draft: await viewOf(bindings, owned.draft, [], turnKey) };
  }
  if (sent.kind === "sent") return { kind: "ok", status: 201, body: sent.body };
  if (sent.kind === "already") return { kind: "ok", status: 200, body: sent.body };
  const fresh = sent.kind === "gone" ? null : await loadDraft(bindings.db, draftId);
  if (sent.kind === "replay")
    return sent.hash === requestHash
      ? { kind: "ok", status: 200, body: sent.body }
      : { kind: "keyReused", draft: await viewOf(bindings, fresh as DraftRecord, [], turnKey) };
  // Removed with its number while this send was decided: the draft is no longer there.
  if (fresh === null) return { kind: "notFound" };
  if (sent.kind === "limit")
    return {
      kind: "limit",
      refusal: { limitId: sent.limitId, retryAtMs: sent.retryAtMs },
      draft: await viewOf(bindings, fresh, [LIFE_LINE], turnKey),
    };
  return { kind: "changed", draft: await viewOf(bindings, fresh, [], turnKey) };
}
