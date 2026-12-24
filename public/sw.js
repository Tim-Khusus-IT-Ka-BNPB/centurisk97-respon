// The service worker of / (LR-03): a page seen before opens again with no signal, from the copy
// kept here. Pages, loaded whole or reached by a tap: the network first, the kept copy when it fails.
// Built files (hashed names): the kept copy first. The API is never kept. Raise VERSION on any change.
// Its parts are in public/sw/, loaded below; the page registers it past the HTTP cache, so a change to
// a part updates the worker too. Rule ids in brackets (I1, M4, ...) are those of its design of record.
const VERSION = "lapor-23";
const KEPT = `${VERSION}-pages`;
// Kept at install: the home, the emergency page (a known reporter's only; a page led on from it is never
// kept in its place) and the page that says there is no signal, each with its files.
const EMERGENCY = "/emergency";
const OFFLINE = "/offline";
const FIRST = ["/", EMERGENCY, OFFLINE];
// The advice for a first disaster and the numbers to call, kept at install too, so they open with no
// signal before they were ever visited. Each may hold install for SLOW_MS at most, its files included.
const ADVICE = ["/prepare", "/numbers"];
const SLOW_MS = 10_000;
// Kept at install, or, when that slows a first report too much (Hudio's 10 percent rule), at the first
// home visit alone: then this line reads `const AT_INSTALL = [];`.
const AT_INSTALL = ADVICE;
// Only these are ever kept: never the desk or a report's details; Laporan saya is this device's own list.
const VISITED = ["/help", "/about", "/privacy", "/feed", "/info", "/track", "/reports"];
const KEEPABLE = new Set([...FIRST, ...ADVICE, ...VISITED]);
// The kept pages that name this phone's reporters: Laporan saya, the one-tap page, and the home's summary (R7).
const PERSONAL = ["/reports", EMERGENCY, "/"];
// The public pages a tap may lead to, kept or answered with the offline page; never the report's own.
const PUBLIC = new Set([...KEEPABLE, "/numbers", "/missing", "/prepare"]);

// Kept at install with them: the marks every page draws. Other built files are kept as asked for or with
// the pages that load them: all of them at install held up a phone's first map.
const SHELL = [
  "/bnpb-emblem.png",
  "/kris-swirl.webp",
  "/kris-logo.webp",
  "/icons/192.png",
  "/stores/app-store.svg",
  "/stores/google-play.png",
];
// The figures the pages above rest on: the home's Sigap and its greeting, and the numbers' first. Every other
// figure is kept as the page that draws it asks for it, so a first visit never pays for all of them.
const FIGURES = ["sapa", "lambai", "ht3"].map((name) => `/sigap/${name}.webp`);
// The villages the home's map is drawn from (app/app.css): its small picture stands in for the large one.
const DOTS = "/map/nation-1410.webp";
// The home's photos, as in app/lib/photos.ts (a test holds the two equal), each at its small size: it stands in
// for the large one with no signal, which is kept once a screen asks for it (IM3).
const PHOTOS = ["cyclone-seroja", "flooded-houses", "peat-firefighter"].map((name) => `/photos/${name}-480.webp`);

// Every picture kept at install.
const PICTURES = [...SHELL, ...FIGURES, DOTS, ...PHOTOS];

// The parts share this one scope: what they read from here.
Object.assign(self, { KEPT, SLOW_MS, AT_INSTALL, PUBLIC, PERSONAL, SHELL, PICTURES });
importScripts("/sw/keep.js", "/sw/map.js", "/sw/install.js", "/sw/answer.js");

self.addEventListener("install", (event) => event.waitUntil(install()));
self.addEventListener("activate", (event) => event.waitUntil(activate()));
self.addEventListener("fetch", answer);

// Whether an address is a page of this site, as in src/domain/ownAddress.ts: the worker loads no module.
function isOwn(address) {
  if (typeof address !== "string" || !address.startsWith("/")) return false;
  try {
    return new URL(address, self.location.origin).origin === self.location.origin;
  } catch {
    return false;
  }
}

// A warning of the outlook (M07): shown as sent; a tap opens its Info daerah page, only ever this site's.
self.addEventListener("push", (event) => {
  const message = (() => {
    try {
      return event.data?.json() ?? null;
    } catch {
      return null;
    }
  })();
  if (!message || typeof message.title !== "string") return;
  const url = isOwn(message.url) ? message.url : "/info";
  event.waitUntil(
    self.registration.showNotification(message.title, {
      body: typeof message.body === "string" ? message.body : "",
      icon: "/icons/192.png",
      badge: "/icons/monochrome-96.png",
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
