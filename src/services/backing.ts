import {
  type BackedReport,
  backedReport,
  keepBacking,
  keepScore,
  keepTie,
  type People,
  reportsToBack,
  saveAll,
} from "../adapters/postgres/backing";
import { freshFromData } from "../adapters/postgres/doubt";
import { draftPhotos } from "../adapters/postgres/photos";
import { signalsAround } from "../adapters/postgres/signals";
import { otherReporters, reporterLines } from "../adapters/postgres/triage";
import { toldSpan } from "../domain/backing";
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
// Farther than the quake rule looks to either side of the report's time.
const AROUND_MS = 2 * DAY_MS;

type Sent = Pick<BackedReport, "draftId" | "hazardType" | "districtCode" | "sender" | "sentMs" | "states">;

// Another sender saying the same in the same district, and a photo taken there and then.
export async function peopleBehind(bindings: Pick<ServiceBindings, "db">, report: Sent): Promise<People> {
  const [others, photos] = await Promise.all([
    otherReporters(bindings.db, {
      hazardType: report.hazardType,
      districtCode: report.districtCode,
      sender: report.sender,
      since: new Date(report.sentMs - DAY_MS),
    }),
    draftPhotos(bindings.db, report.draftId),
  ]);
  return {
    otherPhones: others > 0,
    freshPhoto: await photosBack(bindings, photos, report.states, report.sentMs),
  };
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

// Looked up and kept, with how sure the report is now and the quake the rule ties it to; null when data-processor
// does not answer, and what was known stays.
async function backReport(bindings: Runs, report: BackedReport): Promise<ReportAnswer | null> {
  const words = await unread(bindings, report);
  const answer = await bindings.signals.check(reportQuestion({ ...report, base: report.triage.base, words }));
  if (answer === null) return null;
  const now = new Date(bindings.clock.now());
  const [people, tie] = await Promise.all([peopleBehind(bindings, report), quakeTie(bindings, report)]);
  await saveAll(bindings.db, [
    freshFromData(report.reportId, answer.backing.state, now),
    keepBacking(report.reportId, answer, people, now),
    keepScore(report, answer),
    ...(tie === null ? [] : [keepTie(report.reportId, tie.quake, tie.sure, now)]),
  ]);
  return answer;
}

// Each minute: every report that is due, until data-processor no longer answers.
export async function runBacking(bindings: Runs): Promise<void> {
  const now = bindings.clock.now();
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
