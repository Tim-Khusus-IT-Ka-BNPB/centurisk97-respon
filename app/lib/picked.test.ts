import { renderHook } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

// Each test starts as a page just come: nothing picked on it yet.
let picks: typeof import("./picked");
const posts: { path: string; body: string; init: RequestInit; answer: (with_: unknown) => void }[] = [];
beforeEach(async () => {
  vi.resetModules();
  posts.length = 0;
  vi.stubGlobal("fetch", (path: string, init: RequestInit = {}) => {
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    init.signal?.addEventListener("abort", () => reject(new DOMException("stopped", "AbortError")));
    posts.push({ path, body: String(init.body), init, answer: resolve });
    return promise;
  });
  picks = await import("./picked");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// What a manual redirect looks like to the page: the service led back, and says no more.
const LED_BACK = { type: "opaqueredirect", status: 0 };
const REFUSED = { type: "basic", status: 503 };
const shown = () => renderHook(() => picks.usePicked());
const settle = () => act(async () => undefined);

test("a theme shows from the press on, posted as its form posts it, and stays once it is kept", async () => {
  const { result } = shown();
  expect(result.current).toEqual({});
  const kept = picks.pickTheme("dark");
  await settle();
  expect(result.current.theme).toBe("dark");
  expect(posts.map(({ path, body, init }) => [path, body, init.method, init.redirect])).toEqual([
    ["/theme", "theme=dark", "POST", "manual"],
  ]);
  posts[0]?.answer(LED_BACK);
  expect(await kept).toBe(true);
  expect(result.current.theme).toBe("dark");
});

test.each([
  ["an answer that is an error", (post: (typeof posts)[number]) => post.answer(REFUSED)],
  ["a page in place of the way back", (post: (typeof posts)[number]) => post.answer({ type: "basic", status: 200 })],
  ["a dropped line", (post: (typeof posts)[number]) => post.answer(Promise.reject(new TypeError("Load failed")))],
])("with %s the theme goes back to the last one kept", async (_why, end) => {
  const { result } = shown();
  const first = picks.pickTheme("dark");
  await settle();
  posts[0]?.answer(LED_BACK);
  await first;
  const second = picks.pickTheme("light");
  await settle();
  expect(result.current.theme).toBe("light");
  end(posts[1] as (typeof posts)[number]);
  expect(await second).toBe(false);
  await settle();
  expect(result.current.theme).toBe("dark");
});

test("a line that never answers is given up, and its post with it", async () => {
  vi.useFakeTimers();
  const { result } = shown();
  const kept = picks.pickTheme("dark");
  await act(() => vi.advanceTimersByTimeAsync(15_000));
  expect(await kept).toBe(false);
  expect(posts[0]?.init.signal?.aborted).toBe(true);
  // Nothing kept on this page yet: the server's own word stands again.
  expect(result.current.theme).toBeUndefined();
});

test("two quick presses go one after the other, and the last one is what stands", async () => {
  const { result } = shown();
  const first = picks.pickTheme("dark");
  const second = picks.pickTheme("light");
  await settle();
  expect(posts.map((post) => post.body)).toEqual(["theme=dark"]);
  // The first could not be kept: the second, still on its way, is not taken back.
  posts[0]?.answer(REFUSED);
  expect(await first).toBe(false);
  await settle();
  expect(result.current.theme).toBe("light");
  expect(posts.map((post) => post.body)).toEqual(["theme=dark", "theme=light"]);
  posts[1]?.answer(LED_BACK);
  expect(await second).toBe(true);
  expect(result.current.theme).toBe("light");
});

test("a language is picked only once it is kept and the page comes in it; if not, the one before is kept again", async () => {
  document.documentElement.lang = "ace";
  const { result, unmount } = shown();
  const theme = picks.pickTheme("dark");
  await settle();
  posts[0]?.answer(LED_BACK);
  await theme;
  const sent = () => posts.splice(0);
  sent();
  const lost = picks.pickLanguage("jv", "/help");
  const [refused] = sent();
  refused?.answer(REFUSED);
  expect(await lost).toBe(false);
  // Taken back, whether it was kept or not: the next page comes in the language this one is in.
  expect(sent().map(({ path, body }) => [path, body])).toEqual([["/language", "language=ace"]]);
  const unread = picks.pickLanguage("jv", "/help");
  sent()[0]?.answer(LED_BACK);
  await settle();
  sent()[0]?.answer({ status: 503, headers: new Headers() });
  expect(await unread).toBe(false);
  expect(sent().map(({ path, body }) => [path, body])).toEqual([["/language", "language=ace"]]);
  const kept = picks.pickLanguage("jv", "/help");
  const [press] = sent();
  expect([press?.path, press?.body]).toEqual(["/language", "language=jv"]);
  press?.answer(LED_BACK);
  await settle();
  const [read] = sent();
  expect(read?.path).toBe("/help.data");
  read?.answer({ status: 200, headers: new Headers({ "X-Remix-Response": "yes" }) });
  expect(await kept).toBe(true);
  expect([sent(), result.current]).toEqual([[], { theme: "dark" }]);
  unmount();
});
