import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import { beforeEach } from "vitest";

// The service worker (public/sw.js and the parts it loads) run as the browser runs it, with its cache and
// the network stood in. A test file that imports this gets a fresh worker, cache and network per test.
const ORIGIN = "http://localhost";
const read = (path: string) => readFileSync(join(process.cwd(), "public", path), "utf8");
const source = read("sw.js");
// The cache this version keeps its pages in.
export const PAGES = `${/const VERSION = "([^"]+)"/.exec(source)?.[1]}-pages`;

type Listener = (event: unknown) => void;
type Network = (url: string, init?: RequestInit) => Promise<Response>;
let listeners = new Map<string, Listener>();
let stores = new Map<string, Map<string, Response>>();
let shown: { readonly title: string; readonly url: string }[] = [];
const nothing: Network = async () => {
  throw new TypeError("Failed to fetch");
};
// What the network answers: a test sets it; by default nothing answers. `scope` is the worker's own, where a
// test can reach a helper the events do not show.
// `waits` is how long the worker asked to wait, each time.
export const sw: { network: Network; scope: Record<string, unknown>; waits: number[] } = {
  network: nothing,
  scope: {},
  waits: [],
};

// A fetched answer names the address it came from, and the cache keeps that name.
export const withUrl = (response: Response, url: string) => Object.defineProperty(response, "url", { value: url });
export const at = (key: string | Request) => new URL(typeof key === "string" ? key : key.url, ORIGIN).href;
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
export const caches = {
  open: async (name: string) => store(name),
  keys: async () => [...stores.keys()],
  delete: async (name: string) => stores.delete(name),
  match: async (key: string | Request) => {
    for (const entries of stores.values()) {
      const hit = entries.get(at(key));
      if (hit) return withUrl(hit.clone(), hit.url);
    }
    return undefined;
  },
};
export const cacheNames = () => [...stores.keys()];

beforeEach(() => {
  listeners = new Map();
  stores = new Map();
  shown = [];
  sw.network = nothing;
  sw.waits = [];
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined },
    registration: {
      showNotification: async (title: string, { data }: { data: { url: string } }) => {
        shown.push({ title, url: data.url });
      },
    },
  };
  const worker = createContext({
    self,
    caches,
    fetch: async (input: string | Request, init?: RequestInit) => {
      const response = await sw.network(at(input), init);
      return response.url === "" ? withUrl(response, at(input)) : response;
    },
    AbortController,
    // The worker's seconds pass in a few milliseconds here.
    setTimeout: (run: () => void, ms: number) => {
      sw.waits.push(ms);
      return setTimeout(run, 5);
    },
    clearTimeout,
    Response,
    Request,
    Headers,
    URL,
    TextDecoder,
    console,
  });
  // Its parts run in its own scope, one after another, as the browser runs them.
  worker.importScripts = (...paths: string[]) => {
    for (const path of paths) runInContext(read(path), worker);
  };
  runInContext(source, worker);
  sw.scope = worker;
});

// A request through the worker: its answer, once everything it waits on has settled.
export async function ask(path: string, mode: RequestMode = "same-origin", destination = "") {
  const waits: Promise<unknown>[] = [];
  let answer: Promise<Response> | undefined;
  const request = { url: at(path), method: "GET", mode, destination, clone: () => request };
  listeners.get("fetch")?.({
    request,
    respondWith: (response: Promise<Response>) => {
      answer = response;
    },
    waitUntil: (promise: Promise<unknown>) => waits.push(promise),
  });
  const response = await answer;
  // What it waits on may wait on more.
  while (waits.length > 0) await Promise.allSettled(waits.splice(0));
  return response;
}

// A form posted through the worker: it answers none, but may act on what is sent.
export async function post(path: string, fields: Record<string, string>) {
  const waits: Promise<unknown>[] = [];
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.set(name, value);
  listeners.get("fetch")?.({
    request: new Request(at(path), { method: "POST", body }),
    respondWith: () => {
      throw new Error("the worker never answers a post");
    },
    waitUntil: (promise: Promise<unknown>) => waits.push(promise),
  });
  await Promise.allSettled(waits);
}

// A warning pushed to the worker: what it shows, and the page a tap on it opens.
export async function push(message: unknown) {
  const waits: Promise<unknown>[] = [];
  listeners.get("push")?.({
    data: { json: () => message },
    waitUntil: (promise: Promise<unknown>) => waits.push(promise),
  });
  await Promise.all(waits);
  return shown;
}

// Install, then activate, as the browser runs them: each done once what it waits on has settled.
const run = async (type: "install" | "activate") => {
  let work: Promise<unknown> = Promise.resolve();
  listeners.get(type)?.({ waitUntil: (promise: Promise<unknown>) => (work = promise) });
  await work;
};
export const install = () => run("install");
export const activate = () => run("activate");

export const page = (html: string) => new Response(html, { headers: { "content-type": "text/html" } });
export const advicePage = (name: string) => page(`<script src="/assets/${name}.js"></script><p>${name}</p>`);
export const kept = async (path: string) => (await caches.match(path))?.text();
// An answer that never comes, until the worker gives up on it.
export const hang = (init?: RequestInit) =>
  new Promise<Response>((_, refuse) => init?.signal?.addEventListener("abort", () => refuse(new Error("aborted"))));
// A file whose line drops mid-download.
export const breaks = () =>
  new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("export const half"));
        controller.error(new TypeError("network lost"));
      },
    }),
  );
// Whether the work ends before the test gives up on it (the worker's own limits are milliseconds here).
export const ends = (work: Promise<unknown>) =>
  Promise.race([work.then(() => "ended"), new Promise((settle) => setTimeout(() => settle("held"), 2000))]);
