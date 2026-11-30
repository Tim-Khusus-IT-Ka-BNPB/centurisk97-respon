import { SESSION_SLOT } from "./ownership";
import { DAY_MS } from "./time";
import type { TurnInput, TurnNotice } from "./turn/engine";

// A strike is a message refused as an attempt to misuse Sigap: a task, a request for data, or an order
// to the model. Plain off-topic chatter is no strike. Strikes count against the device across all its
// drafts (a signed-in account against its number); the fourth within a day keeps it from the chat.
export type StrikeReason = "dataRequest" | "offTopic" | "steering";

export type StrikeSubject = { readonly subject: "device" | "number"; readonly key: string };

// The first strike is a plain refusal; from the second the reporter is told how many are left.
export const STRIKES_TO_BLOCK = 4;
export const WARNINGS = STRIKES_TO_BLOCK - 1;
export const STRIKE_WINDOW_MS = DAY_MS;
export const BLOCK_MS = DAY_MS;
// A block that follows another started within this time lasts REPEAT_BLOCK_MS.
export const REPEAT_WITHIN_MS = 7 * DAY_MS;
export const REPEAT_BLOCK_MS = 7 * DAY_MS;

export function strikeSubject(draft: { readonly ownerSlot: string; readonly numberKey: string }): StrikeSubject {
  return draft.ownerSlot === SESSION_SLOT
    ? { subject: "number", key: draft.numberKey }
    : { subject: "device", key: draft.ownerSlot };
}

// What a strike leads to, counting it: nothing yet, warning n of WARNINGS, or the block.
export type StrikeStep =
  | { readonly kind: "none" }
  | { readonly kind: "warning"; readonly n: number }
  | { readonly kind: "block" };

export function strikeStep(countIncludingThis: number): StrikeStep {
  if (countIncludingThis >= STRIKES_TO_BLOCK) return { kind: "block" };
  return countIncludingThis < 2 ? { kind: "none" } : { kind: "warning", n: countIncludingThis - 1 };
}

// Strikes counted are those of the last day that came after the subject's latest block began.
export function countedFrom(nowMs: number, latestBlockStartMs: number | null): number {
  return Math.max(nowMs - STRIKE_WINDOW_MS, latestBlockStartMs ?? 0);
}

// A block's end, and whether it repeats one the subject had (not lifted) within the week before.
export function blockEnds(nowMs: number, keptBlockStartMs: number | null) {
  const repeat = keptBlockStartMs !== null && nowMs - keptBlockStartMs <= REPEAT_WITHIN_MS;
  return { endsMs: nowMs + (repeat ? REPEAT_BLOCK_MS : BLOCK_MS), repeat };
}

// Why this turn is a strike, or null: a message code refused, or one the model labelled as orders
// to it that the turn refused for want of anything else in it.
export function strikeReason(input: TurnInput, notices: readonly TurnNotice[]): StrikeReason | null {
  if (input.kind === "refused") return input.topic;
  const refused = notices.some((notice) => notice.kind === "refusal" && notice.copyKey === "refusal.offTopic");
  return input.kind === "story" && input.extraction.topic === "steering" && refused ? "steering" : null;
}
