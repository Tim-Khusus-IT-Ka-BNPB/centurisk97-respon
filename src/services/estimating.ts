import type { BackedReport } from "../adapters/postgres/backing";
import { keepEstimate, reportsToEstimate } from "../adapters/postgres/estimates";
import { reporterLines } from "../adapters/postgres/triage";
import { RENEWED_FOR_MS } from "../domain/estimate";
import type { FieldStates } from "../domain/fieldState";
import { senderOf } from "../domain/level";
import { DAY_MS, MINUTE_MS } from "../domain/time";
import { triageInput } from "../domain/triageRequest";
import type { EstimateQuestion } from "../ports/signals";
import { behind } from "./backing";
import type { ServiceBindings } from "./bindings";
import { estimateQuestion } from "./reportQuestion";

// How likely the SI finds it that a report is real, weighed against everything outside data says there (decision
// 0025). It is asked in the background only, never while a reporter waits, and only the desk's page of the report
// reads it.

type Runs = Pick<ServiceBindings, "db" | "clock" | "signals" | "settings">;

// A report with no estimate gets one for a month after it was sent. After three askings that gave nothing it is asked
// about at the growing gaps, as one with an estimate is, and left once those end.
const FIRST_FOR_MS = 30 * DAY_MS;
const TRIES = 3;
// Whatever came of an asking, none follows it sooner.
const AGAIN_MS = 15 * MINUTE_MS;
const PER_RUN = 20;
// One report data-processor gives no answer for never holds up the rest; this many in one run, and it is away.
const MISSES = 3;

// The privacy text that first names what respon tells the SI beside a report. Of a report sent under an older one, it
// tells nothing.
const TELLS_BEHIND = 9;

// What respon knows beside a report: who else told of it, a photo, how its place is known, and its sender's past.
async function behindOf(bindings: Runs, report: BackedReport): Promise<EstimateQuestion["behind"]> {
  if (report.privacyVersion < TELLS_BEHIND) return null;
  const { otherPhones, freshPhoto } = await behind(bindings, report);
  const { place, history } = senderOf(report.triage.reasons);
  return { otherSenders: otherPhones, photoAtPlace: freshPhoto, place, past: history };
}

// The report as its reporter told it, its news too. What an officer set since is no word of theirs.
async function questionOf(bindings: Runs, report: BackedReport): Promise<EstimateQuestion> {
  const lines = await reporterLines(bindings.db, report.draftId, report.told, report.reportId);
  const states = Object.fromEntries(
    Object.entries(report.states).filter(([, state]) => !("origin" in state && state.origin === "officer")),
  ) as FieldStates;
  return estimateQuestion(report, triageInput(states, lines, report.sentMs), await behindOf(bindings, report));
}

// Each minute: every report that is due, until data-processor seems away. An answer counts from when its
// report was read, so what changed while the SI was asked still counts as new.
export async function runEstimates(bindings: Runs): Promise<void> {
  if (bindings.settings.signals === null) return;
  const nowMs = bindings.clock.now();
  const now = new Date(nowMs);
  const due = await reportsToEstimate(bindings.db, {
    now,
    sentAfter: new Date(nowMs - FIRST_FOR_MS),
    renewedAfter: new Date(nowMs - RENEWED_FOR_MS),
    askedBefore: new Date(nowMs - AGAIN_MS),
    tries: TRIES,
    limit: PER_RUN,
  });
  let missed = 0;
  for (const report of due) {
    const answer = await bindings.signals.estimate(await questionOf(bindings, report));
    if (answer !== null) await keepEstimate(bindings.db, report, answer, now);
    else if (++missed === MISSES) return;
  }
}
