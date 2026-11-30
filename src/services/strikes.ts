import type { DraftRecord } from "../adapters/postgres/drafts";
import { addBlock, addStrike, blockedUntil, latestBlockStart, strikesAfter } from "../adapters/postgres/strikes";
import {
  blockEnds,
  countedFrom,
  REPEAT_BLOCK_MS,
  type StrikeReason,
  strikeStep,
  strikeSubject,
  WARNINGS,
} from "../domain/strikes";
import type { TurnNotice } from "../domain/turn/engine";
import type { Query } from "../platform/database";
import type { ServiceBindings } from "./bindings";

type Draft = Pick<DraftRecord, "ownerSlot" | "numberKey">;

// When the block keeping this draft's device or number from the chat ends, in ms; null when none does.
export async function chatBlockedUntil(bindings: ServiceBindings, draft: Draft): Promise<number | null> {
  const device = draft.ownerSlot === "session" ? null : draft.ownerSlot;
  const until = await blockedUntil(bindings.db, device, draft.numberKey, new Date(bindings.clock.now()));
  return until === null ? null : until.getTime();
}

export type Struck = {
  readonly notice: TurnNotice | null;
  readonly writes: readonly Query[];
  // When the block this strike made ends; null when it made none.
  readonly blockedUntilMs: number | null;
};

// A strike for the refused words: kept with the turn, and from the second one the reporter is told how
// many warnings are left; the fourth within a day blocks the subject, for a week when it was blocked
// in the last week.
export async function strike(
  bindings: ServiceBindings,
  draft: Draft,
  reason: StrikeReason,
  textMasked: string,
): Promise<Struck> {
  const subject = strikeSubject(draft);
  const nowMs = bindings.clock.now();
  const at = new Date(nowMs);
  const latest = (await latestBlockStart(bindings.db, subject, at))?.getTime() ?? null;
  const count = (await strikesAfter(bindings.db, subject, new Date(countedFrom(nowMs, latest)), at)) + 1;
  const writes = [
    addStrike({ ...subject, id: crypto.randomUUID(), numberKey: draft.numberKey, reason, textMasked }, at),
  ];
  const step = strikeStep(count);
  if (step.kind === "none") return { notice: null, writes, blockedUntilMs: null };
  if (step.kind === "warning")
    return {
      notice: { kind: "refusal", copyKey: "refusal.strike", params: { n: step.n, max: WARNINGS } },
      writes,
      blockedUntilMs: null,
    };
  const endsMs = blockEnds(nowMs, latest);
  const block = {
    ...subject,
    id: crypto.randomUUID(),
    numberKey: draft.numberKey,
    endsAt: new Date(endsMs),
    blockedBy: null,
  };
  const length = endsMs - nowMs === REPEAT_BLOCK_MS ? "week" : "day";
  return {
    notice: { kind: "refusal", copyKey: `refusal.blocked.${length}`, params: { max: WARNINGS } },
    writes: [...writes, addBlock(block, at)],
    blockedUntilMs: endsMs,
  };
}
