import { envelope } from "../api/envelope";
import { copy } from "../copy";
import { languageFrom } from "../copy/languages";
import { TRANSLATIONS } from "../copy/translations";
import { clientAddress } from "./address";
import type { Logger } from "./log";
import { plainPage } from "./plainPage";

// How many requests of each kind one process works on at once; the next is refused in a moment rather than kept
// waiting behind them. A report on its way has far the most room, so readers never take it. Files are few, as each
// stands in memory whole: a hundred photos are up to 250 MB.
const MOST = { report: 2000, files: 100, desk: 200, rest: 300 } as const;
type Lane = keyof typeof MOST;
// Once a room is half full, one address may hold no more than a quarter of it, so nobody alone can shut the others out;
// until then a crowd behind one shared address has all it needs.
const HALF = 1 / 2;
const SHARE = 1 / 4;

// More than any form or JSON body the service takes; a write that does not say its size may be any.
const SMALL_BYTES = 64 * 1024;
const REPORT = new Set(["report", "emergency", "emergencies", "drafts", "consent", "me", "places"]);
const DESK = new Set(["desk", "cases", "auth"]);
const READS = new Set(["GET", "HEAD"]);

// Whether a refused phone comes back in 5 seconds or in 15 is left to chance, so they do not all come at once.
const RETRY_S = { least: 5, spread: 10 };
const WARN_EVERY_MS = 10_000;

// Null for the health check: a full process is still a working one.
function laneOf(request: Request): Lane | null {
  const { pathname } = new URL(request.url);
  if (pathname === "/api/health") return null;
  if (!READS.has(request.method) && !(Number(request.headers.get("content-length") ?? Number.NaN) <= SMALL_BYTES))
    return "files";
  const first = pathname.replace(/^\/api\//, "/").match(/^\/([a-z]*)/)?.[1] as string;
  if (REPORT.has(first)) return "report";
  return DESK.has(first) ? "desk" : "rest";
}

function refused(request: Request): Response {
  const after = Math.round(RETRY_S.least + Math.random() * RETRY_S.spread);
  const headers = { "retry-after": String(after), "cache-control": "private, no-store", "x-robots-tag": "noindex" };
  if (new URL(request.url).pathname.startsWith("/api/"))
    return Response.json(envelope("request.unavailable"), { status: 503, headers });
  const language = languageFrom(request.headers.get("cookie"));
  const text = (key: string) => TRANSLATIONS.get(language)?.[key] ?? copy.text(key);
  const read = READS.has(request.method);
  const page = plainPage({
    language,
    title: text("busy.title"),
    body: text(read ? "busy.body" : "busy.unsent"),
    way: read ? { href: "", text: text("failed.reload") } : { href: "/", text: text("failed.home") },
    ...(read ? { refresh: after } : {}),
  });
  return new Response(page, { status: 503, headers: { ...headers, "content-type": "text/html; charset=utf-8" } });
}

// A small body is waited for before any room is taken, so a slow line, or one that never ends, holds only itself. Null
// when it broke off. A file's keeps its room while it comes: it stands in memory from its first byte.
async function whole(request: Request, lane: Lane): Promise<Request | null> {
  if (lane === "files" || request.body === null) return request;
  const body = await request.arrayBuffer().catch(() => null);
  return body === null ? null : new Request(request, { body });
}

export type Crowd = (request: Request, work: (request: Request) => Promise<Response>) => Promise<Response>;

// Lets a request in while its kind has room. A stream has left once it is answered: an open desk takes no room.
export function crowd(log: Logger, most: Readonly<Record<Lane, number>> = MOST): Crowd {
  const inside: Record<Lane, number> = { report: 0, files: 0, desk: 0, rest: 0 };
  const held = new Map<string, number>();
  const hold = (key: string, more: 1 | -1) => {
    const now = (held.get(key) ?? 0) + more;
    if (now === 0) held.delete(key);
    else held.set(key, now);
  };
  let warnedAt = Number.NEGATIVE_INFINITY;
  return async (request, work) => {
    const lane = laneOf(request);
    if (lane === null) return work(request);
    const came = await whole(request, lane);
    if (came === null) return refused(request);
    const from = `${lane} ${clientAddress(request.headers, "loopback")}`;
    const [room, share] = [most[lane], held.get(from) ?? 0];
    if (inside[lane] >= room || (inside[lane] >= room * HALF && share >= room * SHARE)) {
      const now = performance.now();
      if (now - warnedAt >= WARN_EVERY_MS) {
        warnedAt = now;
        log.warn({ event: "crowd.full", errorCode: `crowd.${lane}` });
      }
      return refused(request);
    }
    inside[lane] += 1;
    hold(from, 1);
    try {
      return await work(came);
    } finally {
      inside[lane] -= 1;
      hold(from, -1);
    }
  };
}
