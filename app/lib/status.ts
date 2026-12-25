import type { DraftBody } from "../../src/contract/draft";
import type { ErrorEnvelope } from "../../src/contract/errors";
import type { Text } from "../../src/copy/text";
import { retryText } from "../../src/copy/time";
import { isLimit } from "./envelope";
import { searchStatus } from "./place";

// A limit's words with its retry time filled in.
export function limitText(
  t: Text,
  envelope: Pick<ErrorEnvelope, "retryAt"> & { readonly error: Pick<ErrorEnvelope["error"], "copyKey" | "params"> },
  nowMs: number,
  // Where the service's own words speak of a report that is not being written.
  key: Parameters<Text>[0] = envelope.error.copyKey,
): string {
  const retry = envelope.retryAt ? retryText(t, envelope.retryAt, nowMs) : null;
  const retryTime = retry ? t(retry.key, retry.params) : "";
  return t(key, { ...envelope.error.params, retryTime });
}

// The refusal answering a typed message, with its params: the assistant line just before the new question.
function refusalOf(draft: DraftBody) {
  const before = draft.transcript.at(-2);
  return before?.speaker === "assistant" && before.copyKey.startsWith("refusal.") ? before : null;
}

// What the one polite status says: search counts, a refusal, or a limit. Nothing else is announced.
export function statusText(t: Text, draft: DraftBody, envelope: ErrorEnvelope | null, nowMs: number): string {
  if (envelope !== null && isLimit(envelope)) return limitText(t, envelope, nowMs);
  const refusal = refusalOf(draft);
  if (refusal !== null) return t(refusal.copyKey, refusal.params);
  return searchStatus(draft.card, t);
}
