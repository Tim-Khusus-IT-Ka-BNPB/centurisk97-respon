import { describe, expect, test } from "vitest";
import { edgeCache } from "../adapters/cache/edgeCache";
import { keptPage } from "./keptPages";

const ORIGIN = "https://respon.uji";

// A page that shows all it was asked with, so whatever of one visitor reached it would be seen by the next.
function site(answer: (request: Request) => Response | Promise<Response> = shown) {
  const time = { now: 0 };
  const kept = edgeCache({ now: () => time.now });
  let drawn = 0;
  const ask = async (path: string, headers: Record<string, string> = {}, method = "GET", origin = ORIGIN) => {
    const response = await keptPage(
      kept,
      origin,
      new Request(`${ORIGIN}${path}`, { method, headers }),
      async (asked) => {
        drawn++;
        return answer(asked);
      },
    );
    return { status: response.status, headers: response.headers, text: await response.text() };
  };
  return { ask, kept, time, drawn: () => drawn };
}

const shown = (request: Request) =>
  new Response(JSON.stringify([request.url, ...[...request.headers].sort()]), { headers: { "x-page": "1" } });

const times = async (path: string, headers?: Record<string, string>, method?: string) => {
  const { ask, drawn } = site();
  await ask(path, headers, method);
  await ask(path, headers, method);
  return drawn();
};

describe("which pages are kept", () => {
  test.each([
    "/",
    "/_root.data",
    "/_root.data?_routes=routes/home",
    "/report",
    "/report?emergency=1",
    "/feed",
    "/feed.data?_routes=routes/feed",
    "/feed?hazard=flood&period=7",
    "/feed?mode=peringatan",
    "/info",
    "/info?regency=11.08",
    "/numbers",
    "/prepare",
    "/help",
    "/about",
    "/privacy",
    "/offline",
  ])("%s is drawn once", async (path) => expect(await times(path)).toBe(1));

  test.each([
    // A person's own, what residents wrote, the officers', and addresses of no page.
    "/reports",
    "/reports/LA-010126-01",
    "/report/0190",
    "/emergency",
    "/missing",
    "/feed/0123456789abcdef",
    "/desk",
    "/desk.data",
    "/cases/join/abc",
    "/constructor",
    "/feed/",
    // A query that is unknown, wrong, given twice, or another page's.
    "/?profile=1",
    "/report?profile=1",
    "/report?emergency=2",
    "/report?village=1108012001",
    "/feed?hazard=ghost",
    "/feed?hazard=flood&hazard=flood",
    "/feed?period=30",
    "/feed?constructor=1",
    "/info?q=lhoksukon",
    "/info?regency=11.08.01",
    "/help?q=banjir",
    "/feed.data?_routes=routes/feedCard",
    "/feed?_routes=routes/feed",
  ])("%s is drawn for each", async (path) => expect(await times(path)).toBe(2));

  test("only a read is kept", async () => {
    expect([await times("/report", {}, "POST"), await times("/report", {}, "HEAD")]).toEqual([2, 2]);
  });

  test("a visitor who carries anything but a theme and a language is drawn for alone", async () => {
    expect(await times("/", { cookie: "theme=dark; bahasa=jv" })).toBe(1);
    expect(await times("/", { cookie: "" })).toBe(1);
    expect(await times("/", { cookie: "theme=dark; perangkat=rahasia" })).toBe(2);
    expect(await times("/", { cookie: "mytheme=dark" })).toBe(2);
    expect(await times("/", { authorization: "Bearer rahasia" })).toBe(2);
  });
});

describe("what a kept page is drawn from", () => {
  test("nothing of the visitor but the theme, the language and the address counted", async () => {
    const { ask } = site();
    const first = await ask("/", {
      "x-client-address": "203.0.113.1",
      "x-client-area": "Lhoksukon",
      "user-agent": "Ponsel",
      cookie: "bahasa=jv; theme=dark",
    });
    expect(JSON.parse(first.text)).toEqual([
      `${ORIGIN}/`,
      ["cookie", "theme=dark; bahasa=jv"],
      ["x-client-address", "203.0.113.1"],
    ]);
  });

  test("each theme, language, address of the site and filter has its own", async () => {
    const { ask, drawn } = site();
    await ask("/feed");
    // The same page: a language not offered is Indonesian, and an order of the filters says nothing.
    await ask("/feed", { cookie: "theme=light; bahasa=xx" });
    expect(drawn()).toBe(1);
    await ask("/feed", { cookie: "theme=dark" });
    await ask("/feed", { cookie: "bahasa=jv" });
    await ask("/feed", {}, "GET", "https://lain.uji");
    await ask("/feed?hazard=flood&period=7");
    expect(drawn()).toBe(5);
    await ask("/feed?period=7&hazard=flood");
    expect(drawn()).toBe(5);
  });
});

describe("how long a page is kept", () => {
  test("thirty seconds, as it was answered", async () => {
    const { ask, time, drawn } = site();
    const first = await ask("/");
    time.now = 29_999;
    const again = await ask("/");
    expect([again.text, again.status, again.headers.get("x-page")]).toEqual([first.text, 200, "1"]);
    expect(drawn()).toBe(1);
    time.now = 30_000;
    await ask("/");
    expect(drawn()).toBe(2);
  });

  test("the feed's go when the feed is forgotten; the others stay", async () => {
    const { ask, kept, drawn } = site();
    await ask("/feed");
    await ask("/feed.data");
    await ask("/info");
    kept.forget("feed");
    await ask("/info");
    expect(drawn()).toBe(3);
    await ask("/feed");
    await ask("/feed.data");
    expect(drawn()).toBe(5);
  });

  test("a page that failed, moved, sets a cookie or is too large is not kept, and is its asker's alone", async () => {
    const largest = 1024 * 1024;
    for (const [answer, status] of [
      [() => new Response("gagal", { status: 503 }), 503],
      [() => new Response(null, { status: 302, headers: { location: "/report" } }), 302],
      [() => new Response("kue", { headers: { "set-cookie": "a=1" } }), 200],
      [() => new Response("x".repeat(largest + 1)), 200],
    ] as const) {
      const { ask, drawn } = site(answer);
      const both = await Promise.all([ask("/"), ask("/")]);
      expect(both.map((one) => one.status)).toEqual([status, status]);
      await ask("/");
      expect(drawn()).toBe(3);
    }
    const { ask, drawn } = site(() => new Response("x".repeat(largest)));
    await ask("/");
    await ask("/");
    expect(drawn()).toBe(1);
  });

  test("a hundred at once wait for one drawing; one that broke breaks for its asker alone", async () => {
    const { ask, drawn } = site();
    await Promise.all(Array.from({ length: 100 }, () => ask("/")));
    expect(drawn()).toBe(1);
    let asked = 0;
    const broken = site(() => {
      if (++asked === 1) throw new Error("rusak");
      return new Response("utuh");
    });
    const [first, second] = await Promise.allSettled([broken.ask("/"), broken.ask("/")]);
    expect([first?.status, second?.status]).toEqual(["rejected", "fulfilled"]);
  });
});
