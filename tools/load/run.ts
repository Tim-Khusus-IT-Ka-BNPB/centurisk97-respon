import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { type Asking, connection } from "./connect.ts";
import { DESK_EVERY_S, OFFICERS, officersPassword, signIn } from "./officers.ts";
import { visits } from "./visitors.ts";

// The plan's marks for a good result. Its third, the database server under 70% busy, is read on that server.
const PAGE_MS = 1000;
const PAGE_SHARE = 0.95;
// Ours, not the plan's: the desks are most of the database's work, so a run where they were turned away proves nothing.
const DESK_SHARE = 0.95;
// Sent later than this, the times say more of this machine than of the site.
const LATE_MS = 100;
const GROW_S = 60;

// How long each answer took and what it was, of one kind of visit in the measured time.
class Kind {
  readonly times: number[] = [];
  readonly answers: Record<string, number> = {};
  quick = 0;

  add(answer: string, ms: number): void {
    this.times.push(ms);
    this.answers[answer] = (this.answers[answer] ?? 0) + 1;
    if (answer === "200" && ms < PAGE_MS) this.quick += 1;
  }
}

// The time that share of them stayed within.
const within = (times: readonly number[], share: number) =>
  `${(times.toSorted((a, b) => a - b)[Math.ceil(times.length * share) - 1] ?? 0).toFixed(0)} ms`;

const table = (kinds: Readonly<Record<string, Kind>>) => {
  const line = (cells: readonly string[], end: string) => `${cells.map((cell) => cell.padStart(10)).join("")}   ${end}`;
  return [
    line(["", "count", "median", "95%", "99%"], "answers"),
    ...Object.entries(kinds).map(([name, { times, answers }]) =>
      line(
        [name, String(times.length), ...[0.5, 0.95, 0.99].map((share) => within(times, share))],
        Object.entries(answers)
          .map(([answer, count]) => `${answer}: ${count}`)
          .join(", "),
      ),
    ),
  ].join("\n");
};

// One alone first: a site that does not know these officers, as the live one does not, gets no more than that.
async function openDesks(ask: Asking, origin: string, count: number, password: string) {
  const desks = [await signIn(ask, origin, 0, password)];
  while (desks.length < count) {
    const next = Array.from({ length: Math.min(8, count - desks.length) }, (_, index) => desks.length + index);
    desks.push(...(await Promise.all(next.map((officer) => signIn(ask, origin, officer, password)))));
  }
  return desks;
}

export async function run(args: string[]): Promise<boolean> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      address: { type: "string" },
      pages: { type: "string", default: "300" },
      reports: { type: "string", default: "3" },
      desks: { type: "string", default: "30" },
      seconds: { type: "string", default: "600" },
    },
  });
  const [site, ...more] = positionals;
  if (site === undefined || more.length > 0)
    throw new Error("Name one site by its origin: https://respon.example.test");
  const { origin } = new URL(site);
  const seconds = Number(values.seconds);
  const rates = { page: Number(values.pages), report: Number(values.reports), desk: Number(values.desks) };
  if (![seconds, ...Object.values(rates)].every((one) => one > 0 && one < Number.POSITIVE_INFINITY))
    throw new Error("--pages, --reports, --desks and --seconds take a number above 0.");
  const password = officersPassword();

  const ask = connection(values.address);
  const desks = await openDesks(ask, origin, Math.min(OFFICERS, Math.ceil(rates.desk * DESK_EVERY_S)), password);
  const visit = visits(ask, origin, desks);
  const kinds = { page: new Kind(), report: new Kind(), desk: new Kind() };
  const late: number[] = [];
  const waiting: Promise<void>[] = [];
  let [tickets, refused] = [0, 0];

  // The line each open desk keeps, opened again when the site ends it. Its reads go by the clock below, not by what
  // the line says, so they are as many a second as asked for.
  let linesLost = 0;
  const over = new AbortController();
  const listening = desks.map(async (headers) => {
    while (!over.signal.aborted) {
      const line = await ask(`${origin}/api/desk/events`, { headers, signal: over.signal }).catch(() => null);
      if (line?.status !== 200 && !over.signal.aborted) linesLost += 1;
      await sleep(3000, undefined, { signal: over.signal }).catch(() => undefined);
    }
  });

  const growS = Math.min(GROW_S, seconds);
  console.log(`${desks.length} desks are open. Growing for ${growS} s, then measuring for ${seconds} s.`);
  const startMs = performance.now();
  // Each goes at its time whatever came back from those before: more a second while traffic grows, then evenly.
  async function send(name: keyof typeof kinds): Promise<void> {
    const rate = rates[name];
    for (let n = 1; ; n += 1) {
      const dueS = n <= (rate * growS) / 2 ? Math.sqrt((2 * n * growS) / rate) : growS / 2 + n / rate;
      if (dueS > growS + seconds) return;
      const dueMs = startMs + dueS * 1000;
      await sleep(Math.max(0, dueMs - performance.now()));
      let sentMs = performance.now();
      late.push(sentMs - dueMs);
      const timed = () => {
        sentMs = performance.now();
      };
      waiting.push(
        visit[name](n, timed).then((answer) => {
          if (dueS > growS) kinds[name].add(answer, performance.now() - sentMs);
          if (name !== "report") return;
          if (answer === "201") tickets += 1;
          else refused += 1;
        }),
      );
    }
  }
  await Promise.all([send("page"), send("report"), send("desk")]);
  await Promise.all(waiting);
  over.abort();
  await Promise.all(listening);

  const quick = kinds.page.quick / kinds.page.times.length;
  const desk = (kinds.desk.answers["200"] ?? 0) / kinds.desk.times.length;
  const marks = [
    { ok: quick >= PAGE_SHARE, said: `${(quick * 100).toFixed(1)}% of pages came within 1 second (95% needed)` },
    { ok: refused === 0 && tickets > 0, said: `${refused} of ${refused + tickets} emergencies refused (none allowed)` },
    { ok: desk >= DESK_SHARE, said: `${(desk * 100).toFixed(1)}% of desk reads were answered (95% needed)` },
  ];
  console.log(`\n${table(kinds)}\n`);
  console.log(`Tickets made, growing time included: ${tickets}`);
  console.log(`Times a desk's line for news was refused or broke: ${linesLost}`);
  console.log(
    `This tool sent 95% of all within ${within(late, 0.95)} of their time, the last ones ${within(late, 1)} after it.`,
  );
  if (late.filter((ms) => ms > LATE_MS).length > late.length / 20)
    console.log("That is late. This machine was too busy, so do not blame the site for these times.");
  for (const { ok, said } of marks) console.log(`${ok ? "PASS" : "FAIL"} ${said}`);
  return marks.every(({ ok }) => ok);
}
