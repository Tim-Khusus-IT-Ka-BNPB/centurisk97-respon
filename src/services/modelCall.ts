import type { DraftRecord } from "../adapters/postgres/drafts";
import { claimModelCall } from "../adapters/postgres/limits";
import { LIMITS } from "../domain/limits";
import type { ModelRequest } from "../domain/modelRequest";
import { ticketDay } from "../domain/ticketNumber";
import type { ServiceBindings } from "./bindings";

// The model is stopped after 6.5 s, and after 9 s for a long story, which is asked in parts: what it has written by then
// is used, and nothing is stored late.
export const MODEL_DEADLINE_MS = 6500;
const LONG_DEADLINE_MS = 9000;
export const deadlineOf = (requests: readonly ModelRequest[]): number =>
  requests.length > 1 ? LONG_DEADLINE_MS : MODEL_DEADLINE_MS;
// What a stopped call is given to hand over what it has.
const HANDOVER_MS = 100;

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
// the page's 15 s wait: a call gets the smaller of its own time and what is left, and none is made (or
// claimed) with under 2 s left.
const TURN_MS = 10_000;
const LEAST_MS = 2000;
// Three calls in a row that time out with nothing or fail open the breaker for a minute: no call and no claim, and
// the turn reads the words by the template. One good call closes it. The parts of one story count as one call. Kept in
// this process.
const BREAKER_FAILS = 3;
const BREAKER_MS = 60_000;

export type ModelBudget = { readonly endsAtMs: number };
export const turnBudget = (nowMs: number): ModelBudget => ({ endsAtMs: nowMs + TURN_MS });

const breaker = { fails: 0, openUntilMs: 0 };
const FAILED = Symbol("failed");
// The breaker as a fresh process has it.
export const resetBreaker = () => {
  breaker.fails = 0;
  breaker.openUntilMs = 0;
};

// The model's answers to the requests one message of a draft's turn is read with, sent side by side: none when it may
// not be asked, and null in place of one that does not come. Each request counts against the caps, the first ones first.
export async function askTogether(
  bindings: ServiceBindings,
  draft: Pick<DraftRecord, "id" | "numberKey">,
  requests: readonly ModelRequest[],
  budget: ModelBudget,
): Promise<readonly unknown[]> {
  const nowMs = bindings.clock.now();
  const left = budget.endsAtMs - nowMs;
  // A turn the model is not asked for is logged, so the logs say which turns used the model.
  const skip = (errorCode: string) => {
    bindings.log.info({ event: "model.skipped", errorCode });
    return [];
  };
  if (nowMs < breaker.openUntilMs) return skip("model.breakerOpen");
  if (left < LEAST_MS) return skip("model.noTime");
  const caps = { draft: LIMITS["model.draft"].max, day: LIMITS["model.day"].max };
  let claimed = 0;
  while (
    claimed < requests.length &&
    (await claimModelCall(bindings.db, draft.id, draft.numberKey, ticketDay(nowMs), caps))
  )
    claimed += 1;
  if (claimed < requests.length) skip("model.capped");
  if (claimed === 0) return [];
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof FAILED>((resolve) => {
    timer = setTimeout(
      () => {
        controller.abort();
        timer = setTimeout(() => resolve(FAILED), HANDOVER_MS);
      },
      Math.min(deadlineOf(requests), left),
    );
  });
  // A call that throws or runs out of time with nothing failed; one that answers, even with nothing usable, did not.
  const answer = async (request: ModelRequest) => {
    const output = await Promise.race([bindings.model.extract(request, controller.signal).catch(() => FAILED), late]);
    return output === null && controller.signal.aborted ? FAILED : output;
  };
  const outputs = await Promise.all(requests.slice(0, claimed).map(answer)).finally(() => clearTimeout(timer));
  if (outputs.every((output) => output === FAILED)) {
    breaker.fails += 1;
    if (breaker.fails >= BREAKER_FAILS) {
      breaker.openUntilMs = bindings.clock.now() + BREAKER_MS;
      breaker.fails = 0;
    }
  } else resetBreaker();
  return requests.map((_, at) => (outputs[at] === FAILED ? null : (outputs[at] ?? null)));
}

// The model's answer to one request, or null.
export const askModel = async (
  bindings: ServiceBindings,
  draft: Pick<DraftRecord, "id" | "numberKey">,
  request: ModelRequest,
  budget: ModelBudget,
): Promise<unknown> => (await askTogether(bindings, draft, [request], budget))[0] ?? null;
