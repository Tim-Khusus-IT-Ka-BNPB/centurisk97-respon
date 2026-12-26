import { type Answer, MODEL_CONCERNS, type ModelConcern } from "@centurisk97/platform/report-check";
import { BACKED, type BackingState } from "./backing";
import { type ChronologyValue, countOf, type FieldState, type FieldStates, type PlaceValue } from "./fieldState";
import type { FieldId } from "./fields/catalogue";
import { saysAllSafe } from "./turn/found";

// How sure the desk can be of a report, decided when it is sent, so the right BPBD gets it at once and
// the desk knows what to look at first. Respon adds up what it knows itself; data-processor adds what its AI and
// the data say, and answers the score. No report is held back on it (src/domain/doubt.ts sets some aside, later).

export const TRIAGE_TIERS = ["darurat", "tinggi", "sedang", "rendah"] as const;
export type TriageTier = (typeof TRIAGE_TIERS)[number];

export type { ModelConcern };
// What the model may say worries it about a report, and its judgement: the report-check format's.
export { MODEL_CONCERNS };
export type ModelJudgement = NonNullable<Answer["judgement"]>;

export type TriageSignals = {
  // The reporter said a life is at risk now, someone is trapped, missing or badly hurt, or the AI heard one in danger.
  readonly lifeAtRisk: boolean;
  // How the place is known: a phone's reading inside the village, a village searched by name, or a
  // reading with doubts (another time zone, abroad, a jump).
  readonly place: "gps" | "searched" | "doubted";
  // Photos from a camera, with their place on them.
  readonly livePhotos: number;
  // Other reporters of the same hazard in the same district in the last day.
  readonly otherReporters: number;
  // What this sender's earlier reports came to: one handled, none, or one found not to be true.
  readonly history: "handled" | "none" | "invalid";
  readonly completePercent: number;
  // The device or account it came from had a message refused as misuse this week.
  readonly struck: boolean;
  // The AI heard someone in danger in the reporter's words.
  readonly lifeHeard?: boolean;
};

export const TRIAGE_REASONS = [
  "lifeAtRisk",
  "lifeHeard",
  "gps",
  "searched",
  "doubted",
  "livePhoto",
  "otherReporters",
  "handledBefore",
  "invalidBefore",
  "detailed",
  "struck",
  "modelLikely",
  "modelUnsure",
  "modelUnlikely",
  "modelOff",
  ...MODEL_CONCERNS.map((concern) => `concern.${concern}` as const),
  "dataSeen",
  "dataDanger",
] as const;
export type TriageReason = (typeof TRIAGE_REASONS)[number];

export type Triage = {
  readonly tier: TriageTier;
  readonly score: number;
  // What it is before the data's points: the data may say more later.
  readonly base: number;
  readonly reasons: readonly TriageReason[];
};

// What data-processor answers of a report, as far as the score goes.
export type Checked = {
  readonly judgement: ModelJudgement | null;
  readonly state: BackingState;
  readonly base: number;
  readonly score: number;
};

const BASE = 40;
const PLACE = { gps: 20, searched: 0, doubted: -20 } as const;
const PLACE_REASON = { gps: "gps", searched: "searched", doubted: "doubted" } as const;
const PLAUSIBLE_REASON = { likely: "modelLikely", unsure: "modelUnsure", unlikely: "modelUnlikely" } as const;
const TIER_FLOOR = { tinggi: 70, sedang: 40 } as const;

// What Respon knows of a report itself, before the AI and the data: its place, photos, other phones, its sender's
// past.
export function ownScore(signals: TriageSignals): { readonly base: number; readonly reasons: readonly TriageReason[] } {
  const reasons: TriageReason[] = [];
  let base = BASE + PLACE[signals.place];
  reasons.push(PLACE_REASON[signals.place]);
  if (signals.livePhotos > 0) {
    base += 15;
    reasons.push("livePhoto");
  }
  if (signals.otherReporters > 0) {
    base += Math.min(signals.otherReporters, 2) * 10;
    reasons.push("otherReporters");
  }
  if (signals.history === "handled") {
    base += 10;
    reasons.push("handledBefore");
  } else if (signals.history === "invalid") {
    base -= 25;
    reasons.push("invalidBefore");
  }
  if (signals.completePercent >= 60) {
    base += 5;
    reasons.push("detailed");
  }
  if (signals.struck) {
    base -= 30;
    reasons.push("struck");
  }
  return { base, reasons };
}

const tierOf = (score: number): TriageTier =>
  score >= TIER_FLOOR.tinggi ? "tinggi" : score >= TIER_FLOOR.sedang ? "sedang" : "rendah";

const dataReason = (state: BackingState): TriageReason[] =>
  BACKED.includes(state) ? [state === "data" ? "dataSeen" : "dataDanger"] : [];

const judged = (judgement: ModelJudgement | null): TriageReason[] =>
  judgement === null
    ? ["modelOff"]
    : [PLAUSIBLE_REASON[judgement.plausible], ...judgement.concerns.map((one) => `concern.${one}` as const)];

// How sure the desk can be of a report: what Respon knows, with data-processor's answer; null when it gave none.
export function triage(signals: TriageSignals, checked: Checked | null): Triage {
  const own = ownScore(signals);
  const reasons = [
    ...own.reasons,
    ...judged(checked?.judgement ?? null),
    ...(checked === null ? [] : dataReason(checked.state)),
  ];
  const { base, score } = checked ?? { base: own.base, score: Math.max(0, Math.min(100, own.base)) };
  // That the AI heard it is named too, as in news.
  if (signals.lifeHeard) reasons.unshift("lifeHeard");
  if (signals.lifeAtRisk) reasons.unshift("lifeAtRisk");
  return { tier: signals.lifeAtRisk ? "darurat" : tierOf(score), score, base, reasons };
}

const DATA_REASONS: readonly TriageReason[] = ["dataSeen", "dataDanger"];

// The same, when the data says something else later, or the AI answers at last. A life at risk stays what it is.
export const rescored = (before: Pick<Triage, "tier" | "reasons">, checked: Checked): Triage => ({
  tier: before.tier === "darurat" ? "darurat" : tierOf(checked.score),
  score: checked.score,
  base: checked.base,
  reasons: [
    ...before.reasons.filter(
      (one) => !DATA_REASONS.includes(one) && (checked.judgement === null || one !== "modelOff"),
    ),
    ...(checked.judgement === null ? [] : judged(checked.judgement)),
    ...dataReason(checked.state),
  ],
});

const told = (states: FieldStates, id: FieldId): unknown => {
  const state = states[id];
  return state?.state === "value" ? state.value : null;
};

const toldOneOf = (states: FieldStates, id: FieldId, options: readonly string[]): boolean =>
  options.includes(told(states, id) as string);

// Steps of the guided chronology that tell of people trapped, buried or swept away.
export const PEOPLE_STEPS = ["peopleBuried", "residentsTrapped", "peopleTrapped", "peopleSweptAway"] as const;
// And of a slope still moving, or of a river a landslide has closed.
const SLOPE_STEPS = ["stillMoving", "riverBlocked", "riverDammed"] as const;

const hasStep = (states: FieldStates, step: string): boolean =>
  (told(states, "chronology") as ChronologyValue | null)?.steps.flat().includes(step) === true;

// Steps read from a story whose own words say that all are safe by now tell of who was in danger before. Those a
// reporter tapped stand.
const isPast = ({ trapped, chronology }: FieldStates): boolean =>
  // Asked only of a chronology that has steps.
  "quote" in (chronology as FieldState) &&
  trapped?.state === "none" &&
  "quote" in trapped &&
  saysAllSafe(trapped.translation ?? trapped.quote);

// What tells of a life at risk: someone trapped, someone needing medical help now, a landslide told still
// growing, or one of the steps above.
const RISKS: readonly ((states: FieldStates) => boolean)[] = [
  (states) => toldOneOf(states, "trapped", ["seen", "heardOf"]),
  (states) => toldOneOf(states, "medicalHelp", ["seriousInjuries", "suddenIllness", "both"]),
  (states) => told(states, "hazardType") === "landslide" && told(states, "currentState") === "growing",
  ...PEOPLE_STEPS.map((step) => (states: FieldStates) => hasStep(states, step) && !isPast(states)),
  ...SLOPE_STEPS.map((step) => (states: FieldStates) => hasStep(states, step)),
];
// And anyone missing, dead or hurt.
export const RISK_COUNTS: readonly FieldId[] = ["missing", "dead", "injured"];

// The later values tell of a life at risk that the earlier ones did not, or of more people missing, dead or hurt.
// Those hurt do not count once they are told to need no more help: "Tidak ada, sudah tertangani".
export const riskTold = (before: FieldStates, after: FieldStates): boolean =>
  RISKS.some((risk) => risk(after) && !risk(before)) ||
  RISK_COUNTS.some(
    (id) =>
      !(id === "injured" && after.medicalHelp?.state === "none") &&
      (countOf(after[id]) ?? 0) > (countOf(before[id]) ?? 0),
  );

// A life at risk, as the report tells it: the emergency path, someone in danger now whom the AI heard, as in news, or any
// of the above. Nobody hurt yet, told or tapped, says nothing of a house the water is still filling.
export const lifeAtRiskOf = (states: FieldStates, emergency: boolean, heard = false): boolean =>
  emergency || heard || riskTold({}, states);

type SentPhoto = { readonly badge: string; readonly far: boolean; readonly doubts: readonly string[] };

// How the place is known: any photo's reading in doubt outweighs the rest; else a phone's reading
// inside the village, else a village searched by name.
export function placeSignal(states: FieldStates, photos: readonly SentPhoto[]): TriageSignals["place"] {
  if (photos.some((photo) => photo.doubts.length > 0)) return "doubted";
  const place = states.place;
  const precision = place?.state === "value" ? (place.value as PlaceValue).precision : null;
  return precision === "gpsPoint" ? "gps" : "searched";
}

// Photos from a camera with their place on them, taken near the reported place.
export const livePhotoCount = (photos: readonly SentPhoto[]): number =>
  photos.filter((photo) => photo.badge !== "none" && !photo.far).length;
