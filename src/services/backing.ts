import {
  type BackedReport,
  backedReport,
  keepBacking,
  keepScore,
  keepTie,
  type People,
  readOnce,
  reportsToBack,
  saveAll,
} from "../adapters/postgres/backing";
import { freshFromData } from "../adapters/postgres/doubt";
import { draftPhotos } from "../adapters/postgres/photos";
import { keepLevel, keepReading, readingsOf } from "../adapters/postgres/readings";
import { signalsAround } from "../adapters/postgres/signals";
import { otherReporters, reporterLines } from "../adapters/postgres/triage";
import { toldSpan } from "../domain/backing";
import { evidenceOf, leveled, settle, withReading } from "../domain/level";
import { type Tie, tieOf } from "../domain/quakeTie";
import { DAY_MS, MINUTE_MS } from "../domain/time";
import { type TriageInput, triageInput } from "../domain/triageRequest";
import type { ReportAnswer } from "../ports/signals";
import type { ServiceBindings } from "./bindings";
import { photosBack } from "./photoBacking";
import { reportQuestion } from "./reportQuestion";

// What outside data, and other people, say of a report. Which data backs it is data-processor's to say.

type Runs = Pick<ServiceBindings, "db" | "clock" | "signals">;

// A report is looked up again every quarter of an hour for three days: hot spots, photos and other reports
// come later than it does.
const CHECKED_FOR_MS = 3 * DAY_MS;
const AGAIN_MS = 15 * MINUTE_MS;
const PER_RUN = 200;
// A report whose first reading doubts it is read a second time for a day after it was sent, this many in one run.
const READ_AGAIN_FOR_MS = DAY_MS;
const READ_AGAIN_PER_RUN = 20;
// Farther than the quake rule looks to either side of the report's time.
const AROUND_MS = 2 * DAY_MS;

type Sent = Pick<BackedReport, "draftId" | "hazardType" | "districtCode" | "sender" | "sentMs" | "states">;

// How many other senders say the same in the same district, and whether a photo was taken there and then.
async function behind(
  bindings: Pick<ServiceBindings, "db">,
  report: Sent,
): Promise<{ readonly otherPhones: number; readonly freshPhoto: boolean }> {
  const [others, photos] = await Promise.all([
    otherReporters(bindings.db, {
      hazardType: report.hazardType,
      districtCode: report.districtCode,
      sender: report.sender,
      since: new Date(report.sentMs - DAY_MS),
    }),
    draftPhotos(bindings.db, report.draftId),
  ]);
  return { otherPhones: others, freshPhoto: await photosBack(bindings, photos, report.states, report.sentMs) };
}

// Another sender saying the same in the same district, and a photo taken there and then.
export async function peopleBehind(bindings: Pick<ServiceBindings, "db">, report: Sent): Promise<People> {
  const { otherPhones, freshPhoto } = await behind(bindings, report);
  return { otherPhones: otherPhones > 0, freshPhoto };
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

// What the AI is to read of a report it did not answer about when it was sent: for a day after, at each look.
async function unread(bindings: Runs, report: BackedReport): Promise<TriageInput | null> {
  const asked = report.triage.reasons.includes("modelOff") && !report.oneTap;
  if (!asked || bindings.clock.now() - report.sentMs >= DAY_MS) return null;
  const words = await reporterLines(bindings.db, report.draftId, report.told);
  return triageInput(report.states, words, report.sentMs);
}

// Looked up and kept, with how sure the report is now, the level that comes to (kept beside the score, decision
// 0021) and the quake the rule ties it to; null when data-processor does not answer, and what was known stays.
async function backReport(bindings: Runs, report: BackedReport): Promise<ReportAnswer | null> {
  const words = await unread(bindings, report);
  const answer = await bindings.signals.check(reportQuestion({ ...report, base: report.triage.base, words }));
  if (answer === null) return null;
  const now = new Date(bindings.clock.now());
  const [found, tie, kept] = await Promise.all([
    behind(bindings, report),
    quakeTie(bindings, report),
    readingsOf(bindings.db, report.reportId),
  ]);
  const people = { otherPhones: found.otherPhones > 0, freshPhoto: found.freshPhoto };
  const settled = settle(...withReading(kept, answer.reading));
  const evidence = evidenceOf(report.triage.reasons, report.states, settled, { ...found, data: answer.backing.state });
  await saveAll(bindings.db, [
    freshFromData(report.reportId, answer.backing.state, now),
    keepBacking(report.reportId, answer, people, now),
    keepScore(report, answer),
    ...(tie === null ? [] : [keepTie(report.reportId, tie.quake, tie.sure, now)]),
    ...(answer.reading === undefined ? [] : [keepReading(report.reportId, answer.model, answer.reading, now)]),
    keepLevel(report.reportId, leveled(evidence)),
  ]);
  return answer;
}

// The AI's second reading of a report its first one doubts, kept as it comes, and the level that follows. False
// when data-processor does not answer.
async function readAgain(bindings: Runs, report: BackedReport): Promise<boolean> {
  const lines = await reporterLines(bindings.db, report.draftId, report.told);
  const words = triageInput(report.states, lines, report.sentMs);
  const answer = await bindings.signals.check(reportQuestion({ ...report, base: 0, words }));
  if (answer === null) return false;
  const now = new Date(bindings.clock.now());
  await saveAll(bindings.db, [keepReading(report.reportId, answer.model, answer.reading ?? null, now)]);
  return (await backReport(bindings, report)) !== null;
}

// Each minute: every report that is due, until data-processor no longer answers.
export async function runBacking(bindings: Runs): Promise<void> {
  const now = bindings.clock.now();
  const doubted = await readOnce(bindings.db, {
    sentAfter: new Date(now - READ_AGAIN_FOR_MS),
    failedAfter: new Date(now - AGAIN_MS),
    limit: READ_AGAIN_PER_RUN,
  });
  for (const report of doubted) if (!(await readAgain(bindings, report))) return;
  const due = await reportsToBack(bindings.db, {
    sentAfter: new Date(now - CHECKED_FOR_MS),
    checkedBefore: new Date(now - AGAIN_MS),
    limit: PER_RUN,
  });
  for (const report of due) if ((await backReport(bindings, report)) === null) return;
}

// What stands behind one report as of now; null when data-processor does not answer.
export async function backingNow(bindings: Runs, ticketNumber: string): Promise<ReportAnswer | null> {
  return backReport(bindings, await backedReport(bindings.db, ticketNumber));
}
