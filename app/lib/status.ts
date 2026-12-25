import type { ErrorEnvelope } from "../../src/contract/errors";
import type { Text } from "../../src/copy/text";
import { retryText } from "../../src/copy/time";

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
