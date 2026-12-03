import { backedReport } from "../adapters/postgres/backing";
import {
  type CheckedReport,
  keepCheck,
  keepStop,
  newlyDoubted,
  passedThrough,
  settleInFolder,
  settleInList,
  stopOf,
  type WaitingReport,
  waitingReports,
} from "../adapters/postgres/doubt";
import { draftPhotos } from "../adapters/postgres/photos";
import { reporterLines } from "../adapters/postgres/triage";
import type { HazardGroup } from "../domain/backing";
import {
  agrees,
  DOUBT_LOOK_BACK_MS,
  type DoubtKind,
  dataSays,
  doubtKind,
  judgementOfReasons,
  neverDoubted,
  ruleStopped,
  type Support,
} from "../domain/doubt";
import { type ModelJudgement, placeSignal } from "../domain/triage";
import { triageInput } from "../domain/triageRequest";
import { backingNow, peopleBehind } from "./backing";
import type { ServiceBindings } from "./bindings";
import { reportQuestion } from "./reportQuestion";

// What goes into the Diragukan folder: the scheduled checks (the rules are in src/domain/doubt.ts).

// The AI is asked a second time about at most this many reports in one run.
const PER_RUN = 20;
// No more than this many doubted reports are read at once.
const READ_AT_ONCE = 200;

type Runs = Pick<ServiceBindings, "db" | "clock" | "settings" | "signals" | "log">;

// What else stands for a report now: another sender saying the same, a fresh photo there, a GPS reading.
async function supportOf(bindings: Runs, report: CheckedReport): Promise<Support> {
  const [people, photos] = await Promise.all([
    peopleBehind(bindings, report),
    draftPhotos(bindings.db, report.draftId),
  ]);
  return { ...people, gps: placeSignal(report.states, photos) === "gps" };
}

type Weighed =
  | { readonly kind: null; readonly says: "stays" | "wait" }
  | { readonly kind: DoubtKind; readonly group: HazardGroup; readonly says: ReturnType<typeof dataSays> };

// What the report may go in as by the people behind it, and what outside data says to that. While data-processor
// does not answer it waits.
async function weighed(bindings: Runs, report: CheckedReport, first: ModelJudgement): Promise<Weighed> {
  const answer = await backingNow(bindings, report.ticketNumber);
  if (answer === null) return { kind: null, says: "wait" };
  const { group, backing } = answer;
  const kind = doubtKind(group, first, await supportOf(bindings, report));
  return kind === null ? { kind, says: "stays" } : { kind, group, says: dataSays(kind, group, backing.state) };
}

// Whether the folder takes reports: not stopped by its own line since it was started.
async function takesReports(bindings: Runs, since: Date, now: Date): Promise<boolean> {
  if ((await stopOf(bindings.db, since)) !== null) return false;
  const passed = await passedThrough(bindings.db, since);
  if (!ruleStopped(passed.released, passed.real)) return true;
  await keepStop(bindings.db, { at: now, ...passed });
  bindings.log.error({ event: "doubt.stopped", errorCode: "doubt.tooManyReal" });
  return false;
}

// A report both answers doubt goes into the folder at once; one that something stands for, that the run comes to
// too late, or that a stopped folder does not take stays in the list. While data cannot be asked it waits.
async function settle(bindings: Runs, report: WaitingReport, takes: boolean, now: Date): Promise<void> {
  const stays =
    !report.untouched ||
    now.getTime() - report.sentMs >= DOUBT_LOOK_BACK_MS ||
    neverDoubted(report.states, report.reasons);
  const { says } = stays ? { says: "stays" as const } : await weighed(bindings, report, report.first);
  if (says === "stays") return settleInList(bindings.db, report.ticketNumber);
  if (says === "wait") return;
  if (takes) await settleInFolder(bindings.db, report, now);
  else await settleInList(bindings.db, report.ticketNumber);
}

// The AI's second answer about a report its first answer doubted, kept with the first. False when the AI
// was not asked; asked and silent, the next run asks again.
async function checkAgain(bindings: Runs, report: CheckedReport, now: Date): Promise<boolean> {
  const first = judgementOfReasons(report.reasons);
  if (first === null || neverDoubted(report.states, report.reasons)) return false;
  const found = await weighed(bindings, report, first);
  if (found.kind === null || found.says === "stays") return false;
  const { kind, group } = found;
  const words = await reporterLines(bindings.db, report.draftId, report.told);
  const asked = await backedReport(bindings.db, report.ticketNumber);
  const answer = await bindings.signals.check(
    reportQuestion({ ...asked, base: 0, words: triageInput(report.states, words, report.sentMs) }),
  );
  if (answer?.judgement == null) return true;
  const { judgement: second, model } = answer;
  const check = { kind, group, first, second, aiModel: model as string };
  await keepCheck(bindings.db, report.ticketNumber, check, agrees(kind, second) ? "waiting" : "cleared", now);
  return true;
}

// Each minute. Nothing is set aside without data-processor: while it is off or silent, the folder waits.
export async function runDoubt(bindings: Runs): Promise<void> {
  const { doubtSinceMs, signals } = bindings.settings;
  if (doubtSinceMs === null || signals === null) return;
  const now = new Date(bindings.clock.now());
  const takes = await takesReports(bindings, new Date(doubtSinceMs), now);
  let asked = 0;
  const since = new Date(now.getTime() - DOUBT_LOOK_BACK_MS);
  for (const report of await newlyDoubted(bindings.db, since, READ_AT_ONCE)) {
    if (asked === PER_RUN) break;
    if (await checkAgain(bindings, report, now)) asked += 1;
  }
  for (const report of await waitingReports(bindings.db)) await settle(bindings, report, takes, now);
}
