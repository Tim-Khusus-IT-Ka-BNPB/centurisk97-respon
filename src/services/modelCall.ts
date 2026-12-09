import type { DraftRecord } from "../adapters/postgres/drafts";
import { claimModelCall } from "../adapters/postgres/limits";
import { LIMITS } from "../domain/limits";
import type { ModelRequest } from "../domain/modelRequest";
import { ticketDay } from "../domain/ticketNumber";
import type { ServiceBindings } from "./bindings";

// The model is stopped after 6.5 s, which a long story can take on a slow call; its answer is never
// stored late. A turn that reads the story and then its steps stays inside the page's 15 s wait.
export const MODEL_DEADLINE_MS = 6500;

export async function withinDeadline(work: Promise<unknown>, ms: number): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([work.catch(() => null), late]);
  } finally {
    clearTimeout(timer);
  }
}

// One turn gives the model 10 s in all, so a turn that reads the story and then its steps stays inside
// the page's 15 s wait: a call gets the smaller of its 6.5 s and what is left, and none is made (or
// claimed) with under 2 s left.
const TURN_MS = 10_000;
const LEAST_MS = 2000;
// Three calls in a row that time out or fail open the breaker for a minute: no call and no claim, and
// the turn reads the words by the template. One good call closes it. Kept in this process.
const BREAKER_FAILS = 3;
const BREAKER_MS = 60_000;

export type ModelBudget = { readonly endsAtMs: number };
export const turnBudget = (nowMs: number): ModelBudget => ({ endsAtMs: nowMs + TURN_MS });

const breaker = { fails: 0, openUntilMs: 0 };
const FAILED = Symbol("failed");
// For tests: the breaker as a fresh process has it.
export const resetBreaker = () => {
  breaker.fails = 0;
  breaker.openUntilMs = 0;
};

// The model's answer to one request of a draft's turn, or null when it may not be asked, is not asked,
// or does not answer in time.
export async function askModel(
  bindings: ServiceBindings,
  draft: Pick<DraftRecord, "id" | "numberKey">,
  request: ModelRequest,
  budget: ModelBudget,
): Promise<unknown> {
  const nowMs = bindings.clock.now();
  const left = budget.endsAtMs - nowMs;
  // A turn the model is not asked for is logged, so the logs say which turns used the model.
  const skip = (errorCode: string) => {
    bindings.log.info({ event: "model.skipped", errorCode });
    return null;
  };
  if (nowMs < breaker.openUntilMs) return skip("model.breakerOpen");
  if (left < LEAST_MS) return skip("model.noTime");
  const caps = { draft: LIMITS["model.draft"].max, day: LIMITS["model.day"].max };
  if (!(await claimModelCall(bindings.db, draft.id, draft.numberKey, ticketDay(nowMs), caps)))
    return skip("model.capped");
  const ms = Math.min(MODEL_DEADLINE_MS, left);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // A call that throws or runs out of time failed; one that answers, even with nothing usable, did not.
  const late = new Promise<typeof FAILED>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(FAILED);
    }, ms);
  });
  const work = bindings.model.extract(request, controller.signal).catch(() => FAILED);
  const output = await Promise.race([work, late]).finally(() => clearTimeout(timer));
  if (output === FAILED) {
    breaker.fails += 1;
    if (breaker.fails >= BREAKER_FAILS) {
      breaker.openUntilMs = bindings.clock.now() + BREAKER_MS;
      breaker.fails = 0;
    }
    return null;
  }
  breaker.fails = 0;
  breaker.openUntilMs = 0;
  return output;
}
