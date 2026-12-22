import { expect, test } from "vitest";
import { manualClock } from "../../testing/api";
import { edgeCache } from "./edgeCache";

// A make that answers only once let go, counting how often it was asked.
function held<T>(value: T) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const make = async () => {
    make.asked += 1;
    await gate;
    return value;
  };
  make.asked = 0;
  return { make, release };
}

test("keeps an answer for its seconds by the server's clock, then makes it again", async () => {
  const clock = manualClock("2026-11-27T00:00:00.000Z");
  const cache = edgeCache(clock);
  let made = 0;
  const make = async () => {
    made += 1;
    return { made };
  };
  expect(await cache.keep("feed?a", 60, make)).toEqual({ made: 1 });
  clock.advance(59_999);
  expect(await cache.keep("feed?a", 60, make)).toEqual({ made: 1 });
  expect(await cache.keep("feed?b", 60, make)).toEqual({ made: 2 });
  clock.advance(1);
  expect(await cache.keep("feed?a", 60, make)).toEqual({ made: 3 });
});

test("one make at a time for a key: every other reader waits for its answer", async () => {
  const cache = edgeCache(manualClock(0));
  const slow = held("map");
  const readers = Promise.all([cache.keep("k", 10, slow.make), cache.keep("k", 10, slow.make)]);
  const other = held("other");
  const elsewhere = cache.keep("j", 10, other.make);
  expect([slow.make.asked, other.make.asked]).toEqual([1, 1]);
  slow.release();
  other.release();
  expect(await readers).toEqual(["map", "map"]);
  expect(await elsewhere).toBe("other");
});

test("a make that fails keeps nothing: its readers are told, and the next one makes it again", async () => {
  const cache = edgeCache(manualClock(0));
  let asked = 0;
  const failing = async () => {
    asked += 1;
    throw new Error("away");
  };
  const readers = [cache.keep("k", 10, failing), cache.keep("k", 10, failing)];
  for (const reader of readers) await expect(reader).rejects.toThrow("away");
  expect(asked).toBe(1);
  expect(await cache.keep("k", 10, async () => "back")).toBe("back");
});

test("forgets the keys that start so, and keeps nothing a make under way then answers", async () => {
  const cache = edgeCache(manualClock(0));
  await cache.keep("feed?a", 60, async () => "old");
  await cache.keep("clusters national", 10, async () => "map");
  const before = held("read before");
  const under = cache.keep("feed?b", 60, before.make);
  cache.forget("feed");
  expect(await cache.keep("feed?a", 60, async () => "new")).toBe("new");
  expect(await cache.keep("clusters national", 10, async () => "other")).toBe("map");
  // A reader after the forget makes its own, and what the make under way answers is not kept.
  const after = held("read after");
  const next = cache.keep("feed?b", 60, after.make);
  expect(after.make.asked).toBe(1);
  after.release();
  expect(await next).toBe("read after");
  before.release();
  expect(await under).toBe("read before");
  expect(await cache.keep("feed?b", 60, async () => "again")).toBe("read after");
  cache.forget("");
  expect(await cache.keep("clusters national", 10, async () => "other")).toBe("other");
});

test("a make under way when its key was forgotten, failing, leaves the one after it alone", async () => {
  const cache = edgeCache(manualClock(0));
  let fail = () => {};
  const failing = cache.keep(
    "k",
    10,
    () =>
      new Promise<string>((_resolve, reject) => {
        fail = () => reject(new Error("away"));
      }),
  );
  cache.forget("k");
  const after = held("fresh");
  const first = cache.keep("k", 10, after.make);
  fail();
  await expect(failing).rejects.toThrow("away");
  const second = cache.keep("k", 10, after.make);
  expect(after.make.asked).toBe(1);
  after.release();
  expect([await first, await second]).toEqual(["fresh", "fresh"]);
});

test("holds only so many: past them the oldest kept goes", async () => {
  const cache = edgeCache(manualClock(0), 2);
  await cache.keep("a", 60, async () => "a1");
  await cache.keep("b", 60, async () => "b1");
  await cache.keep("c", 60, async () => "c1");
  expect(await cache.keep("b", 60, async () => "b2")).toBe("b1");
  expect(await cache.keep("c", 60, async () => "c2")).toBe("c1");
  expect(await cache.keep("a", 60, async () => "a2")).toBe("a2");
});

test("a key made again counts as the newest kept", async () => {
  const clock = manualClock(0);
  const cache = edgeCache(clock, 3);
  await cache.keep("a", 60, async () => "a1");
  await cache.keep("b", 60, async () => "b1");
  clock.advance(60_000);
  await cache.keep("a", 60, async () => "a2");
  await cache.keep("c", 60, async () => "c1");
  await cache.keep("d", 60, async () => "d1");
  expect(await cache.keep("a", 60, async () => "a3")).toBe("a2");
});
