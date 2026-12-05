import { expect, test } from "vitest";
import { ask, cacheNames, caches, ends, hang, kept, PAGES, page, post, sw } from "../testing/serviceWorker";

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
