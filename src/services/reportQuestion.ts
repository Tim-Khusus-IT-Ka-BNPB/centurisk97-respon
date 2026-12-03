import { toldSpan } from "../domain/backing";
import type { FieldStates } from "../domain/fieldState";
import type { Point } from "../domain/geo";
import type { TriageInput } from "../domain/triageRequest";
import type { ReportQuestion } from "../ports/signals";

type Asked = {
  readonly hazardType: string;
  readonly states: FieldStates;
  readonly districtCode: string;
  readonly point: Point | null;
  readonly sentMs: number;
  readonly base: number;
  readonly words: TriageInput | null;
};

// A report as data-processor is asked about it.
export function reportQuestion({
  hazardType,
  states,
  districtCode,
  point,
  sentMs,
  base,
  words,
}: Asked): ReportQuestion {
  const told = toldSpan(states, sentMs);
  const at = (ms: number) => new Date(ms).toISOString();
  return {
    hazard: hazardType,
    subtype: states.hazardSubtype?.state === "value" ? String(states.hazardSubtype.value) : "unknown",
    district: districtCode,
    point,
    told: told && { from: at(told.fromMs), to: at(told.toMs) },
    sent: at(sentMs),
    base,
    words,
  };
}
