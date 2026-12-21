import {
  answer as answerFormat,
  estimateAnswer as estimateFormat,
  estimateQuestion as estimateQuestionFormat,
  question as questionFormat,
} from "@centurisk97/platform/report-check";
import type { Backing, BackingState, HazardGroup } from "../domain/backing";
import type { Reading } from "../domain/level";
import type { ModelConcern, ModelJudgement } from "../domain/triage";
import type { EstimateAnswer, EstimateQuestion, ReportAnswer, ReportQuestion, SignalPort } from "../ports/signals";

// A data-processor whose answers a test sets as it goes. Its points are the real one's, and so is the format:
// a question the real one would refuse, or an answer it could not give, fails the test.
const PLAUSIBLE: Readonly<Record<ModelJudgement["plausible"], number>> = { likely: 10, unsure: 0, unlikely: -30 };
const CONCERN: Readonly<Record<ModelConcern, number>> = {
  test: -40,
  joke: -40,
  abuse: -40,
  notADisaster: -30,
  inconsistentHazard: -10,
  pastEvent: -5,
};
const DATA: Readonly<Partial<Record<BackingState, number>>> = { data: 15, danger: 5 };
const GROUPS: Readonly<Record<string, HazardGroup>> = {
  "earthquake tectonic": "A",
  "earthquake unknown": "A",
  "forestFire forest": "A",
  "flood riverOverflow": "B",
  "flood flashFlood": "B",
  "landslide slide": "B",
};

export function fakeDataProcessor() {
  const says = {
    // It does not answer.
    away: false,
    // The districts of the reports it gives no estimate of.
    refused: [] as readonly string[],
    state: "none" as BackingState,
    items: [] as Backing["items"],
    asked: ["BMKG", "Centurisk97"] as readonly string[],
    silent: [] as readonly string[],
    // Its AI's answers in turn, the last one again and again; null is no answer.
    judgements: [null] as (ModelJudgement | null)[],
    // Its AI's readings of the written words in turn, the last one again and again; null is none that can be
    // used, and undefined a data-processor from before readings, which gives no word of one.
    readings: [undefined] as (Reading | null | undefined)[],
    // The SI's estimates in turn, the last one again and again; null is none that can be used.
    estimates: [null] as EstimateAnswer["estimate"][],
    // What the SI was shown beside what backs a report.
    shown: { quake: null, rainForecast: null, lightning: null, history: null } as EstimateAnswer["shown"],
  };
  const questions: ReportQuestion[] = [];
  const estimated: EstimateQuestion[] = [];
  const check = async (question: ReportQuestion): Promise<ReportAnswer | null> => {
    questionFormat.parse(question);
    questions.push(question);
    if (says.away) return null;
    const group = GROUPS[`${question.hazard} ${question.subtype}`] ?? "C";
    const { items, asked, silent } = says;
    const state = group === "C" && (says.state === "none" || says.state === "unchecked") ? "unseeable" : says.state;
    const judgement =
      question.words === null
        ? null
        : ((says.judgements.length > 1 ? says.judgements.shift() : says.judgements[0]) as ModelJudgement | null);
    const points = judgement
      ? judgement.concerns.reduce((sum, one) => sum + CONCERN[one], PLAUSIBLE[judgement.plausible])
      : 0;
    const base = question.base + points;
    const written = question.words?.written;
    // Like the real one: no word of a reading unless the written words are named, and none of nothing written.
    const gives = written !== undefined && says.readings[0] !== undefined;
    const next = () => (says.readings.length > 1 ? says.readings.shift() : says.readings[0]);
    const reading = !gives ? undefined : written.length === 0 ? null : next();
    return answerFormat.parse({
      rules: 2,
      group,
      backing: { state, items, asked, silent },
      judgement,
      model: judgement || reading ? "recorded" : null,
      ...(reading === undefined ? {} : { reading }),
      base,
      score: Math.max(0, Math.min(100, base + (DATA[state] ?? 0))),
    });
  };
  const estimate = async (question: EstimateQuestion): Promise<EstimateAnswer | null> => {
    estimateQuestionFormat.parse(question);
    estimated.push(question);
    if (says.away || says.refused.includes(question.district)) return null;
    const next = says.estimates.length > 1 ? says.estimates.shift() : says.estimates[0];
    return estimateFormat.parse({ estimate: next, shown: says.shown });
  };
  return {
    says,
    // Every report it was asked about, and of those the ones its AI read.
    questions,
    read: () => questions.filter((one) => one.words !== null),
    // Every report the SI was asked for an estimate of.
    estimated,
    port: { after: async () => null, check, estimate } satisfies SignalPort,
  };
}
