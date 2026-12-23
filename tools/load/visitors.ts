import { randomInt, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { PRIVACY } from "../../src/domain/privacy.ts";
import { checkShapeFiles } from "../../src/domain/shapeFile.ts";
import { type Ask, type Asking, PATIENCE_MS } from "./connect.ts";

// What visitors open, by weight out of 100; one that ends in = takes a regency's code.
const PAGES: Readonly<Record<string, number>> = {
  "/": 35,
  "/feed": 15,
  "/feed?hazard=flood": 5,
  "/feed?mode=peringatan": 5,
  "/info": 5,
  "/info?regency=": 10,
  "/report": 10,
  "/numbers": 5,
  "/prepare": 5,
  "/reports": 5,
};
const PATHS = Object.entries(PAGES).flatMap(([path, weight]) => Array<string>(weight).fill(path));
// One visitor in ten has reported before. Their pages are drawn for them alone, never handed out from memory.
const KNOWN_SHARE = 0.1;
// The app stops waiting for a tapped report after this long and keeps it to send again (app/lib/network.ts), so a
// ticket that comes later is one the reporter was told they did not get.
const TAP_PATIENCE_MS = 15_000;
// So many who only read, each opening a page every 30 seconds at 300 pages a second.
const READERS = 9000;

// Officers' addresses come first, then reporters', then those of who only reads.
const FIRST_REPORTER = 1000;
const FIRST_READER = 65_536;

// A visitor's own address, from the range set aside for load tests (RFC 2544), or the site's limits per address
// refuse them all as one. Behind Caddy the first header is read, once Caddy is told to believe this machine, and
// the second is written over; asked directly on this machine, auth reads the first and respon the second.
export function visitor(n: number): Record<string, string> {
  const address = `198.${18 + ((n >> 16) & 1)}.${(n >> 8) & 255}.${n & 255}`;
  return { "x-forwarded-for": address, "x-client-address": address };
}

export const pick = <T>(from: readonly T[]): T => from[Math.floor(Math.random() * from.length)] as T;

// One visit of each kind, the nth of its kind. Each answers the status it got, or why it got none; `timed` starts
// its clock anew.
export function visits(ask: Asking, origin: string, desks: readonly Record<string, string>[]) {
  const seeds = checkShapeFiles([JSON.parse(readFileSync("db/reference/village-shapes.json", "utf8"))]);
  if (!seeds.ok) throw new Error("db/reference/village-shapes.json cannot be read.");
  const villages = seeds.shapes;
  // Those who reported in this run.
  const known: Record<string, string>[] = [];
  // Four digits of this run, for numbers no run before it used.
  const batch = randomInt(1000, 10_000);

  const status = (path: string, how: Ask, patienceMs = PATIENCE_MS) => {
    const signal = AbortSignal.timeout(patienceMs);
    return ask(`${origin}${path}`, { ...how, signal }).then(
      (answer) => String(answer.status),
      (error: { code?: unknown }) => (signal.aborted ? "no answer" : String(error.code)),
    );
  };
  const read = (path: string, who: Record<string, string>) =>
    status(path, { headers: { "accept-encoding": "gzip, deflate, br, zstd", ...who } });

  return {
    page(n: number): Promise<string> {
      const path = pick(PATHS);
      const who = known.length > 0 && Math.random() < KNOWN_SHARE ? pick(known) : visitor(FIRST_READER + (n % READERS));
      return read(path.endsWith("=") ? path + pick(villages).code.slice(0, 5) : path, { accept: "text/html", ...who });
    },

    // Someone new to the site: they agree to the terms, then tap once where they are (app/lib/offline.ts). Only the
    // tap is timed. 0800 is a prefix no person's phone has.
    async report(n: number, timed: () => void): Promise<string> {
      const address = visitor(FIRST_REPORTER + n);
      const headers = { ...address, origin, "x-respon-client": "1", "content-type": "application/json" };
      const post = (body: object): Ask => ({ method: "POST", headers, body: JSON.stringify(body) });
      const agreed = await ask(
        `${origin}/api/consent`,
        post({
          role: "citizen",
          name: "Warga Uji",
          number: `08002${batch}${String(n).padStart(5, "0")}`,
          privacyVersion: PRIVACY.version,
          agree: true,
          startDraft: false,
        }),
      ).catch(() => null);
      if (agreed?.status !== 204) return `consent ${agreed?.status ?? "no answer"}`;
      const cookie = agreed.cookies.map((line) => line.split(";")[0]).join("; ");
      const { centreLat: lat, centreLon: lon } = pick(villages);
      const tap = post({ clientId: randomUUID(), lat, lon, accuracyM: 12 });
      timed();
      const answer = await status("/api/emergencies", { ...tap, headers: { ...headers, cookie } }, TAP_PATIENCE_MS);
      if (answer === "201") known.push({ ...address, cookie });
      return answer;
    },

    // What an open desk reads when it hears of a change: what rings, and beside it the counts, then the page
    // (app/components/organisms/desk). One read here is all three.
    async desk(n: number): Promise<string> {
      const officer = desks[n % desks.length] as Record<string, string>;
      const [rings, queue] = await Promise.all([
        read("/api/desk/emergencies", officer),
        read("/api/desk/summary", officer).then((counts) =>
          counts === "200" ? read("/desk.data?_routes=routes%2Fdesk", officer) : counts,
        ),
      ]);
      return queue === "200" ? rings : queue;
    },
  };
}
