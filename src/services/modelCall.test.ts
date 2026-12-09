import { beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../api/app";
import type { ModelRequest } from "../domain/modelRequest";
import { createLogger, type LogLine } from "../platform/log";
import { browser, freshNumber, manualClock, query, testBindings } from "../testing/api";
import { startDraft } from "../testing/walk";
import { askModel, resetBreaker, turnBudget } from "./modelCall";

vi.setConfig({ testTimeout: 60_000 });

const clock = manualClock("2026-11-24T03:00:00.000Z");
const { bindings } = testBindings({}, { clock });
const fetchApi = (request: Request) => api.app.fetch(request, bindings);
const REQUEST = {} as ModelRequest;

// A draft of its own, and the model calls claimed on it.
async function draftOf() {
  const draft = await startDraft(browser(fetchApi), freshNumber().typed);
  const [row] = await query<{ id: string; number_key: string }>`
    select d.id, r.number_key from report_draft d join reporter r on r.id = d.reporter_id where d.id = ${draft.draftId}`;
  const claimed = async () => {
    const [found] = await query<{
      model_calls: number;
    }>`select model_calls from report_draft where id = ${draft.draftId}`;
    return found?.model_calls;
  };
  return { draft: { id: row?.id as string, numberKey: row?.number_key as string }, claimed };
}
beforeEach(resetBreaker);
const model = (answer: () => Promise<unknown>) => ({ ...bindings, model: { extract: vi.fn(answer) } });

describe("the model's time in a turn", () => {
  test("a call gets what is left of the turn's 10 s, and none is made or claimed with under 2 s left", async () => {
    const { draft, claimed } = await draftOf();
    const good = model(async () => ({ read: 1 }));
    const budget = turnBudget(clock.now());
    expect(await askModel(good, draft, REQUEST, budget)).toEqual({ read: 1 });
    clock.advance(8500);
    expect(await askModel(good, draft, REQUEST, budget)).toBeNull();
    expect(good.model.extract).toHaveBeenCalledTimes(1);
    expect(await claimed()).toBe(1);
  });

  test("three failures in a row open the breaker for a minute, with no call and no claim; a good call closes it", async () => {
    const { draft, claimed } = await draftOf();
    const failing = model(async () => {
      throw new Error("down");
    });
    for (let one = 0; one < 3; one += 1)
      expect(await askModel(failing, draft, REQUEST, turnBudget(clock.now()))).toBeNull();
    expect(await claimed()).toBe(3);
    const good = model(async () => ({ read: 1 }));
    expect(await askModel(good, draft, REQUEST, turnBudget(clock.now()))).toBeNull();
    expect(good.model.extract).not.toHaveBeenCalled();
    expect(await claimed()).toBe(3);
    clock.advance(60_000);
    expect(await askModel(good, draft, REQUEST, turnBudget(clock.now()))).toEqual({ read: 1 });
    // Closed again: two failures and a good call never open it.
    await askModel(failing, draft, REQUEST, turnBudget(clock.now()));
    await askModel(failing, draft, REQUEST, turnBudget(clock.now()));
    await askModel(good, draft, REQUEST, turnBudget(clock.now()));
    await askModel(failing, draft, REQUEST, turnBudget(clock.now()));
    expect(await askModel(good, draft, REQUEST, turnBudget(clock.now()))).toEqual({ read: 1 });
  });

  test("a call that runs past its 6.5 s is given up and its answer never used", async () => {
    const { draft } = await draftOf();
    const hanging = model(() => new Promise(() => undefined));
    const started = Date.now();
    expect(await askModel(hanging, draft, REQUEST, turnBudget(clock.now()))).toBeNull();
    expect(Date.now() - started).toBeGreaterThanOrEqual(6400);
  });

  test("with 3 s of the turn left, a hanging call is given up at 3 s, not at its own 6.5 s", async () => {
    const { draft } = await draftOf();
    const hanging = model(() => new Promise(() => undefined));
    const started = Date.now();
    expect(await askModel(hanging, draft, REQUEST, turnBudget(clock.now() - 7000))).toBeNull();
    const waited = Date.now() - started;
    expect(waited).toBeGreaterThanOrEqual(2900);
    expect(waited).toBeLessThan(5000);
  });
});

describe("which turns use the model", () => {
  test("a turn not given to the model is logged with why", async () => {
    const { draft } = await draftOf();
    const lines: LogLine[] = [];
    const log = createLogger("info", (_level, line) => lines.push(line));
    const good = { ...model(async () => ({ read: 1 })), log };
    const budget = turnBudget(clock.now());
    clock.advance(8500);
    expect(await askModel(good, draft, REQUEST, budget)).toBeNull();
    expect(lines).toEqual([{ event: "model.skipped", errorCode: "model.noTime" }]);
  });
});
