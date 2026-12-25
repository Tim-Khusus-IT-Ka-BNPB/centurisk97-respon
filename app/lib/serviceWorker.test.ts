import { expect, test, vi } from "vitest";
import {
  ask,
  at,
  cacheNames,
  caches,
  ends,
  hang,
  install,
  kept,
  PAGES,
  page,
  post,
  push,
  sw,
} from "../testing/serviceWorker";

// The service worker answering pages, taps, the router's map and forms, run in its sandbox.
test("a page whose line drops mid-download leaves the copy kept before in place", async () => {
  await (await caches.open(PAGES)).put("/about", page("<p>kept before</p>"));
  // The page starts arriving, then the line drops.
  sw.network = async () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("<p>half a pa"));
          controller.error(new TypeError("network lost"));
        },
      }),
      { headers: { "content-type": "text/html" } },
    );
  await ask("/about", "navigate");
  expect(await kept("/about")).toBe("<p>kept before</p>");
  // Whole, the new page takes its place.
  sw.network = async () => page("<p>new</p>");
  await ask("/about", "navigate");
  expect(await kept("/about")).toBe("<p>new</p>");
});

test("unreached, the router's map is the one kept for that build, or the page loads whole", async () => {
  const map = { "routes/about": { id: "routes/about", module: "/assets/about.js" } };
  sw.network = async (url) =>
    url.includes("/__manifest") ? Response.json(map) : new Response("export {}", { status: 200 });
  expect(await (await ask("/__manifest?paths=%2Fabout&version=v1"))?.json()).toEqual(map);
  sw.network = async () => {
    throw new TypeError("Failed to fetch");
  };
  expect(await (await ask("/__manifest?paths=%2Fhelp&version=v1"))?.json()).toEqual(map);
  const other = await ask("/__manifest?paths=%2Fhelp&version=v2");
  expect([other?.status, other?.headers.get("X-Remix-Reload-Document")]).toEqual([204, "true"]);
});

test("unreached, a tap to a public page loads it whole; the report's own pages stay as they fail", async () => {
  for (const path of ["/numbers.data", "/info.data?regency=11.08&_routes=routes%2Finfo"]) {
    const answer = await ask(path);
    expect(answer?.status).toBe(204);
    expect(answer?.headers.get("X-Remix-Redirect")).toBe(path.replace(".data", "").replace(/&_routes=.*$/, ""));
  }
  sw.network = async () => new Response("down", { status: 503 });
  expect((await ask("/_root.data"))?.headers.get("X-Remix-Redirect")).toBe("/");
  sw.network = async () => {
    throw new TypeError("Failed to fetch");
  };
  await expect(ask("/report.data")).resolves.toBeUndefined();
});

test("a tap to a page with signal keeps that page whole, with the map of every public page", async () => {
  sw.network = async (url) => {
    if (url.includes("/__manifest")) return Response.json({ "routes/help": { module: "/assets/help.js" } });
    if (url.endsWith(".data")) return new Response("data");
    if (url.endsWith(".js")) return new Response("export {}");
    // A topic's media path in the page's words is no built file, and is never fetched.
    if (url.includes("/assets/media/")) throw new Error(`asked for ${url}`);
    return page(
      '<script src="/assets/manifest-abc123.js"></script><p>help</p><img src="/assets/media/content/Tanah/x.png">',
    );
  };
  expect(await (await ask("/help.data"))?.text()).toBe("data");
  expect(await kept("/help")).toContain("<p>help</p>");
  expect(await kept("/assets/help.js")).toBe("export {}");
  expect(await kept("/__manifest?version=abc123")).toContain("routes/help");
});

test("tapped again soon, a page is not read whole again; one that names a reporter always is", async () => {
  const read: string[] = [];
  sw.network = async (url) => {
    const { pathname, search } = new URL(url);
    if (pathname.endsWith(".data")) return new Response("data");
    read.push(pathname + search);
    return page(`<p>${pathname}</p>`);
  };
  const tapped = async (path: string) => {
    read.length = 0;
    await ask(path);
    return read;
  };
  expect(await tapped("/help.data")).toEqual(["/help"]);
  expect(await tapped("/help.data")).toEqual([]);
  expect(await tapped("/reports.data")).toEqual(["/reports"]);
  expect(await tapped("/reports.data")).toEqual(["/reports"]);
  // Another place's days are another page.
  expect(await tapped("/info.data?regency=11.08")).toEqual(["/info?regency=11.08"]);
  expect(await tapped("/info.data?regency=11.09")).toEqual(["/info?regency=11.09"]);
  expect(await tapped("/info.data?regency=11.08")).toEqual([]);
  // Read whole in another language or theme from now on.
  for (const path of ["/language", "/theme.data"]) {
    await post(path, { back: "/help" });
    expect(await tapped("/help.data"), path).toEqual(["/help"]);
    expect(await tapped("/help.data"), path).toEqual([]);
  }
  // A copy no longer kept, or ten minutes old, is read again.
  await (await caches.open(PAGES)).delete("/help");
  expect(await tapped("/help.data")).toEqual(["/help"]);
  const { keptAt } = sw.scope.self as { keptAt: Map<string, number> };
  keptAt.set("/help", (keptAt.get("/help") as number) - 10 * 60_000);
  expect(await tapped("/help.data")).toEqual(["/help"]);
});

test("on a line that is up but dead, the copy kept is shown after a few seconds and renewed by what still comes", async () => {
  const cache = await caches.open(PAGES);
  for (const path of ["/numbers", "/about", "/help"]) await cache.put(path, page(`<head></head><p>${path} kept</p>`));
  const slowly = async (url: string) => {
    await new Promise((later) => setTimeout(later, 40));
    return page(`<head></head><p>${new URL(url).pathname} new</p>`);
  };
  const opened = async (path: string) => {
    sw.waits = [];
    const answer = await ask(path, "navigate");
    return [await answer?.text(), sw.waits[0]];
  };
  sw.network = slowly;
  const mark = '<head><meta name="respon-kept" content="1"></head>';
  expect(await opened("/about")).toEqual([`${mark}<p>/about kept</p>`, 6_000]);
  expect(await kept("/about")).toBe("<head></head><p>/about new</p>");
  // The page after it does not wait as long; the numbers never do. One that answers in time ends that.
  expect(await opened("/help")).toEqual([`${mark}<p>/help kept</p>`, 2_000]);
  sw.network = async () => page("<p>in time</p>");
  expect(await opened("/help")).toEqual(["<p>in time</p>", 2_000]);
  expect(await opened("/help")).toEqual(["<p>in time</p>", 6_000]);
  sw.network = slowly;
  expect(await opened("/numbers")).toEqual([`${mark}<p>/numbers kept</p>`, 2_000]);
  // A tap loads it whole. A page not kept here is waited for, and so is one kept in the language before.
  expect((await ask("/numbers.data"))?.headers.get("X-Remix-Redirect")).toBe("/numbers");
  expect(await (await ask("/track", "navigate"))?.text()).toContain("/track new");
  await post("/language", { language: "jv" });
  expect(await (await ask("/about", "navigate"))?.text()).toBe("<head></head><p>/about new</p>");
});

test("a full phone keeps the copies it has when a new one is refused", async () => {
  const cache = await caches.open(PAGES);
  const paths = ["/reports", "/info?regency=11.08"];
  for (const path of paths) await cache.put(path, page(`<p>${path} kept</p>`));
  sw.network = async () => page("<p>new</p>");
  const refused = vi.spyOn(caches, "open").mockImplementation(async () => ({
    ...cache,
    put: async () => {
      throw new DOMException("full", "QuotaExceededError");
    },
  }));
  for (const path of paths) {
    expect(await (await ask(path, "navigate"))?.text()).toBe("<p>new</p>");
    expect(await kept(path)).toBe(`<p>${path} kept</p>`);
  }
  refused.mockRestore();
});

test("another language or theme picked, the pages kept before they were visited are read again in it", async () => {
  const cache = await caches.open(PAGES);
  const paths = ["/offline", "/prepare", "/numbers"];
  for (const path of paths) await cache.put(path, page("<p>id</p>"));
  sw.network = async () => page("<p>jv</p>");
  await post("/language", { language: "jv" });
  expect(await Promise.all(paths.map(kept))).toEqual(["<p>jv</p>", "<p>jv</p>", "<p>jv</p>"]);
  // Out of reach, they stay as they are.
  sw.network = async () => {
    throw new TypeError("Failed to fetch");
  };
  await post("/theme", { theme: "dark" });
  expect(await Promise.all(paths.map(kept))).toEqual(["<p>jv</p>", "<p>jv</p>", "<p>jv</p>"]);
});

test("a theme picked while a page is still being kept: the copy kept is the one in the new theme, whichever comes last", async () => {
  for (const late of ["old", "new"]) {
    let theme = "light";
    const landed: { [name: string]: () => void } = {};
    sw.network = async (url) => {
      if (url.endsWith(".data")) return new Response("data");
      const html = `<p>${theme}</p>`;
      if (!url.endsWith("/help")) return page(html);
      await new Promise<void>((land) => {
        landed[theme] = land;
      });
      return page(html);
    };
    const opened = ask("/help.data");
    await vi.waitUntil(() => landed.light);
    await new Promise((later) => setTimeout(later, 2));
    theme = "dark";
    await post("/theme", { theme });
    const anew = ask("/help.data");
    await vi.waitUntil(() => landed.dark);
    const [first, second] = late === "old" ? (["dark", "light"] as const) : (["light", "dark"] as const);
    landed[first]?.();
    await (first === "dark" ? anew : opened);
    landed[second]?.();
    await Promise.all([opened, anew]);
    expect(await kept("/help"), `the ${late} one last`).toBe("<p>dark</p>");
    await (await caches.open(PAGES)).delete("/help");
  }
});

test("a part of the map the router asked for first never stops the whole map and its files", async () => {
  const part = { "routes/info": { module: "/assets/info.js" } };
  const whole = { ...part, "routes/numbers": { module: "/assets/numbers.js" } };
  sw.network = async (url) => {
    if (url.includes("/__manifest")) return Response.json(url.includes("%2Fnumbers") ? whole : part);
    if (url.endsWith(".data")) return new Response("data");
    if (url.endsWith(".js")) return new Response("export {}");
    return page('<script src="/assets/manifest-abc123.js"></script><p>help</p>');
  };
  await ask("/__manifest?paths=%2Finfo&version=abc123");
  await ask("/help.data");
  expect(await kept("/assets/numbers.js")).toBe("export {}");
  expect(await kept("/__manifest?version=abc123")).toContain("routes/numbers");
});

test("parts of the map that arrive together are all kept", async () => {
  sw.network = async (url) => Response.json({ [`routes/${new URL(url).searchParams.get("paths")?.slice(1)}`]: {} });
  await Promise.all(["about", "help", "info", "feed"].map((path) => ask(`/__manifest?paths=%2F${path}&version=v1`)));
  expect(Object.keys(JSON.parse((await kept("/__manifest?version=v1")) ?? "{}")).sort()).toEqual([
    "routes/about",
    "routes/feed",
    "routes/help",
    "routes/info",
  ]);
});

test("a page whose map hangs or whose route file breaks is kept all the same, by a tap or a load (R4, R9)", async () => {
  sw.network = async (url, init) => {
    const path = new URL(url).pathname;
    if (path === "/__manifest") return hang(init);
    if (path.endsWith(".data")) return new Response("data");
    if (path.includes(".")) return new Response("export {}");
    return page(`<script src="/assets/manifest-abc123.js"></script><p>${path.slice(1)}</p>`);
  };
  expect(await ends(ask("/help.data"))).toBe("ended");
  expect(await kept("/help")).toContain("<p>help</p>");
  expect(await ends(ask("/about", "navigate"))).toBe("ended");
  expect(await kept("/about")).toContain("<p>about</p>");
});

test("behind the proxy, a stopped service's 502, 504 or empty 503 gives the kept copy or the no signal page (N2)", async () => {
  const cache = await caches.open(PAGES);
  await cache.put("/offline", page("<p>no signal</p>"));
  await cache.put("/about", page("<p>about kept</p>"));
  for (const status of [502, 504, 503]) {
    sw.network = async () => new Response(status === 503 ? null : "Bad Gateway", { status });
    expect(await (await ask("/about", "navigate"))?.text(), `${status}`).toContain("about kept");
    // Never kept: one that is never kept, and one that could be.
    expect(await (await ask("/missing", "navigate"))?.text(), `${status}`).toContain("no signal");
    expect(await (await ask("/help", "navigate"))?.text(), `${status}`).toContain("no signal");
  }
  // The service's own page saying it failed is shown as it is.
  sw.network = async () => new Response("<p>failed</p>", { status: 503, headers: { "content-type": "text/html" } });
  expect(await (await ask("/missing", "navigate"))?.text()).toContain("<p>failed</p>");
});

test("a reporter removed from the phone takes the kept Laporan saya, one-tap page and home with them (R7)", async () => {
  const cache = await caches.open(PAGES);
  for (const path of ["/reports", "/emergency", "/", "/about"]) await cache.put(path, page(`<p>${path}</p>`));
  await post("/report.data", { action: "removeProfileAsk" });
  expect(await kept("/reports")).toBe("<p>/reports</p>");
  await post("/report.data", { action: "removeProfile" });
  for (const path of ["/reports", "/emergency", "/"]) expect(await kept(path), path).toBeUndefined();
  expect(await kept("/about")).toBe("<p>/about</p>");
  expect(cacheNames()).toEqual([PAGES]);
});

test("a reporter removed while a new worker installs leaves no copy in any version's cache (R7)", async () => {
  // The new worker's install has kept the pages, or carried them over, into its own cache already.
  const installing = "lapor-999-pages";
  const other = "other-site-pages";
  for (const name of [PAGES, installing, other]) {
    const cache = await caches.open(name);
    for (const path of ["/reports", "/emergency", "/", "/about"]) await cache.put(path, page(`<p>${name}${path}</p>`));
  }
  await post("/report", { action: "removeProfile" });
  for (const name of [PAGES, installing]) {
    const cache = await caches.open(name);
    for (const path of ["/reports", "/emergency", "/"])
      expect(await cache.match(path), `${name}${path}`).toBeUndefined();
    expect(await (await cache.match("/about"))?.text()).toBe(`<p>${name}/about</p>`);
  }
  // A cache that is not this worker's is left as it is.
  expect(await (await (await caches.open(other)).match("/reports"))?.text()).toBe(`<p>${other}/reports</p>`);
  expect(cacheNames()).toEqual([PAGES, installing, other]);
});

// A reporter removed while a page that names them is on its way: the removal is answered by the worker in
// charge, and the page arrives after it. `held` says when its line may finish.
function removalRace() {
  let release: () => void = () => undefined;
  const held = new Promise<void>((done) => {
    release = done;
  });
  const asked = new Set<string>();
  const remove = async (until: number) => {
    while (asked.size < until) await new Promise((next) => setTimeout(next, 1));
    await post("/report", { action: "removeProfile" });
    release();
  };
  return { held, asked, remove };
}
const named = (path: string) =>
  page(`<script src="/assets${path === "/" ? "/home" : path}.js"></script><p>Uji Satu</p>`);

test("a page an install fetched before a removal is not kept after it (R7, Kia D7)", async () => {
  // The new worker fetches the home and the one-tap page while the reporter is still known; their files come late.
  const race = removalRace();
  sw.network = async (url) => {
    const path = new URL(url).pathname;
    if (path.startsWith("/assets/")) return race.held.then(() => new Response("export {}"));
    if (path === "/offline") return page("<p>no signal</p>");
    if (path !== "/" && path !== "/emergency") throw new TypeError("Failed to fetch");
    race.asked.add(path);
    return named(path);
  };
  await Promise.all([install(), race.remove(2)]);
  for (const path of ["/emergency", "/"]) expect(await kept(path), path).toBeUndefined();
  expect(await kept("/offline")).toBe("<p>no signal</p>");
});

test("a home whose copy arrives after a removal is not kept, nor the one-tap page it fetched (R7)", async () => {
  const cache = await caches.open(PAGES);
  for (const path of ["/reports", "/emergency", "/"]) await cache.put(path, page(`<p>old ${path}</p>`));
  const race = removalRace();
  sw.network = async (url) => {
    const path = new URL(url).pathname;
    if (path.startsWith("/assets/")) return race.held.then(() => new Response("export {}"));
    if (path !== "/" && path !== "/emergency") throw new TypeError("Failed to fetch");
    race.asked.add(path);
    if (path === "/emergency") return named(path);
    // The home's headers come at once; its body only after the removal.
    const body = new ReadableStream({
      start: async (controller) => {
        await race.held;
        controller.enqueue(new TextEncoder().encode("<p>home of Uji Satu</p>"));
        controller.close();
      },
    });
    return new Response(body, { headers: { "content-type": "text/html" } });
  };
  await Promise.all([ask("/", "navigate"), race.remove(2)]);
  for (const path of ["/reports", "/emergency", "/"]) expect(await kept(path), path).toBeUndefined();
});

test("a removal on a full phone drops the pages all the same, its mark refused (R7)", async () => {
  const cache = await caches.open(PAGES);
  for (const path of ["/reports", "/emergency", "/", "/about"]) await cache.put(path, page(`<p>${path}</p>`));
  // The phone's storage is full: the mark's put is refused, as the Cache API refuses a put over quota.
  const open = caches.open;
  const full = vi.spyOn(caches, "open").mockImplementation(async (name) => {
    const store = await open(name);
    const put: typeof store.put = async (key, response) => {
      if (at(key).endsWith("/__removed")) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      return store.put(key, response);
    };
    return { ...store, put };
  });
  try {
    await post("/report", { action: "removeProfile" });
  } finally {
    full.mockRestore();
  }
  for (const path of ["/reports", "/emergency", "/"]) expect(await kept(path), path).toBeUndefined();
  expect(await kept("/about")).toBe("<p>/about</p>");
});

test("a mark ahead of the clock, the clock set back since, does not stop the pages being kept (R7)", async () => {
  await (await caches.open(PAGES)).put("/__removed", new Response(String(Date.now() + 3_600_000)));
  sw.network = async (url) => {
    if (new URL(url).pathname !== "/") throw new TypeError("Failed to fetch");
    return page("<p>home</p>");
  };
  await ask("/", "navigate");
  expect(await kept("/")).toBe("<p>home</p>");
});

test("a copy of a page that names a reporter, kept with no fetch time, goes while a removal mark stands (R7)", async () => {
  const cache = await caches.open(PAGES);
  await cache.put("/__removed", new Response(String(Date.now() - 60_000)));
  const keepAt = sw.scope.keepAt as (into: typeof cache, key: string, response: Response) => Promise<void>;
  await keepAt(cache, "/reports", page("<p>Laporan saya of Uji Satu</p>"));
  expect(await kept("/reports")).toBeUndefined();
  // A page that names no one is kept whatever the mark says.
  await keepAt(cache, "/about", page("<p>about</p>"));
  expect(await kept("/about")).toBe("<p>about</p>");
});

test.each([
  ["/info?regency=11.08", "/info?regency=11.08"],
  ["//example.test/info", "/info"],
  ["/\\example.test/info", "/info"],
  ["/\t/example.test/info", "/info"],
  ["/\n/example.test/info", "/info"],
  ["//", "/info"],
  ["https://example.test/", "/info"],
  [undefined, "/info"],
])("a warning that names %s opens %s, only ever a page of this site", async (url, opened) => {
  expect(await push({ title: "Uji", url })).toEqual([{ title: "Uji", url: opened }]);
});
