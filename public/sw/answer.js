// What the worker in public/sw.js answers each request with: a page, a tap's data, the router's map, a
// built file, or nothing at all (the API, posts, other sites).

const built = (path) =>
  SHELL.includes(path) || path.startsWith("/assets/") || /\.(?:png|svg|webp|woff2?|css)$/.test(path);

// With no signal, a page never kept here is the page that says so, at its address: never another's copy.
const unreached = async () => (await caches.match(OFFLINE)) ?? Response.error();
// A failing answer that is no page of the service (the proxy's 502 or 504 in front of a stopped service,
// an empty 503) is as good as no answer: the kept copy or the page that says there is no signal (N2).
const noPage = (response) => response.status >= 500 && !response.headers.get("content-type")?.startsWith("text/html");

// A tap reads a page through its data (/info.data?regency=11.08, the home as /_root.data), never as a page.
function pageOf(url) {
  if (!url.pathname.endsWith(".data")) return null;
  const page = new URL(url);
  page.pathname = url.pathname === "/_root.data" ? "/" : url.pathname.slice(0, -".data".length);
  page.searchParams.delete("_routes");
  return PUBLIC.has(page.pathname) ? page : null;
}

// The router reads this answer, to a page's data or to its map of pages, as "load the page whole": the
// page this worker then answers with its kept copy, or with the page that says there is no signal.
const loadWhole = (to) =>
  new Response(null, {
    status: 204,
    headers: { "X-Remix-Reload-Document": "true", ...(to === null ? {} : { "X-Remix-Redirect": to }) },
  });

// A line that is up but dead answers nothing for a minute or more. Past this wait the copy kept here is shown, and what
// still comes renews it. The advice and the numbers hardly change and wait less, and so does every page for a minute
// after one that had to: a tap that waited is loaded whole next.
const WAIT_MS = 6_000;
const SHORT_WAIT_MS = 2_000;
let deadAt = Number.NEGATIVE_INFINITY;

// The answer, or null when it takes too long and a copy in the language and theme picked is here.
async function inPatience(answer, url) {
  const short = ADVICE.includes(url.pathname) || Date.now() - deadAt < 60_000;
  const first = await Promise.race([
    answer,
    new Promise((resolve) => setTimeout(() => resolve(null), short ? SHORT_WAIT_MS : WAIT_MS)),
  ]);
  if (first !== null) {
    deadAt = Number.NEGATIVE_INFINITY;
    return first;
  }
  const key = keptKey(url);
  if (isOutdated(key) || !(await caches.match(key))) return answer;
  deadAt = Date.now();
  return null;
}

// With no signal, or the service failing, a tap to a public page loads it whole, as a full load would.
async function dataOrWhole(event, page, request) {
  const fresh = dataOf(event, page, request);
  // What the copy is renewed with may come after the page was answered.
  event.waitUntil(fresh);
  return (await inPatience(fresh, page)) ?? loadWhole(`${page.pathname}${page.search}`);
}

async function dataOf(event, page, request) {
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

// A kept copy answered says so in its head, and the page shows when it was saved (never the phone's clock).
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

// A reporter removed from this device leaves no kept page that names them: Laporan saya, the one-tap page
// and the home (its Laporan saya summary) go at once, and the next home load with signal keeps a new one (R7).
// From every version's cache: a new worker installing meanwhile may have kept or carried them into its own.
// Each is marked first with when the removal was seen, so a copy fetched before it and put after is taken
// back by keepAt. The pages go whatever happens to the mark: a full phone refuses its put, never the drop.
async function forgetRemoved(request) {
  const form = await request.formData().catch(() => null);
  if (form?.get("action") !== "removeProfile") return;
  const seen = String(Date.now());
  const versions = (await caches.keys()).filter((name) => name.startsWith("lapor-"));
  await Promise.all(
    versions.map(async (name) => {
      const cache = await caches.open(name);
      await cache.put(REMOVED, new Response(seen)).catch(() => undefined);
      await Promise.all(PERSONAL.map((path) => cache.delete(path)));
    }),
  );
}

// A page loaded whole: the network first, kept when whole; the kept copy when it fails or takes too long.
function answerPage(event, request, url) {
  const fresh = pageFrom(event, request, url);
  event.waitUntil(fresh);
  event.respondWith((async () => (await inPatience(fresh, url)) ?? (await fromKept(keptKey(url))) ?? fresh)());
}

async function pageFrom(event, request, url) {
  try {
    const since = Date.now();
    const response = await fetch(request);
    if (response.ok && !response.redirected && keepable(url)) {
      const copy = response.clone();
      event.waitUntil(keepCopy(url, copy, since));
    }
    // Each home opened with signal keeps the emergency page as this phone now sees it: once its
    // reporter is known it is the one-tap page, and a page led on elsewhere is dropped.
    if (url.pathname === "/" && response.ok) event.waitUntil(Promise.all([keepEmergency(), keepMissing()]));
    // The service failing: the copy kept here, where there is one, as with no signal.
    if (response.status >= 500) return (await fromKept(keptKey(url))) ?? (noPage(response) ? unreached() : response);
    return response;
  } catch {
    return (await fromKept(keptKey(url))) ?? unreached();
  }
}

// A built file: the kept copy first, kept as it arrives. Out of reach and not kept, a stylesheet answers
// empty, so a page kept plain opens plain with its scripts running; the map's dots, their small size; and anything
// else fails plainly: a refused answer reaches the page as an uncaught error in WebKit (I3).
const smallOf = (address) => address.replace("-2820.webp", "-1410.webp");
const EMPTY_SHEET = () => new Response("", { headers: { "content-type": "text/css" } });
function answerBuilt(event, request) {
  event.respondWith(
    (async () => {
      const kept = await caches.match(request);
      if (kept) return kept;
      const response = await fetch(request).catch(() => null);
      if (response === null) {
        const small = await caches.match(smallOf(request.url));
        return small ?? (request.destination === "style" ? EMPTY_SHEET() : Response.error());
      }
      if (response.ok && isOfItsAddress(response)) {
        const copy = response.clone();
        event.waitUntil(
          caches.open(KEPT).then(async (cache) => {
            await cache.put(request, copy);
            const { pathname, search } = new URL(request.url);
            if (search !== "") await dropOldViews(cache, pathname);
          }),
        );
      }
      return response;
    })(),
  );
}

function answer(event) {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method === "POST" && (url.pathname === "/report" || url.pathname === "/report.data"))
    event.waitUntil(forgetRemoved(request.clone()));
  if (request.method === "POST" && /^\/(?:language|theme)(?:\.data)?$/.test(url.pathname))
    event.waitUntil(pickedAnew());
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate" && !KEEPABLE.has(url.pathname)) {
    event.respondWith(fetch(request).then((response) => (noPage(response) ? unreached() : response), unreached));
    return;
  }
  if (request.mode === "navigate") {
    answerPage(event, request, url);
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
  if (built(url.pathname)) answerBuilt(event, request);
}

// The worker's parts share its one scope: what this part offers the others.
Object.assign(self, { answer, loadWhole });
