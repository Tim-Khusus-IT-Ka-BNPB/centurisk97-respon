import { afterEach, expect, test, vi } from "vitest";
import { FEED_ENTRY } from "../testing/feed";
import { loadNewest } from "./newest.server";

const { id, hazardType, status, place, centre, eventTime, sentAt } = FEED_ENTRY;
const ENTRY = { id, hazardType, status, place, centre, eventTime, sentAt };

afterEach(() => vi.useRealTimers());

test("the newest events are read, and a read that fails in any way is none", async () => {
  const asked: string[] = [];
  const entries = await loadNewest(async (method, path) => {
    asked.push(`${method} ${path}`);
    return Response.json({ entries: [ENTRY] });
  });
  expect([entries, asked]).toEqual([[ENTRY], ["GET /feed/newest"]]);
  expect(await loadNewest(async () => new Response("down", { status: 503 }))).toEqual([]);
  expect(await loadNewest(async () => Promise.reject(new Error("no connection")))).toEqual([]);
});

test("an answer that does not come holds the page no longer than a moment", async () => {
  vi.useFakeTimers();
  const waiting = loadNewest(() => new Promise(() => undefined));
  await vi.advanceTimersByTimeAsync(500);
  expect(await waiting).toEqual([]);
});
