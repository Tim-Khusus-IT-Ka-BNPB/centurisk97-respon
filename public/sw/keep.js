// Keeping, for the worker in public/sw.js (whose constants these use): a page with every built file it
// loads, the advice pages, the one-tap page, and a newer copy in place of an older one.

// Work given SLOW_MS, by a controller and a timer: the signal's own timeout helper, missing in older
// Safari and WebViews, would fail the whole install there (W3).
function inTime(work) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SLOW_MS);
  return work(controller.signal).finally(() => clearTimeout(timer));
}

// A file fetched and read whole in the time given, as bytes: null when it fails, is not ok, breaks
// mid-download or runs out of time, so it is missing and keeping it can never fail on the line (I2).
async function fetchWhole(path, signal) {
  const file = await fetch(path, { signal }).catch(() => null);
  if (!file?.ok) return null;
  const body = await file.arrayBuffer().catch(() => null);
  return body === null ? null : new Response(body, { headers: file.headers });
}

// A page asked for as itself: one led on elsewhere is never followed, so a phone with no known reporter costs the
// service no drawing of the report each time its home is opened.
const fetchOwn = (path, signal) =>
  fetch(path, { credentials: "same-origin", redirect: "manual", signal }).catch(() => null);

// At most this many addresses with a query are kept per page, and per map the server draws; a new one drops the oldest.
const VIEWS_KEPT = 5;
async function dropOldViews(cache, pathname) {
  const views = (await cache.keys()).filter((request) => {
    const kept = new URL(request.url);
    return kept.pathname === pathname && kept.search !== "";
  });
  await Promise.all(views.slice(0, -VIEWS_KEPT).map((request) => cache.delete(request)));
}

// The maps the server draws (app/lib/maps.server.ts) have an address for each outlook and place. A page brings those
// it shows, where they answer: without them it still says the same in words.
const mapsIn = (text) => new Set(text.match(/\/map\/(?:nation|regency)\.svg\?[^"'#\s]+/g));
// One that shows another outlook than its address names says no-cache: kept, it would colour that outlook wrongly
// for as long as it is shown.
const isOfItsAddress = (response) => response.headers.get("cache-control") !== "no-cache";
async function keepMaps(cache, html, signal) {
  for (const map of mapsIn(html)) {
    const file = (await caches.match(map)) ?? (await fetchWhole(map, signal));
    if (!file || !isOfItsAddress(file)) continue;
    // Put before it is dropped, so a full phone loses none; dropped and put anew, it is the newest in WebKit too.
    await cache.put(map, file.clone());
    await cache.delete(map);
    await cache.put(map, file);
    await dropOldViews(cache, map.split("?")[0]);
  }
}

// A kept page brings every built file it loads, its stylesheets' fonts too, or it is not kept: it cannot
// run. Built files sit flat in /assets/; a path under it in a page's words (a topic's media) is not one.
// A file any version kept is taken from there into this version's cache (I5).
const builtIn = (text) => text.match(/\/assets\/[^"'\s)/]+(?=["'\s)])/g) ?? [];
async function keepAssets(cache, response, signal) {
  const get = (assets) =>
    Promise.all(
      assets.map(async (asset) => {
        const file = (await caches.match(asset)) ?? (await fetchWhole(asset, signal));
        return file ? [asset, file] : null;
      }),
    );
  const html = await response.clone().text();
  const files = await get([...new Set(builtIn(html))]);
  const sheets = files.filter((file) => file?.[0].endsWith(".css"));
  const fonts = (await Promise.all(sheets.map(async ([, sheet]) => builtIn(await sheet.clone().text())))).flat();
  files.push(...(await get([...new Set(fonts)].filter((font) => !files.some((file) => file?.[0] === font)))));
  if (files.includes(null)) return false;
  await Promise.all([...files.map(([asset, file]) => cache.put(asset, file)), keepMaps(cache, html, signal)]);
  return true;
}
// A removal marks every version's cache with when it was seen, then drops the PERSONAL pages (answer.js). A
// PERSONAL copy fetched before that moment (since) is put, then taken back: put then check, against mark then
// drop, leaves no order in which it outlives the removal (R7). With no since it fails safe: any mark takes it
// back. A mark ahead of the clock was set before the clock went back and says nothing of this copy.
const REMOVED = "/__removed";
async function keepAt(cache, key, response, since = Number.NEGATIVE_INFINITY) {
  await cache.put(key, response);
  if (!PERSONAL.includes(key)) return;
  const mark = await cache.match(REMOVED);
  const seen = mark ? Number(await mark.text()) : Number.NaN;
  if (seen >= since && seen <= Date.now()) await cache.delete(key);
}
async function keepPage(cache, path, response, signal, since) {
  if (await keepAssets(cache, response, signal)) await keepAt(cache, path, response, since);
}

// An advice page and its files, in the caller's time: true once kept.
async function keepAdvice(cache, path, signal) {
  const response = await fetchOwn(path, signal);
  if (!response?.ok) return false;
  if (!(await keepAssets(cache, response, signal).catch(() => false))) return false;
  await cache.put(path, response);
  return true;
}

// The copy an earlier version kept of this page, when it is the page itself and not one led on to.
async function keptBefore(path) {
  const kept = await caches.match(path);
  return kept && !kept.redirected && new URL(kept.url).pathname === path ? kept : null;
}

// A home visit with signal keeps what install could not get in its time on a slow or busy line: the advice
// pages, and the pictures kept pages draw (IM1, IM3). Each in its own time; what is here is left alone.
async function keepMissing() {
  const cache = await caches.open(KEPT);
  const missing = async (path, keep) => (await cache.match(path)) ?? inTime(keep).catch(() => false);
  await Promise.all([
    ...ADVICE.map((path) => missing(path, (signal) => keepAdvice(cache, path, signal))),
    ...PICTURES.map((path) =>
      missing(path, async (signal) => {
        const file = await fetchWhole(path, signal);
        if (file) await cache.put(path, file);
      }),
    ),
  ]);
}

// Led on to the report, this phone's reporter is no longer known here and the kept page goes. A
// failed answer (the service down, too many opens) keeps the page this phone already has. In its own
// time, never holding the home's visit (R9).
async function keepEmergency() {
  const cache = await caches.open(KEPT);
  await inTime(async (signal) => {
    const since = Date.now();
    const response = await fetchOwn(EMERGENCY, signal);
    if (response === null) return;
    if (response.type === "opaqueredirect") await cache.delete(EMERGENCY);
    else if (response.ok) await keepPage(cache, EMERGENCY, response, signal, since);
  }).catch(() => undefined);
}

// Help is kept whole, so a search with no signal is answered by every question. A page of a typed search
// (?q=) is never kept here, and the server sends it with no-store, so the browser keeps none either.
const keepable = (url) => (url.pathname !== "/help" || url.search === "") && !url.searchParams.has("q");

// Info daerah and the feed are kept per full address (a place's three days, a filter) and answered only for
// that address: never another place's forecast. Every other page is kept by its path alone.
const BY_ADDRESS = new Set(["/info", "/feed"]);
const keptKey = (url) => (BY_ADDRESS.has(url.pathname) ? `${url.pathname}${url.search}` : url.pathname);
// When each copy kept was asked for, for as long as this worker runs: read this lately, a page is not read whole
// again beside a tap's data. A new language or theme (answer.js) makes every copy asked for before it an old one.
const RECENT_MS = 10 * 60_000;
const keptAt = new Map();
let pickedAt = 0;
// The pages kept before they were ever visited are read again once the choice is kept: no visit may do it for them.
const KEPT_CHOICE_MS = 3_000;
async function pickedAnew() {
  pickedAt = Date.now();
  keptAt.clear();
  await new Promise((resolve) => setTimeout(resolve, KEPT_CHOICE_MS));
  const cache = await caches.open(KEPT);
  await Promise.all(
    [OFFLINE, ...ADVICE].map(async (path) => {
      const since = Date.now();
      if (await inTime((signal) => keepAdvice(cache, path, signal)).catch(() => false)) keptAt.set(path, since);
    }),
  );
}
// Kept before another language or theme was picked.
const isOutdated = (key) => pickedAt > 0 && !(keptAt.get(key) >= pickedAt);
const isRecent = (at) => at >= pickedAt && Date.now() - at < RECENT_MS;
async function keepCopy(url, response, since) {
  // The whole page first: a line dropped mid-page leaves the copy kept before in place.
  const body = await response
    .clone()
    .arrayBuffer()
    .catch(() => null);
  if (body === null) return;
  const cache = await caches.open(KEPT);
  const key = keptKey(url);
  // Asked for before the one kept, it comes late: the page in the theme or language left behind.
  if (since < keptAt.get(key)) return;
  keptAt.set(key, since);
  // Over the one before: a full phone refuses the new copy and keeps the old.
  await keepAt(cache, key, response.clone(), since);
  if (BY_ADDRESS.has(url.pathname)) {
    // WebKit lists a copy kept again in its first place: dropped and put anew, it is the newest.
    await cache.delete(key);
    await keepAt(cache, key, response, since);
    await dropOldViews(cache, url.pathname);
  }
  // Its build's map after the page, in its own time: a weak line on the map or a route file never keeps
  // the page from being kept (R4, R9).
  await inTime((signal) => keepMap(new TextDecoder().decode(body), signal)).catch(() => undefined);
}

// Reached by a tap, the page is fetched whole beside its data and kept as a page loaded whole is, with
// every built file it loads: the same rules, the same copy, in its own time (R9). Not when its copy is recent,
// but for the pages that name this phone's reporters: what they say changes with each report.
async function keepWhole(page) {
  const key = keptKey(page);
  if (!PERSONAL.includes(key) && isRecent(keptAt.get(key)) && (await caches.match(key))) return;
  await inTime(async (signal) => {
    const since = Date.now();
    const response = await fetch(page.href, { credentials: "same-origin", signal }).catch(() => null);
    if (!response?.ok || response.redirected) return;
    if (await keepAssets(await caches.open(KEPT), response, signal)) await keepCopy(page, response, since);
  }).catch(() => undefined);
}

// The worker's parts share its one scope: what this part offers the others.
Object.assign(self, { inTime, fetchWhole, fetchOwn, keepAssets, REMOVED, keepAt, keepPage, keepAdvice, keptBefore });
Object.assign(self, { keepMissing, keepEmergency, keepable, keptKey, keptAt, keepCopy, keepWhole, dropOldViews });
Object.assign(self, { pickedAnew, isOutdated, isOfItsAddress });
