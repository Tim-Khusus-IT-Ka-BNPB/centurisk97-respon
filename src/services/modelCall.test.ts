import { beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../api/app";
import type { ModelRequest } from "../domain/modelRequest";
import { createLogger, type LogLine } from "../platform/log";
import { browser, freshNumber, manualClock, query, testBindings } from "../testing/api";
import { startDraft } from "../testing/walk";
import { askModel, askTogether, resetBreaker, turnBudget } from "./modelCall";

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

describe("a long story, asked in parts side by side", () => {
  const PARTS = ["people", "damage", "indonesian"].map((user) => ({ user }) as ModelRequest);
  const byPart = (answer: (part: string, signal: AbortSignal) => Promise<unknown>) => ({
    ...bindings,
    model: { extract: vi.fn((request: ModelRequest, signal: AbortSignal) => answer(request.user, signal)) },
  });

  test("the parts go out at once, each counted, and come back in their order with null for one that failed", async () => {
    const { draft, claimed } = await draftOf();
    const slow = byPart(async (part) => {
      if (part === "damage") throw new Error("down");
      await new Promise((resolve) => setTimeout(resolve, part === "people" ? 300 : 10));
      return { part };
    });
    expect(await askTogether(slow, draft, PARTS, turnBudget(clock.now()))).toEqual([
      { part: "people" },
      null,
      { part: "indonesian" },
    ]);
    expect(await claimed()).toBe(3);
  });

  test("where the draft's calls run out, the first parts are the ones asked", async () => {
    const { draft, claimed } = await draftOf();
    await query`update report_draft set model_calls = 28 where id = ${draft.id}`;
    const lines: LogLine[] = [];
    const good = {
      ...byPart(async (part) => ({ part })),
      log: createLogger("info", (_level, line) => lines.push(line)),
    };
    expect(await askTogether(good, draft, PARTS, turnBudget(clock.now()))).toEqual([
      { part: "people" },
      { part: "damage" },
      null,
    ]);
    expect(lines).toEqual([{ event: "model.skipped", errorCode: "model.capped" }]);
    expect(await claimed()).toBe(30);
    expect(await askTogether(good, draft, PARTS, turnBudget(clock.now()))).toEqual([]);
    expect(good.model.extract).toHaveBeenCalledTimes(2);
  });

  test("they have 9 s: one that needs 7 is waited for", async () => {
    const { draft } = await draftOf();
    const long = byPart(async (part) => {
      if (part !== "people") return { part };
      await new Promise((resolve) => setTimeout(resolve, 7000));
      return { part };
    });
    expect((await askTogether(long, draft, PARTS, turnBudget(clock.now())))[0]).toEqual({ part: "people" });
  });

  test("a story whose parts all fail is one failure, not three", async () => {
    const { draft } = await draftOf();
    const failing = byPart(async () => {
      throw new Error("down");
    });
    await askTogether(failing, draft, PARTS, turnBudget(clock.now()));
    await askTogether(failing, draft, PARTS, turnBudget(clock.now()));
    const good = byPart(async (part) => ({ part }));
    expect(await askTogether(good, draft, PARTS, turnBudget(clock.now()))).toHaveLength(3);
    for (let one = 0; one < 3; one += 1) await askTogether(failing, draft, PARTS, turnBudget(clock.now()));
    expect(await askTogether(good, draft, PARTS, turnBudget(clock.now()))).toEqual([]);
  });

  test("what a stopped call hands over is used and is no failure; one with nothing to hand over is", async () => {
    const { draft } = await draftOf();
    // 2 s are left, so that no test waits for the whole time.
    const short = () => turnBudget(clock.now() - 8000);
    const stopped = (left: unknown) =>
      byPart((_part, signal) => new Promise((resolve) => signal.addEventListener("abort", () => resolve(left))));
    for (let one = 0; one < 3; one += 1) {
      expect(await askTogether(stopped({ cut: true }), draft, PARTS, short())).toEqual([
        { cut: true },
        { cut: true },
        { cut: true },
      ]);
    }
    const good = byPart(async (part) => ({ part }));
    expect(await askModel(good, draft, PARTS[0] as ModelRequest, short())).toEqual({ part: "people" });
    for (let one = 0; one < 3; one += 1)
      expect(await askTogether(stopped(null), draft, PARTS, short())).toEqual([null, null, null]);
    expect(await askModel(good, draft, PARTS[0] as ModelRequest, short())).toBeNull();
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
