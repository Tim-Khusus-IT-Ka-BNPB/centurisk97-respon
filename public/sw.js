// The service worker of / (LR-03): a page seen before opens again with no signal, from the copy
// kept here. Pages, loaded whole or reached by a tap: the network first, the kept copy when it fails.
// Built files, whose names carry their content's hash: the kept copy first. The API is never kept.
// Raise VERSION when this file changes.
const VERSION = "lapor-16";
const KEPT = `${VERSION}-pages`;
// Kept at install: the home and the emergency page, so a report can be made with no signal. The
// emergency page is a known reporter's only: for anyone else it leads on to the report, and that is
// never kept in its place. The page that says there is no signal is kept with them, with its files.
const EMERGENCY = "/emergency";
const OFFLINE = "/offline";
const FIRST = ["/", EMERGENCY, OFFLINE];
// Only these pages are ever kept: never the desk, or a reporter's own report with its details.
// Laporan saya is this device's list, kept on this device alone.
const KEEPABLE = new Set([...FIRST, "/help", "/about", "/privacy", "/feed", "/info", "/track", "/reports"]);

// Kept at install with them: the emblem and the KRIS mark every page draws, so a page with no signal is
// drawn whole.
// Built files are kept as they are asked for, never all at install: fetching them all there held up
// a phone's first map.
const SHELL = ["/bnpb-emblem.png", "/kris-swirl.webp", "/kris-logo.webp", "/icons/192.png"];

// A page kept to open with no signal brings every built file it loads, or it opens and cannot run:
// it replaces the copy kept before only once all of them are kept, from any copy or from the server.
async function keepAssets(cache, response) {
  const html = await response.clone().text();
  // Built files sit flat in /assets/; a path under it in the page's words (an upstream topic's media) is
  // not one of them and never holds the page back.
  const assets = [...new Set(html.match(/\/assets\/[^"'\s)/]+(?=["'\s)])/g) ?? [])];
  const files = await Promise.all(
    assets.map(async (asset) => {
      const kept = await caches.match(asset);
      if (kept) return [asset, kept];
      const file = await fetch(asset).catch(() => null);
      return file?.ok ? [asset, file] : null;
    }),
  );
  if (files.includes(null)) return false;
  await Promise.all(files.map(([asset, file]) => cache.put(asset, file)));
  return true;
}
async function keepPage(cache, path, response) {
  if (await keepAssets(cache, response)) await cache.put(path, response);
}

// The copy an earlier version kept of this page, when it is the page itself and not one led on to.
async function keptBefore(path) {
  const kept = await caches.match(path);
  return kept && !kept.redirected && new URL(kept.url).pathname === path ? kept : null;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(KEPT);
      // The emblem and the KRIS mark first: every page drawn with no signal needs them.
      await Promise.all(
        SHELL.map(async (path) => {
          const response = await fetch(path).catch(() => null);
          if (response?.ok) await cache.put(path, response);
        }),
      );
      // The home's own files are kept as it loads them; the one-tap page and the no-signal page are
      // never loaded first, so they bring their files here.
      const keep = (path, response) => (path === "/" ? cache.put(path, response) : keepPage(cache, path, response));
      await Promise.all(
        FIRST.map(async (path) => {
          const response = await fetch(path, { credentials: "same-origin" }).catch(() => null);
          if (response?.ok && !response.redirected) return keep(path, response);
          // Not answered now: what an earlier version kept is carried over, so an update made on a
          // bad line takes no kept page away. A page led on elsewhere is never kept.
          if (response?.redirected) return;
          const before = await keptBefore(path);
          if (before) await keep(path, before);
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith("lapor-") && key !== KEPT) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

// Led on to the report, this phone's reporter is no longer known here and the kept page goes. A
// failed answer (the service down, too many opens) keeps the page this phone already has.
async function keepEmergency() {
  const cache = await caches.open(KEPT);
  const response = await fetch(EMERGENCY, { credentials: "same-origin" }).catch(() => null);
  if (response === null) return;
  if (response.redirected) await cache.delete(EMERGENCY);
  else if (response.ok) await keepPage(cache, EMERGENCY, response);
}

const built = (path) => SHELL.includes(path) || path.startsWith("/assets/") || /\.(?:png|svg|woff2?|css)$/.test(path);

// With no signal, a page never kept here is the page that says so, at the address asked for: never
// another page's copy.
const unreached = async () => (await caches.match(OFFLINE)) ?? Response.error();

// Help is kept whole: a search or one opened question never takes the place of the full page, so a
// search asked with no signal is answered by every question. A page of a typed search (?q=) is never
// kept here, and the server sends it with no-store, so the browser keeps no copy of it either.
const keepable = (url) => (url.pathname !== "/help" || url.search === "") && !url.searchParams.has("q");

// Info daerah and the feed show what their address asks for (a place's three days, a feed's filter), so
// each is kept per full address and a copy is only ever answered for the same address: never another
// place's forecast. Every other page is kept by its path alone.
const BY_ADDRESS = new Set(["/info", "/feed"]);
const keptKey = (url) => (BY_ADDRESS.has(url.pathname) ? `${url.pathname}${url.search}` : url.pathname);
// At most this many addresses with a query are kept per page; a new one drops the oldest.
const VIEWS_KEPT = 5;
async function keepCopy(url, response) {
  // The whole page first: a line dropped mid-page leaves the copy kept before in place.
  const body = await response
    .clone()
    .arrayBuffer()
    .catch(() => null);
  if (body === null) return;
  await keepMap(new TextDecoder().decode(body));
  const cache = await caches.open(KEPT);
  // The cache lists its copies in the order they were first put: a copy kept again keeps its place in
  // WebKit, so it is dropped first and put anew, at the end, as the newest.
  await cache.delete(keptKey(url));
  await cache.put(keptKey(url), response);
  if (!BY_ADDRESS.has(url.pathname) || url.search === "") return;
  const views = (await cache.keys()).filter((request) => {
    const kept = new URL(request.url);
    return kept.pathname === url.pathname && kept.search !== "";
  });
  await Promise.all(views.slice(0, -VIEWS_KEPT).map((request) => cache.delete(request)));
}

// The public pages a tap may lead to: those kept here, and those answered with the page that says there
// is no signal. The report's own pages are not among them: a failed read there stays on the page.
const PUBLIC = new Set([...KEEPABLE, "/numbers", "/missing", "/prepare"]);

// A page reached by a tap inside the app is read through its data (/info.data?regency=11.08, the home
// as /_root.data), never as a page. Its page is the address the data is for.
function pageOf(url) {
  if (!url.pathname.endsWith(".data")) return null;
  const page = new URL(url);
  page.pathname = url.pathname === "/_root.data" ? "/" : url.pathname.slice(0, -".data".length);
  page.searchParams.delete("_routes");
  return PUBLIC.has(page.pathname) ? page : null;
}

// Reached by a tap, the page is fetched whole beside its data and kept as a page loaded whole is, with
// every built file it loads: the same rules, the same copy.
async function keepWhole(page) {
  const response = await fetch(page.href, { credentials: "same-origin" }).catch(() => null);
  if (!response?.ok || response.redirected) return;
  if (await keepAssets(await caches.open(KEPT), response)) await keepCopy(page, response);
}

// The router reads this answer, to a page's data or to its map of pages, as "load the page whole": the
// page this worker then answers with its kept copy, or with the page that says there is no signal.
const loadWhole = (to) =>
  new Response(null, {
    status: 204,
    headers: { "X-Remix-Reload-Document": "true", ...(to === null ? {} : { "X-Remix-Redirect": to }) },
  });

// With no signal, or the service failing, a tap to a public page loads it whole, as a full load would.
async function dataOrWhole(event, page, request) {
  try {
    const response = await fetch(request);
    if (response.status >= 500) return loadWhole(`${page.pathname}${page.search}`);
    // The one-tap page is kept from the home (keepEmergency): each open of it counts against its limit.
    if (response.ok && KEEPABLE.has(page.pathname) && page.pathname !== EMERGENCY && keepable(page))
      event.waitUntil(keepWhole(page));
    return response;
  } catch {
    return loadWhole(`${page.pathname}${page.search}`);
  }
}

// Before a tap to a page it has not met, the router asks for its map of pages (/__manifest?paths=…&
// version=…). Each part it is given with signal is joined into one map per build, kept here, so with the
// service unreachable the tap still finds its page, and its data then loads it whole (dataOrWhole). With no
// map kept, the tap loads its page whole at once: the router does that for this answer.
const mapKey = (url) => `/__manifest?version=${encodeURIComponent(url.searchParams.get("version") ?? "")}`;
async function joinPart(key, response) {
  const part = await response.json().catch(() => null);
  if (part === null || typeof part !== "object") return;
  const cache = await caches.open(KEPT);
  const known = (await (await cache.match(key))?.json().catch(() => null)) ?? {};
  await cache.put(
    key,
    new Response(JSON.stringify({ ...known, ...part }), { headers: { "content-type": "application/json" } }),
  );
}
// One part joined at a time: two read at once would each write the map without the other's part.
let joining = Promise.resolve();
const joinMap = (key, response) => {
  joining = joining.then(() => joinPart(key, response)).catch(() => undefined);
  return joining;
};
// A kept page's build gets the router's map of every public page once, while there is signal: the page
// may have learned its own map before this worker was in charge of it, so no part of it passed here.
// Its own mark says it was done: a part the router asked for may already have started the map.
async function keepMap(html) {
  const version = /\/assets\/manifest-([0-9a-f]+)\.js/.exec(html)?.[1];
  if (version === undefined) return;
  const key = `/__manifest?version=${version}`;
  const done = `${key}&whole=1`;
  if (await caches.match(done)) return;
  const paths = [...PUBLIC].sort().join(",");
  const response = await fetch(`/__manifest?paths=${encodeURIComponent(paths)}&version=${version}`).catch(() => null);
  if (response?.status !== 200) return;
  // With the files of every public page, a tap with no data still runs and so loads its page whole.
  const map = await response
    .clone()
    .json()
    .catch(() => ({}));
  const files = Object.values(map).flatMap((route) => [
    route?.module,
    ...(route?.imports ?? []),
    ...(route?.css ?? []),
  ]);
  const cache = await caches.open(KEPT);
  await Promise.all(
    [...new Set(files)]
      .filter((file) => typeof file === "string" && file.startsWith("/assets/"))
      .map(async (file) => {
        if (await caches.match(file)) return;
        const kept = await fetch(file).catch(() => null);
        if (kept?.ok) await cache.put(file, kept);
      }),
  );
  await joinMap(key, response);
  await cache.put(done, new Response("1"));
}
async function mapOrWhole(event, request, url) {
  try {
    const response = await fetch(request);
    if (response.status === 200) event.waitUntil(joinMap(mapKey(url), response.clone()));
    if (response.status < 500) return response;
  } catch {
    // Unreached: the map kept here, or the page loaded whole.
  }
  return (await caches.match(mapKey(url))) ?? loadWhole(null);
}

// A page answered from the copy kept here says so to itself: a mark in its head, which the page reads
// to show when it was saved. The page never guesses that from the phone's clock.
const KEPT_MARK = '<meta name="respon-kept" content="1">';
async function fromKept(key) {
  const kept = await caches.match(key);
  if (!kept) return null;
  // Read as text, the copy is no longer compressed: its length and encoding go with it.
  const html = await kept.text();
  const headers = new Headers(kept.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  return new Response(html.replace("</head>", `${KEPT_MARK}</head>`), { status: 200, headers });
}

// A reporter removed from this device leaves its kept Laporan saya at once, so the copy shown with no
// signal never names them; the page is kept again on its next visit with signal.
async function forgetRemoved(request) {
  const form = await request.formData().catch(() => null);
  if (form?.get("action") === "removeProfile") await (await caches.open(KEPT)).delete("/reports");
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method === "POST" && (url.pathname === "/report" || url.pathname === "/report.data"))
    event.waitUntil(forgetRemoved(request.clone()));
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate" && !KEEPABLE.has(url.pathname)) {
    event.respondWith(fetch(request).catch(unreached));
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response.ok && !response.redirected && keepable(url)) {
            const copy = response.clone();
            event.waitUntil(keepCopy(url, copy));
          }
          // Each home opened with signal keeps the emergency page as this phone now sees it: once its
          // reporter is known it is the one-tap page, and a page led on elsewhere is dropped.
          if (url.pathname === "/" && response.ok) event.waitUntil(keepEmergency());
          // The service failing: the copy kept here, where there is one, as with no signal.
          if (response.status >= 500) return (await fromKept(keptKey(url))) ?? response;
          return response;
        } catch {
          return (await fromKept(keptKey(url))) ?? unreached();
        }
      })(),
    );
    return;
  }
  if (url.pathname === "/__manifest") {
    event.respondWith(mapOrWhole(event, request, url));
    return;
  }
  const page = pageOf(url);
  if (page !== null) {
    event.respondWith(dataOrWhole(event, page, request));
    return;
  }
  if (!built(url.pathname)) return;
  event.respondWith(
    (async () => {
      const kept = await caches.match(request);
      if (kept) return kept;
      const response = await fetch(request);
      if (response.ok) {
        const copy = response.clone();
        event.waitUntil(caches.open(KEPT).then((cache) => cache.put(request, copy)));
      }
      return response;
    })(),
  );
});

// A warning of the outlook (M07): shown as sent, and a tap opens its Info daerah page. Only a page of
// this site is ever opened.
self.addEventListener("push", (event) => {
  const message = (() => {
    try {
      return event.data?.json() ?? null;
    } catch {
      return null;
    }
  })();
  if (!message || typeof message.title !== "string") return;
  const url = typeof message.url === "string" && message.url.startsWith("/") ? message.url : "/info";
  event.waitUntil(
    self.registration.showNotification(message.title, {
      body: typeof message.body === "string" ? message.body : "",
      icon: "/icons/192.png",
      badge: "/icons/192.png",
      tag: url,
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url ?? "/info";
  event.waitUntil(
    (async () => {
      for (const client of await self.clients.matchAll({ type: "window" }))
        if (new URL(client.url).pathname === url.split("?")[0] && "focus" in client) {
          await client.navigate(url);
          return client.focus();
        }
      return self.clients.openWindow(url);
    })(),
  );
});
