// The router's map of pages, for the worker in public/sw.js. Before a tap to a page it has not met, the
// router asks for its map (/__manifest?paths=…&version=…). Each part it is given with signal is joined into
// one map per build, kept here, so with the service unreachable the tap still finds its page, and its data
// then loads it whole (dataOrWhole). With no map kept, the tap loads its page whole at once: the router
// does that for this answer.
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
// A kept page's build gets the router's map of every public page, with every page's route files, once: the
// page may have learned its map before this worker was in charge, or a part may have started it. Only
// this version's cache counts, as activate drops the older ones: what they hold is copied in, and with the
// map out of reach (an update on a bad line) an older version's whole map of this build serves (I5). It is
// marked done only once every route file is here, so a file that failed is asked for again (M4).
async function keepMap(html, signal) {
  const version = /\/assets\/manifest-([0-9a-f]+)\.js/.exec(html)?.[1];
  if (version === undefined) return;
  const cache = await caches.open(KEPT);
  const key = `/__manifest?version=${version}`;
  const done = `${key}&whole=1`;
  if (await cache.match(done)) return;
  const paths = [...PUBLIC].sort().join(",");
  const fresh = await fetch(`/__manifest?paths=${encodeURIComponent(paths)}&version=${version}`, { signal }).catch(
    () => null,
  );
  const whole = fresh?.status === 200 ? fresh : (await caches.match(done)) ? await caches.match(key) : null;
  const map = await whole?.json().catch(() => null);
  if (!map || typeof map !== "object") return;
  // With the files of every public page, a tap with no data still runs and so loads its page whole.
  const files = Object.values(map).flatMap((route) => [
    route?.module,
    ...(route?.imports ?? []),
    ...(route?.css ?? []),
  ]);
  const here = await Promise.all(
    [...new Set(files)]
      .filter((file) => typeof file === "string" && file.startsWith("/assets/"))
      .map(async (file) => {
        if (await cache.match(file)) return true;
        const copy = (await caches.match(file)) ?? (await fetchWhole(file, signal));
        if (!copy) return false;
        await cache.put(file, copy);
        return true;
      }),
  );
  await joinMap(key, new Response(JSON.stringify(map)));
  if (here.every(Boolean)) await cache.put(done, new Response("1"));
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

// The worker's parts share its one scope: what this part offers the others.
Object.assign(self, { keepMap, mapOrWhole });
