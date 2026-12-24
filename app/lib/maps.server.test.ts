import { expect, test, vi } from "vitest";
import type { ApiCall } from "../../src/api/bridge";
import { firstNamed, loadDraftLand, loadMap, loadNation } from "./maps.server";

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"/>';
const MADE = "2026-12-24T15:02:00+07:00";
const VERSION = `${MADE} 2026-12-24`;
const answering = (response: () => Response) => {
  const asked: string[] = [];
  const api: ApiCall = async (_method, path) => {
    asked.push(path);
    return response();
  };
  return { api, asked };
};
const drawn = (headers: HeadersInit = {}) => answering(() => new Response(SVG, { headers }));
const visit = (search: string, headers: HeadersInit = {}) => new Request(`http://x/map/one.svg${search}`, { headers });

test("the nation's outlook for a page, or null when none can be read or reached", async () => {
  const nation = { madeAt: MADE, version: VERSION, counts: { awas: 0, siaga: 0, waspada: 0 }, marks: [] };
  expect(await loadNation(answering(() => Response.json(nation)).api)).toEqual(nation);
  expect(await loadNation(answering(() => Response.json(null)).api)).toBeNull();
  expect(await loadNation(answering(() => new Response(null, { status: 503 })).api)).toBeNull();
});

test("a page never waits long for the nation's map, and one that fails after it is drawn harms nothing", async () => {
  vi.useFakeTimers();
  const unhandled = vi.fn();
  process.on("unhandledRejection", unhandled);
  try {
    let fail = (_reason: Error) => {};
    const jammed: ApiCall = () =>
      new Promise((_, reject) => {
        fail = reject;
      });
    const loaded = vi.fn();
    const nation = loadNation(jammed).then(loaded);
    await vi.advanceTimersByTimeAsync(499);
    expect(loaded).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await nation;
    expect(loaded).toHaveBeenCalledWith(null);
    fail(new Error("timeout"));
    vi.useRealTimers();
    // Node tells of a rejection nobody took once its own turn is over.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(unhandled).not.toHaveBeenCalled();
    // One that fails at once is no map either, and no clock is left running.
    vi.useFakeTimers();
    expect(await loadNation(async () => Promise.reject(new Error("down")))).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    process.off("unhandledRejection", unhandled);
    vi.useRealTimers();
  }
});

test("the first regency named that has a map of its own, with its shape and none of its place on the sheet", () => {
  const mark = { level: 3 as const, threats: ["LSR"], x: 1, y: 2, label: null };
  const nation = (codes: readonly string[]) => ({
    madeAt: MADE,
    version: VERSION,
    counts: { awas: 1, siaga: 0, waspada: 0 },
    marks: codes.map((code) => ({ ...mark, code, name: `Kab. ${code}` })),
  });
  const named = firstNamed(nation(["99.99", "32.01", "16.04"]));
  expect(named).toEqual({ code: "32.01", name: "Kab. 32.01", level: 3, threats: ["LSR"], ratio: expect.any(Number) });
  expect(firstNamed(nation(["99.99"]))).toBeNull();
  expect(firstNamed(nation([]))).toBeNull();
  expect(firstNamed(null)).toBeNull();
});

test("the nation's picture is kept for good at the address of its own outlook, and asked for again at any other", async () => {
  const { api, asked } = drawn({ "x-version": VERSION });
  const own = await loadMap(visit(`?made=${encodeURIComponent(VERSION)}`), "nation.svg", api);
  expect([own.status, own.headers.get("content-type"), await own.text()]).toEqual([200, "image/svg+xml", SVG]);
  expect(own.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  for (const other of [`?made=${encodeURIComponent(MADE)}`, ""])
    expect((await loadMap(visit(other), "nation.svg", api)).headers.get("cache-control"), other).toBe("no-cache");
  expect(new Set(asked)).toEqual(new Set(["/outlook/nation.svg"]));
});

test("the land of a regency is kept for a day, and not sent again to a browser that has it", async () => {
  const { api, asked } = drawn();
  const regency = await loadMap(visit("?code=32.01"), "regency.svg", api);
  expect(regency.headers.get("cache-control")).toBe("public, max-age=86400");
  const etag = regency.headers.get("etag") as string;
  const again = await loadMap(visit("?code=32.01", { "if-none-match": etag }), "regency.svg", api);
  expect([again.status, again.headers.get("etag"), await again.text()]).toEqual([304, etag, ""]);
  const changed = await loadMap(visit("?code=32.01", { "if-none-match": 'W/"other"' }), "regency.svg", api);
  expect(changed.status).toBe(200);
  expect(new Set(asked)).toEqual(new Set(["/places/regencies/32.01/map.svg"]));
});

test("the land of a draft is its own visitor's: kept by no cache but their browser's, refused as the draft is", async () => {
  const { api, asked } = drawn();
  const land = await loadDraftLand(visit("?at=3"), "a/b", api);
  expect([land.status, land.headers.get("content-type"), await land.text()]).toEqual([200, "image/svg+xml", SVG]);
  expect(land.headers.get("cache-control")).toBe("private, max-age=600");
  expect(asked).toEqual(["/drafts/a%2Fb/land.svg"]);
  for (const [status, answer] of [
    [401, 404],
    [404, 404],
    [410, 404],
    [429, 404],
    [503, 503],
  ] as const) {
    const refused = await loadDraftLand(visit(""), "a", answering(() => new Response("no", { status })).api);
    expect([refused.status, refused.headers.get("cache-control"), await refused.text()]).toEqual([
      answer,
      "no-store",
      "",
    ]);
  }
});

test("no such map or code is not found, a failing service says so, and neither is kept", async () => {
  const refusing = (status: number) => answering(() => new Response(null, { status })).api;
  for (const [name, status, answer] of [
    ["regency.svg", 404, 404],
    ["regency.svg", 400, 404],
    ["regency.svg", 503, 503],
    ["province.svg", 200, 404],
    ["village.svg", 200, 404],
  ] as const) {
    const response = await loadMap(visit(""), name, refusing(status));
    expect([response.status, response.headers.get("cache-control")], `${name} ${status}`).toEqual([answer, "no-store"]);
  }
});
