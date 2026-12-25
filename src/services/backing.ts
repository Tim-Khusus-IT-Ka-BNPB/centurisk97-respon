import {
  type BackedReport,
  backedReport,
  backingOfReport,
  keepBacking,
  keepPeople,
  keepScore,
  keepTie,
  readOnce,
  reportsToBack,
  saveAll,
} from "../adapters/postgres/backing";
import { bringBack, freshFromData, setAside } from "../adapters/postgres/doubt";
import { draftPhotos } from "../adapters/postgres/photos";
import { keepLevel, keepReading, readingsOf } from "../adapters/postgres/readings";
import { signalsAround } from "../adapters/postgres/signals";
import { otherReporters, reporterLines } from "../adapters/postgres/triage";
import { type BackingState, toldSpan } from "../domain/backing";
import { DOUBT_LOOK_BACK_MS, dataOwed } from "../domain/doubt";
import { backed, evidenceOf, leveled, settle, withReading } from "../domain/level";
import { type Tie, tieOf } from "../domain/quakeTie";
import { DAY_MS, MINUTE_MS } from "../domain/time";
import { type TriageInput, triageInput } from "../domain/triageRequest";
import { isOvertaken, sqlState } from "../platform/database";
import type { ReportAnswer } from "../ports/signals";
import type { ServiceBindings } from "./bindings";
import { folderTakes } from "./doubt";
import { photosBack } from "./photoBacking";
import { reportQuestion } from "./reportQuestion";

// What outside data, and other people, say of a report. Which data backs it is data-processor's to say.

type Runs = Pick<ServiceBindings, "db" | "clock" | "signals" | "settings" | "log">;

// A report is looked up again every quarter of an hour for three days: hot spots, photos and other reports
// come later than it does.
const CHECKED_FOR_MS = 3 * DAY_MS;
const AGAIN_MS = 15 * MINUTE_MS;
const PER_RUN = 200;
// A report whose first reading doubts it is read a second time, and one whose reading failed is read again, for a
// day after its sender last told something, this many in one run. Three failed askings, and it is left as it is.
const READ_AGAIN_FOR_MS = DAY_MS;
const READ_AGAIN_PER_RUN = 20;
const READ_TRIES = 3;
// Farther than the quake rule looks to either side of the report's time.
const AROUND_MS = 2 * DAY_MS;

type Sent = Pick<
  BackedReport,
  "draftId" | "hazardType" | "districtCode" | "sender" | "numberKey" | "network" | "sentMs" | "states"
>;

// How many other senders say the same in the same district within a day of it, and whether a photo was taken there
// and then.
export async function behind(
  bindings: Pick<ServiceBindings, "db">,
  report: Sent,
): Promise<{ readonly otherPhones: number; readonly freshPhoto: boolean }> {
  const [others, photos] = await Promise.all([
    otherReporters(bindings.db, {
      hazardType: report.hazardType,
      districtCode: report.districtCode,
      sender: report.sender,
      numberKey: report.numberKey,
      network: report.network,
      since: new Date(report.sentMs - DAY_MS),
      until: new Date(report.sentMs + DAY_MS),
    }),
    draftPhotos(bindings.db, report.draftId),
  ]);
  return { otherPhones: others, freshPhoto: await photosBack(bindings, photos, report.states, report.sentMs) };
}

// The quake an earthquake report tells of, by the rule.
async function quakeTie(bindings: Runs, report: BackedReport): Promise<Tie | null> {
  const span = report.hazardType === "earthquake" ? toldSpan(report.states, report.sentMs) : null;
  if (span === null) return null;
  const { point, districtCode, sentMs } = report;
  const quakes = await signalsAround(
    bindings.db,
    ["quake"],
    new Date(span.fromMs - AROUND_MS),
    new Date(span.toMs + AROUND_MS),
    districtCode.slice(0, 5),
  );
  return tieOf({ ...span, point, districtCode, sentMs }, quakes);
}

// What the AI reads of a report: its values, and its sender's words, those of the news sent since too.
const wordsOf = async ({ db }: Runs, { reportId, draftId, told, states, sentMs }: BackedReport): Promise<TriageInput> =>
  triageInput(states, await reporterLines(db, draftId, told, reportId), sentMs);

// What the AI is to read of a report it did not answer about when it was sent, or whose sender first wrote in news:
// for a day after they last told something, at each look.
async function unread(bindings: Runs, report: BackedReport): Promise<TriageInput | null> {
  const owed = report.newsUnread || (report.triage.reasons.includes("modelOff") && !report.oneTap);
  return owed && bindings.clock.now() - report.toldMs < DAY_MS ? wordsOf(bindings, report) : null;
}

// Looked up and kept, with how sure the report is now, the level that comes to (decision 0021) and the quake the
// rule ties it to. Null when data-processor does not answer, or is not asked: what it said before stays, and the
// level goes by that and by what respon judges itself, the people and the photos. A report whose level is
// Sampah is set aside when the folder takes reports and no data is owed. One in there comes back by itself once
// something confirms it; a life told at risk took it out when it was told.
async function backReport(
  bindings: Runs,
  report: BackedReport,
  takes: boolean,
  asks = true,
): Promise<ReportAnswer | null> {
  const words = await unread(bindings, report);
  const answer = asks
    ? await bindings.signals.check(reportQuestion({ ...report, base: report.triage.base, words }))
    : null;
  const now = new Date(bindings.clock.now());
  const [found, kept, before] = await Promise.all([
    behind(bindings, report),
    readingsOf(bindings.db, report.reportId),
    backingOfReport(bindings.db, report.reportId),
  ]);
  const people = { otherPhones: found.otherPhones > 0, freshPhoto: found.freshPhoto };
  const [first, second] = withReading(kept, answer?.reading);
  const evidenceWith = (data: BackingState | null) =>
    evidenceOf(report.triage.reasons, report.states, settle(first, second, report.wrote), { ...found, data });
  if (answer === null) {
    const evidence = evidenceWith(before?.state ?? null);
    await saveAll(bindings.db, [keepPeople(report.reportId, people), keepLevel(report.reportId, leveled(evidence))]);
    if (report.inFolder && backed(evidence)) await bringBack(bindings.db, report.ticketNumber, now);
    return null;
  }
  const { state } = answer.backing;
  const evidence = evidenceWith(state);
  const reached = leveled(evidence);
  const tie = await quakeTie(bindings, report);
  await saveAll(bindings.db, [
    freshFromData(report.reportId, state, now),
    keepBacking(report.reportId, answer, people, now),
    keepScore(report, answer),
    ...(tie === null ? [] : [keepTie(report.reportId, tie.quake, tie.sure, now)]),
    ...(answer.reading === undefined || words?.written.length === 0
      ? []
      : [keepReading(report.reportId, answer.model, answer.reading, now)]),
    keepLevel(report.reportId, reached),
  ]);
  const { ticketNumber, revision, inFolder } = report;
  const { group } = answer;
  if (inFolder && backed(evidence)) await bringBack(bindings.db, ticketNumber, now);
  const junk = !inFolder && first !== null && second !== null && reached.level === "sampah";
  if (junk && takes && !dataOwed(group, state)) {
    const sentAfter = new Date(now.getTime() - DOUBT_LOOK_BACK_MS);
    await setAside(bindings.db, { ticketNumber, revision, group, first, second, sentAfter }, now);
  }
  return answer;
}

// What came with news counts as soon as it is sent. The data is asked about it at the job's next look, which works the
// level out again as well: the news is kept by now, so nothing that goes wrong here fails it.
export async function relevel(bindings: Runs, ticketNumber: string): Promise<void> {
  try {
    await backReport(bindings, await backedReport(bindings.db, ticketNumber), false, false);
  } catch (error) {
    const state = sqlState(error);
    bindings.log.error({ event: "relevel.failed", errorCode: "relevel.failed", ...(state ? { sqlState: state } : {}) });
  }
}

// The AI's next reading of a report, kept as it comes, and the level that follows: the second where the first
// doubts it, the first where the asking failed. False when data-processor does not answer.
async function readAgain(bindings: Runs, report: BackedReport, takes: boolean): Promise<boolean> {
  const words = await wordsOf(bindings, report);
  const answer = await bindings.signals.check(reportQuestion({ ...report, base: 0, words }));
  if (answer === null) return false;
  const now = new Date(bindings.clock.now());
  await saveAll(bindings.db, [keepReading(report.reportId, answer.model, answer.reading ?? null, now)]);
  return (await backReport(bindings, { ...report, newsUnread: false }, takes)) !== null;
}

// A report others kept writing to while it was saved is left for the next look, and holds up none of the rest.
const leftForLater = (error: unknown): true => {
  if (isOvertaken(error)) return true;
  throw error;
};

// One report data-processor gives no answer for never holds up the rest; this many in one run, and it is away.
const MISSES = 3;
// The reports it gave none for: when last, and how often lately. Each is asked about once more at the next look, as it
// may have been away for a moment, and from then on after as long as one it answered. And the last report looked at with
// no answer. One process at a time does the timed work, so both are kept here alone.
const unanswered = new Map<string, { readonly atMs: number; readonly times: number }>();
let lastSilent: Pick<BackedReport, "sentMs" | "ticketNumber"> = { sentMs: 0, ticketNumber: "" };

// Each minute: every report that is due. The ones data-processor gives no answer for, all the rest too while it is
// away, go by what respon judges itself. Such a look counts as no check, so they take turns by when they were sent:
// each look goes on after the last one of the look before, and from the start again past the newest.
export async function runBacking(bindings: Runs): Promise<void> {
  const now = bindings.clock.now();
  const takes = await folderTakes(bindings, new Date(now));
  for (const [ticketNumber, { atMs }] of unanswered) if (atMs <= now - AGAIN_MS) unanswered.delete(ticketNumber);
  const missed = new Set<string>();
  const ask = async (reports: readonly BackedReport[], look: (report: BackedReport) => Promise<boolean>) => {
    for (const report of reports) {
      if (missed.size === MISSES) return;
      const { ticketNumber } = report;
      const times = unanswered.get(ticketNumber)?.times ?? 0;
      if (times > 1 || missed.has(ticketNumber)) continue;
      if (await look(report).catch(leftForLater)) unanswered.delete(ticketNumber);
      else {
        unanswered.set(ticketNumber, { atMs: now, times: times + 1 });
        missed.add(ticketNumber);
      }
    }
  };
  const unsettled = await readOnce(bindings.db, {
    toldAfter: new Date(now - READ_AGAIN_FOR_MS),
    failedAfter: new Date(now - AGAIN_MS),
    tries: READ_TRIES,
    limit: READ_AGAIN_PER_RUN,
    unasked: false,
  });
  await ask(unsettled, (report) => readAgain(bindings, report, takes));
  const due = {
    sentAfter: new Date(now - CHECKED_FOR_MS),
    checkedBefore: new Date(now - AGAIN_MS),
    limit: PER_RUN,
  };
  await ask(
    await reportsToBack(bindings.db, due),
    async (report) => (await backReport(bindings, report, takes)) !== null,
  );
  if (unanswered.size === 0) return;
  for (const report of await reportsToBack(bindings.db, { ...due, after: lastSilent })) {
    // Its turn is taken even where the look at it fails, so it holds up the others for one minute at most.
    lastSilent = report;
    await backReport(bindings, report, takes, false).catch(leftForLater);
  }
}

// From the command line: every report the AI was never asked about although its sender wrote something, however
// long ago it was sent, is read as one sent today is, and a second time where that reading doubts it. For the
// reports sent before readings were kept (decision 0021), and for those sent while data-processor was silent for
// over a day. The folder's own rule stands: it takes no report sent over a day ago, and none an officer worked on.
// How many askings were answered, and whether data-processor stopped answering before the end.
export async function readUnread(bindings: Runs): Promise<{ readonly asked: number; readonly stopped: boolean }> {
  const now = bindings.clock.now();
  const takes = await folderTakes(bindings, new Date(now));
  let asked = 0;
  for (;;) {
    const reports = await readOnce(bindings.db, {
      toldAfter: new Date(0),
      // One whose asking fails in this run is left for the next.
      failedAfter: new Date(now - 1),
      tries: READ_TRIES,
      limit: READ_AGAIN_PER_RUN,
      unasked: true,
    });
    if (reports.length === 0) return { asked, stopped: false };
    for (const report of reports) {
      if (!(await readAgain(bindings, report, takes))) return { asked, stopped: true };
      asked += 1;
    }
  }
}
