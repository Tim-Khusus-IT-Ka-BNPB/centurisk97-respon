import { answer, estimateAnswer, feed } from "@centurisk97/platform/report-check";
import { z } from "zod";
import type { Logger } from "../../platform/log";
import type { SignalPort } from "../../ports/signals";

const TIMEOUT_MS = 5000;
// Its AI has six seconds; a reporter waits for a check while a report is sent.
const ASK_TIMEOUT_MS = 8000;

// data-processor over the server's own network. Whatever goes wrong there is null: respon works on with what
// it has.
export function httpSignals(
  settings: { readonly url: string; readonly secret: string },
  log: Logger,
  fetchFn: typeof fetch = fetch,
): SignalPort {
  const authorization = `Bearer ${settings.secret}`;
  const read = async <T>(
    shape: z.ZodType<T>,
    path: string,
    timeoutMs: number,
    init: RequestInit,
  ): Promise<T | null> => {
    try {
      const response = await fetchFn(`${settings.url}${path}`, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) {
        log.warn({ event: "signals.refused", status: response.status });
        return null;
      }
      return shape.parse(await response.json());
    } catch (error) {
      log.warn({
        event: "signals.failed",
        errorCode: error instanceof z.ZodError ? "signals.shape" : "signals.unreachable",
      });
      return null;
    }
  };
  const ask = <T>(shape: z.ZodType<T>, path: string, question: unknown): Promise<T | null> =>
    read(shape, path, ASK_TIMEOUT_MS, {
      method: "POST",
      headers: { authorization, "content-type": "application/json" },
      body: JSON.stringify(question),
    });
  return {
    after: (seq, since) =>
      read(feed, `/signals?after=${seq}&since=${since.toISOString()}`, TIMEOUT_MS, { headers: { authorization } }),
    check: (question) => ask(answer, "/report-check", question),
    estimate: (question) => ask(estimateAnswer, "/report-estimate", question),
  };
}

// No data-processor: nothing is asked, and nothing is said of any report.
export const signalsOff: SignalPort = {
  after: async () => null,
  check: async () => null,
  estimate: async () => null,
};
