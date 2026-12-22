import seasons from "../../db/reference/landslide-history.json" with { type: "json" };
import record from "../../db/reference/landslide-record.json" with { type: "json" };
import type { Signal } from "./backing";
import { feltAt, toldSpan } from "./backing";
import { localDate } from "./eventTime";
import type { FieldStates } from "./fieldState";
import type { Point } from "./geo";
import { DAY_MS } from "./time";

// Where a landslide is likelier now, "Rawan longsor" (docs: data-processor-plan, section 3). Tested on 27 October
// to 27 November 2026: the season's list with the flood level held 28 of 69 landslides while naming 5% of the
// regencies a day; with those that had a flood in the three days before, 34 of 69 while naming 7%.

// After a flood, or a quake felt this strongly, slopes are watched for three days.
const WATCH_MS = 3 * DAY_MS;
export const STRONG_SHAKING = 5;
// No weaker quake is felt that strongly anywhere.
export const STRONG_MAGNITUDE = 4.5;

// For each month, the tenth of the regencies with the most landslides in it, the month before and the month
// after, 2015 to 2025, and how many (BNPB's list).
const SEASONS: Readonly<Record<string, readonly (readonly [string, number])[]>> = seasons as never;

// How many landslides each regency has on BNPB's list, 2015 to 2025. A 0 is written only where the same list holds 25
// floods or more; a regency with little of anything recorded is left out, so nothing is said of its slopes.
const RECORD: Readonly<Record<string, number>> = record;

const seasonOf = (nowMs: number): ReadonlyMap<string, number> =>
  new Map(SEASONS[Number(localDate(nowMs, "WIB").slice(5, 7))]);

export type WatchReason =
  | { readonly kind: "season"; readonly level: number; readonly count: number }
  | { readonly kind: "flood"; readonly untilMs: number }
  | { readonly kind: "quake"; readonly magnitude: number; readonly untilMs: number };

export type Watched = { readonly regencyCode: string; readonly reasons: readonly WatchReason[] };

export type WatchInputs = {
  readonly nowMs: number;
  // Each regency's flood level now, where it is above Aman.
  readonly levels: ReadonlyMap<string, number>;
  // When each regency last had a flood an officer took up.
  readonly floods: ReadonlyMap<string, number>;
  readonly quakes: readonly Signal[];
  // Each regency's middle.
  readonly centres: ReadonlyMap<string, Point>;
};

const felt = (quake: Signal, point: Point | null): number => feltAt(quake, { point }) ?? 0;
// Stryker disable next-line EqualityOperator: a quake felt at exactly 5 is not writable in floats
const shookHard = (quake: Signal, point: Point | null): boolean => felt(quake, point) >= STRONG_SHAKING;

// The strongest quake of the last three days that shook a place hard, if any.
const strongQuake = (quakes: readonly Signal[], point: Point | null, nowMs: number): Signal | undefined =>
  quakes
    .filter(({ startsAtMs }) => startsAtMs <= nowMs && nowMs < startsAtMs + WATCH_MS)
    .filter((quake) => shookHard(quake, point))
    .sort((a, b) => felt(b, point) - felt(a, point))[0];

// The regencies to watch: those with more reasons first, then those with more landslides in these months.
export function slideWatch({ nowMs, levels, floods, quakes, centres }: WatchInputs): Watched[] {
  const season = seasonOf(nowMs);
  const codes = new Set([...levels.keys(), ...floods.keys(), ...centres.keys()]);
  const watched = [...codes].map((regencyCode) => {
    const reasons: WatchReason[] = [];
    const level = levels.get(regencyCode);
    const count = season.get(regencyCode);
    if (level !== undefined && count !== undefined) reasons.push({ kind: "season", level, count });
    const floodUntilMs = (floods.get(regencyCode) ?? Number.NEGATIVE_INFINITY) + WATCH_MS;
    if (nowMs < floodUntilMs) reasons.push({ kind: "flood", untilMs: floodUntilMs });
    const quake = strongQuake(quakes, centres.get(regencyCode) ?? null, nowMs);
    if (quake !== undefined)
      reasons.push({ kind: "quake", magnitude: Number(quake.value.magnitude), untilMs: quake.startsAtMs + WATCH_MS });
    return { regencyCode, reasons };
  });
  const count = (one: Watched) => season.get(one.regencyCode) ?? 0;
  return watched
    .filter(({ reasons }) => reasons.length > 0)
    .sort(
      (a, b) =>
        b.reasons.length - a.reasons.length || count(b) - count(a) || a.regencyCode.localeCompare(b.regencyCode),
    );
}

export type SlideNote = {
  readonly kind: "flood" | "quake";
  readonly untilMs: number;
  // The landslides on record there, or null when the record is too thin to say.
  readonly recorded: number | null;
};

// The note on a flood's report, and on a quake's it is tied to and shook its place hard: watch the slopes there
// for three days. Null when it is none of these, or over, or for a flood where many are on record and no landslide.
export function slideNote(
  report: {
    readonly hazardType: string;
    readonly states: FieldStates;
    readonly sentMs: number;
    readonly districtCode: string;
  },
  tied: { readonly quake: Signal | null; readonly point: Point | null },
  nowMs: number,
): SlideNote | null {
  const recorded = RECORD[report.districtCode.slice(0, 5)] ?? null;
  const note = (kind: SlideNote["kind"], fromMs: number): SlideNote | null =>
    nowMs < fromMs + WATCH_MS ? { kind, untilMs: fromMs + WATCH_MS, recorded } : null;
  if (report.hazardType === "flood") {
    const span = toldSpan(report.states, report.sentMs);
    return span === null || recorded === 0 ? null : note("flood", span.toMs);
  }
  const { quake, point } = tied;
  return quake !== null && shookHard(quake, point) ? note("quake", quake.startsAtMs) : null;
}
