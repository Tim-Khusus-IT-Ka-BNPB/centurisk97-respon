import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { beforeEach, expect, test } from "vitest";

// The service worker (public/sw.js) run as the browser runs it, with its cache and the network stood in.
const ORIGIN = "http://localhost";
const source = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");
// The cache this version keeps its pages in.
const PAGES = `${/const VERSION = "([^"]+)"/.exec(source)?.[1]}-pages`;

type Listener = (event: unknown) => void;
let listeners: Map<string, Listener>;
let stores: Map<string, Map<string, Response>>;
let network: (url: string, init?: RequestInit) => Promise<Response>;

// A fetched answer names the address it came from, and the cache keeps that name.
const withUrl = (response: Response, url: string) => Object.defineProperty(response, "url", { value: url });
const at = (key: string | Request) => new URL(typeof key === "string" ? key : key.url, ORIGIN).href;
const store = (name: string) => {
  const entries = stores.get(name) ?? new Map<string, Response>();
  stores.set(name, entries);
  return {
    put: async (key: string | Request, response: Response) => {
      // Like the browser, the cache reads the whole body before it holds the copy.
      const body = await response.arrayBuffer();
      entries.set(
        at(key),
        withUrl(new Response(body, { status: response.status, headers: response.headers }), response.url),
      );
    },
    delete: async (key: string | Request) => entries.delete(at(key)),
    keys: async () => [...entries.keys()].map((url) => new Request(url)),
    match: async (key: string | Request) => {
      const hit = entries.get(at(key));
      return hit && withUrl(hit.clone(), hit.url);
    },
  };
};
const caches = {
  open: async (name: string) => store(name),
  keys: async () => [...stores.keys()],
  match: async (key: string | Request) => {
    for (const entries of stores.values()) {
      const hit = entries.get(at(key));
      if (hit) return withUrl(hit.clone(), hit.url);
    }
    return undefined;
  },
};

beforeEach(() => {
  listeners = new Map();
  stores = new Map();
  network = async () => {
    throw new TypeError("Failed to fetch");
  };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: async () => undefined,
  };
  runInNewContext(source, {
    self,
    caches,
    fetch: async (input: string | Request, init?: RequestInit) => {
      const response = await network(at(input), init);
      return response.url === "" ? withUrl(response, at(input)) : response;
    },
    AbortController,
    // The worker's ten seconds pass in a few milliseconds here.
    setTimeout: (run: () => void) => setTimeout(run, 5),
    clearTimeout,
    Response,
    Request,
    Headers,
    URL,
    TextDecoder,
    console,
  });
});

// A request through the worker: its answer, once everything it waits on has settled.
async function ask(path: string, mode: RequestMode = "same-origin") {
  const waits: Promise<unknown>[] = [];
  let answer: Promise<Response> | undefined;
  const request = { url: at(path), method: "GET", mode, clone: () => request };
  listeners.get("fetch")?.({
    request,
    respondWith: (response: Promise<Response>) => {
      answer = response;
    },
    waitUntil: (promise: Promise<unknown>) => waits.push(promise),
  });
  const response = await answer;
  // What it waits on may wait on more.
  for (let settled = 0; settled < waits.length; settled = waits.length) await Promise.allSettled(waits.slice(settled));
  return response;
}
const page = (html: string) => new Response(html, { headers: { "content-type": "text/html" } });
const kept = async (path: string) => (await caches.match(path))?.text();

test("a page whose line drops mid-download leaves the copy kept before in place", async () => {
  await (await caches.open(PAGES)).put("/about", page("<p>kept before</p>"));
  // The page starts arriving, then the line drops.
  network = async () =>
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
  network = async () => page("<p>new</p>");
  await ask("/about", "navigate");
  expect(await kept("/about")).toBe("<p>new</p>");
});

test("unreached, the router's map is the one kept for that build, or the page loads whole", async () => {
  const map = { "routes/about": { id: "routes/about", module: "/assets/about.js" } };
  network = async (url) =>
    url.includes("/__manifest") ? Response.json(map) : new Response("export {}", { status: 200 });
  expect(await (await ask("/__manifest?paths=%2Fabout&version=v1"))?.json()).toEqual(map);
  network = async () => {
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
  network = async () => new Response("down", { status: 503 });
  expect((await ask("/_root.data"))?.headers.get("X-Remix-Redirect")).toBe("/");
  network = async () => {
    throw new TypeError("Failed to fetch");
  };
  await expect(ask("/report.data")).resolves.toBeUndefined();
});

test("a tap to a page with signal keeps that page whole, with the map of every public page", async () => {
  network = async (url) => {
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
  network = async (url) => {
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
  network = async (url) => Response.json({ [`routes/${new URL(url).searchParams.get("paths")?.slice(1)}`]: {} });
  await Promise.all(["about", "help", "info", "feed"].map((path) => ask(`/__manifest?paths=%2F${path}&version=v1`)));
  expect(Object.keys(JSON.parse((await kept("/__manifest?version=v1")) ?? "{}")).sort()).toEqual([
    "routes/about",
    "routes/feed",
    "routes/help",
    "routes/info",
  ]);
});

// The install as the browser runs it: done once everything it waits on has settled.
async function install() {
  let work: Promise<unknown> = Promise.resolve();
  listeners.get("install")?.({ waitUntil: (promise: Promise<unknown>) => (work = promise) });
  await work;
}
const advicePage = (name: string) => page(`<script src="/assets/${name}.js"></script><p>${name}</p>`);

test("install keeps the advice and the numbers beside the home, with their files, never visited", async () => {
  network = async (url) => {
    const path = new URL(url).pathname;
    if (path.startsWith("/assets/")) return new Response("export {}");
    return advicePage(path.slice(1) || "home");
  };
  await install();
  expect(await kept("/prepare")).toContain("<p>prepare</p>");
  expect(await kept("/numbers")).toContain("<p>numbers</p>");
  expect(await kept("/assets/prepare.js")).toBe("export {}");
  expect(await kept("/")).toContain("<p>home</p>");
});

test("an advice page too slow or failing never holds install: the copy kept before carries over", async () => {
  await (await caches.open("lapor-1-pages")).put("/prepare", withUrl(advicePage("prepare-before"), at("/prepare")));
  await (await caches.open("lapor-1-pages")).put("/assets/prepare-before.js", new Response("export {}"));
  network = async (url, init) => {
    const path = new URL(url).pathname;
    if (path === "/prepare" || path === "/numbers")
      // Never answers until the worker gives up on it.
      return new Promise((_, refuse) => init?.signal?.addEventListener("abort", () => refuse(new Error("aborted"))));
    return path.startsWith("/assets/") ? new Response("export {}") : advicePage(path.slice(1) || "home");
  };
  await install();
  expect(await (await caches.open(PAGES)).match("/prepare").then((answer) => answer?.text())).toContain(
    "prepare-before",
  );
  expect(await (await caches.open(PAGES)).match("/numbers")).toBeUndefined();
  expect(await kept("/")).toContain("<p>home</p>");
});

test("a home visit with signal keeps the advice install missed, and leaves what it has", async () => {
  const asked: string[] = [];
  network = async (url) => {
    const path = new URL(url).pathname;
    asked.push(path);
    if (path.startsWith("/assets/")) return new Response("export {}");
    return advicePage(path.slice(1) || "home");
  };
  await (await caches.open(PAGES)).put("/numbers", advicePage("numbers-kept"));
  await ask("/", "navigate");
  expect(await kept("/prepare")).toContain("<p>prepare</p>");
  expect(await kept("/numbers")).toContain("numbers-kept");
  expect(asked).not.toContain("/numbers");
});

test("install keeps the home whole: its files, its stylesheet's font, the map of every page, Sigap's figures", async () => {
  network = async (url) => {
    const path = new URL(url).pathname;
    if (path === "/__manifest") return Response.json({ "routes/info": { module: "/assets/info.js", css: [] } });
    if (path === "/assets/home.css") return new Response("@font-face{src:url(/assets/font.woff2)}");
    if (path.startsWith("/assets/") || path.startsWith("/sigap/")) return new Response("file");
    if (path === "/") return page('<link href="/assets/home.css"><script src="/assets/manifest-abc123.js"></script>');
    return advicePage(path.slice(1));
  };
  await install();
  expect(await kept("/assets/home.css")).toContain("font.woff2");
  for (const file of ["/assets/font.woff2", "/assets/manifest-abc123.js", "/assets/info.js"])
    expect(await kept(file), file).toBe("file");
  expect(await kept("/__manifest?version=abc123")).toContain("routes/info");
  expect(await kept("/sigap/sapa.webp")).toBe("file");
});

test("the worker names every figure of public/sigap", () => {
  const figures = /const FIGURES =\s*"([^"]+)"/.exec(source)?.[1]?.split(" ").sort();
  const files = readdirSync(join(process.cwd(), "public/sigap"))
    .filter((file) => file.endsWith(".webp"))
    .map((file) => file.replace(/\.webp$/, ""))
    .sort();
  expect(figures).toEqual(files);
});
