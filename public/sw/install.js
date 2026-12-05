// Install and activate, for the worker in public/sw.js.

// One job for each thing install keeps, all at once, each in its own SLOW_MS and caught: install ends in
// about that time whatever fails, and what fails is missing, never a failed install (I1, I2).
async function install() {
  const cache = await caches.open(KEPT);
  const job = (work) => inTime(work).catch(() => undefined);
  await Promise.all([
    // The marks every page draws, Sigap's figures and the home's photos: pages drawn with no signal need
    // them. One not answered now is carried over from the version before (I4).
    ...[...SHELL, ...FIGURES, ...PHOTOS].map((path) =>
      job(async (signal) => {
        const file = (await fetchWhole(path, signal)) ?? (await caches.match(path));
        if (file) await cache.put(path, file);
      }),
    ),
    ...FIRST.map((path) => job((signal) => keepFirst(cache, path, signal))),
    // Beside them, never after: each in its own time, or the copy kept before is carried over.
    ...AT_INSTALL.map((path) =>
      job(async (signal) => {
        if (await keepAdvice(cache, path, signal)) return;
        const before = await keptBefore(path);
        if (before) await keepPage(cache, path, before, signal);
      }),
    ),
  ]);
  await self.skipWaiting();
}

// Every page kept here brings its files: a first visit may have seen the home before this worker was in
// charge. The home and the offline page are kept even should a file fail, plain, as a page of plain links
// beats none (I3), and the home brings the map of every public page. A page this install does not keep,
// unanswered or short of a file, carries over the copy kept before (I4); one led on elsewhere never does.
const PLAIN = new Set(["/", OFFLINE]);
async function keepFirst(cache, path, signal) {
  // A removal from here on takes back the home or the one-tap page this job fetches or carries over (R7).
  const since = Date.now();
  const keep = async (response) => {
    if (!PLAIN.has(path)) return keepPage(cache, path, response, signal, since);
    const html = await response.clone().text();
    await Promise.allSettled([keepAssets(cache, response, signal), path === "/" ? keepMap(html, signal) : null]);
    await keepAt(cache, path, response, since);
  };
  const response = await fetch(path, { credentials: "same-origin", signal }).catch(() => null);
  if (response?.redirected) return;
  if (response?.ok) await keep(response).catch(() => undefined);
  if (await cache.match(path)) return;
  const before = await keptBefore(path);
  if (before) await keep(before);
}

async function activate() {
  for (const key of await caches.keys()) if (key.startsWith("lapor-") && key !== KEPT) await caches.delete(key);
  await self.clients.claim();
}

// The worker's parts share its one scope: what this part offers the others.
Object.assign(self, { install, activate });
