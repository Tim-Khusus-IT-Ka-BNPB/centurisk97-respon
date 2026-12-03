import { z } from "zod";
import { BACKING_STATES, HAZARD_GROUPS, SIGNAL_KINDS } from "../../domain/backing";
import { MODEL_CONCERNS } from "../../domain/triage";
import type { Logger } from "../../platform/log";
import type { SignalPort } from "../../ports/signals";

const at = z.iso.datetime({ offset: true });
const feed = z.object({
  sources: z.array(
    z.object({
      name: z.string().min(1),
      credit: z.string(),
      maxAgeMinutes: z.number().positive(),
      asOf: at.nullable(),
      okSince: at.nullable(),
    }),
  ),
  signals: z.array(
    z.object({
      seq: z.number().int().positive(),
      source: z.string().min(1),
      key: z.string().min(1),
      kind: z.string(),
      startsAt: at,
      endsAt: at.nullable(),
      lat: z.number().nullable(),
      lon: z.number().nullable(),
      areas: z.array(z.string()),
      value: z.record(z.string(), z.union([z.string(), z.number(), z.null()])),
      version: z.number().int().positive(),
    }),
  ),
  more: z.boolean(),
  last: z.number().int().min(0),
});

const answer = z.object({
  rules: z.number().int(),
  group: z.enum(HAZARD_GROUPS),
  backing: z.object({
    state: z.enum(BACKING_STATES),
    items: z.array(
      z.object({
        strength: z.enum(["data", "danger"]),
        source: z.string(),
        credit: z.string(),
        key: z.string(),
        kind: z.enum(SIGNAL_KINDS),
        startsAtMs: z.number(),
        endsAtMs: z.number().nullable(),
        km: z.number().nullable(),
        more: z.number().int(),
        value: z.record(z.string(), z.union([z.string(), z.number(), z.null()])),
      }),
    ),
    asked: z.array(z.string()),
    silent: z.array(z.string()),
  }),
  judgement: z
    .object({
      plausible: z.enum(["likely", "unsure", "unlikely"]),
      concerns: z.array(z.enum(MODEL_CONCERNS)),
    })
    .nullable(),
  model: z.string().nullable(),
  base: z.number().int(),
  score: z.number().int().min(0).max(100),
});

const TIMEOUT_MS = 5000;
// Its AI has six seconds; a reporter waits for this while a report is sent.
const CHECK_TIMEOUT_MS = 8000;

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
  return {
    after: (seq, since) =>
      read(feed, `/signals?after=${seq}&since=${since.toISOString()}`, TIMEOUT_MS, { headers: { authorization } }),
    check: (question) =>
      read(answer, "/report-check", CHECK_TIMEOUT_MS, {
        method: "POST",
        headers: { authorization, "content-type": "application/json" },
        body: JSON.stringify(question),
      }),
  };
}

// No data-processor: nothing is asked, and nothing is said of any report.
export const signalsOff: SignalPort = { after: async () => null, check: async () => null };
