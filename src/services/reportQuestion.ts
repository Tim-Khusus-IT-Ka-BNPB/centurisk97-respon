import { toldSpan } from "../domain/backing";
import type { FieldStates } from "../domain/fieldState";
import type { Point } from "../domain/geo";
import type { TriageInput } from "../domain/triageRequest";
import type { EstimateQuestion, ReportQuestion } from "../ports/signals";

type Report = {
  readonly hazardType: string;
  readonly states: FieldStates;
  readonly districtCode: string;
  readonly point: Point | null;
  readonly sentMs: number;
};

// What a report tells of, where and when, as every question about it says it.
function told({ hazardType, states, districtCode, point, sentMs }: Report) {
  const span = toldSpan(states, sentMs);
  const at = (ms: number) => new Date(ms).toISOString();
  return {
    hazard: hazardType,
    district: districtCode,
    point,
    told: span && { from: at(span.fromMs), to: at(span.toMs) },
    sent: at(sentMs),
  };
}

// A report as data-processor is asked about it.
export const reportQuestion = ({
  base,
  words,
  ...report
}: Report & { readonly base: number; readonly words: TriageInput | null }): ReportQuestion => {
  const { hazardSubtype } = report.states;
  return {
    ...told(report),
    subtype: hazardSubtype?.state === "value" ? String(hazardSubtype.value) : "unknown",
    base,
    words,
  };
};

// The same report as the SI is asked how likely it is real: of its lines only those its sender wrote, and beside it
// what respon knows itself.
export const estimateQuestion = (
  report: Report,
  { words: _, ...tapped }: TriageInput,
  behind: EstimateQuestion["behind"],
): EstimateQuestion => ({ ...told(report), report: tapped, behind });
