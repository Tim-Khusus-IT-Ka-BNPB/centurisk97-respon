import type {
  Answer,
  BackingState,
  DoubtGround,
  JunkKind,
  ReadingCorrection,
} from "@centurisk97/platform/report-check";
import { neverDoubted } from "./doubt";

// What a reading can name and quote, as the report-check format lists it.
export { DOUBT_GROUNDS, JUNK_KINDS, QUOTED, READING_CORRECTIONS } from "@centurisk97/platform/report-check";

import type { FieldStates } from "./fieldState";
import type { TriageReason } from "./triage";

// How far a report is confirmed, by rule and named for its evidence (decision 0021). The AI reads only what the
// sender wrote and names what it can quote; what makes a report confirmed comes from outside its sender. Urgency
// is no part of it: a life at risk is its own mark, and only keeps a report out of Sampah here.

// One reading of the written words, as data-processor's AI gave it: the report-check format's.
export type Reading = NonNullable<Answer["reading"]>;

export const LEVELS = ["terkonfirmasi", "belumTerkonfirmasi", "diragukan", "sampah"] as const;
export type Level = (typeof LEVELS)[number];

// What the AI's answers come to. A doubting answer is asked for twice. "waiting": the first doubts and the second
// has not come. "split": one doubts and the other does not, a close call for a person. "none": no answer that can
// be used yet. "unwritten": the sender typed nothing, only tapped, so there is nothing to read. None of these weighs
// for or against a report.
export type Settled = {
  readonly reading: Reading["reading"] | "waiting" | "split" | "none" | "unwritten";
  readonly junk: readonly JunkKind[];
  readonly grounds: readonly DoubtGround[];
  readonly addressesReader: boolean;
  readonly corrections: readonly ReadingCorrection[];
  // Both answers doubt it, each for its own reason: both reasons are shown.
  readonly unlike: boolean;
};

const NOTHING = { junk: [], grounds: [], addressesReader: false, corrections: [], unlike: false } as const;

// The readings that doubt a report: one of them alone is asked for once more.
export const DOUBTING: readonly Reading["reading"][] = ["notAReport", "groundForDoubt"];
const doubts = (one: Reading): boolean => DOUBTING.includes(one.reading);

const both = <T>(a: readonly T[], b: readonly T[]): T[] => a.filter((one) => b.includes(one));
const either = <T>(a: readonly T[], b: readonly T[]): T[] => [...new Set([...a, ...b])];
const kinds = (one: Reading): JunkKind[] => (one.junk === null ? [] : [one.junk]);

// Sampah needs both answers to say "not a report". A ground counts when both name it. When both doubt but each
// for its own reason, the report is doubted with both reasons, and is never set aside.
export function settle(first: Reading | null, second: Reading | null, wrote = true): Settled {
  if (first === null) return { reading: wrote ? "none" : "unwritten", ...NOTHING };
  if (!doubts(first)) return { reading: first.reading, ...NOTHING, corrections: first.corrections };
  if (second === null) return { reading: "waiting", ...NOTHING };
  const corrections = both(first.corrections, second.corrections);
  if (!doubts(second)) return { reading: "split", ...NOTHING, corrections };
  if (first.reading === "notAReport" && second.reading === "notAReport")
    return { reading: "notAReport", ...NOTHING, junk: either(kinds(first), kinds(second)), corrections };
  const grounds = both(first.grounds, second.grounds);
  const addressesReader = first.addressesReader && second.addressesReader;
  if (first.reading === second.reading && (grounds.length > 0 || addressesReader))
    return { reading: "groundForDoubt", ...NOTHING, grounds, addressesReader, corrections };
  return {
    reading: "groundForDoubt",
    junk: either(kinds(first), kinds(second)),
    grounds: either(first.grounds, second.grounds),
    addressesReader: first.addressesReader || second.addressesReader,
    corrections,
    unlike: true,
  };
}

// What the desk is told of the AI's answers: what they named, as the level goes by it, and the sender's own words
// quoted for each thing named, each quote once. Null when no answer could be used.
export type Said = Omit<Settled, "reading"> & { readonly quotes: Reading["quotes"] };

export function saidOf(first: Reading | null, second: Reading | null): Said | null {
  if (first === null) return null;
  const { reading: _, ...named } = settle(first, second);
  const about = new Set<string>([...named.grounds, ...named.corrections]);
  if (named.junk.length > 0) about.add("junk");
  if (named.addressesReader) about.add("addressesReader");
  const answers = second === null ? [first] : [first, second];
  const quotes = answers
    .flatMap((one) => one.quotes)
    .filter((one) => about.has(one.about))
    .filter((one, at, all) => all.findIndex((same) => same.about === one.about && same.text === one.text) === at);
  return { ...named, quotes };
}

// What is known of a report beside its words.
export type Evidence = {
  readonly settled: Settled;
  // Told, heard by the AI, or victims told: it never goes to Sampah.
  readonly lifeAtRisk: boolean;
  // Other senders, by device or account, of the same hazard in the same district within a day.
  readonly otherPhones: number;
  // A photo taken at the place and near the time.
  readonly freshPhoto: boolean;
  // What outside data says; null before it was asked.
  readonly data: BackingState | null;
  readonly place: "gps" | "searched" | "doubted";
  readonly history: "handled" | "none" | "invalid";
  // The device or account had a message refused as misuse this week.
  readonly struck: boolean;
};

// A new answer takes the first place that is empty; one that cannot be used takes none.
export const withReading = (
  [first, second]: readonly [Reading | null, Reading | null],
  fresh: Reading | null | undefined,
): readonly [Reading | null, Reading | null] => {
  if (fresh == null) return [first, second];
  return first === null ? [fresh, null] : [first, second ?? fresh];
};

// How a report's place is known, and what its sender's earlier reports came to.
export const senderOf = (reasons: readonly TriageReason[]): Pick<Evidence, "place" | "history"> => ({
  place: reasons.includes("doubted") ? "doubted" : reasons.includes("gps") ? "gps" : "searched",
  history: reasons.includes("invalidBefore") ? "invalid" : reasons.includes("handledBefore") ? "handled" : "none",
});

// The evidence, from what the triage kept of a report and what stands behind it now.
export const evidenceOf = (
  reasons: readonly TriageReason[],
  states: FieldStates,
  settled: Settled,
  behind: Pick<Evidence, "otherPhones" | "freshPhoto" | "data">,
): Evidence => ({
  settled,
  lifeAtRisk: neverDoubted(states, reasons),
  ...behind,
  ...senderOf(reasons),
  struck: reasons.includes("struck"),
});

// Another phone costs one person little to add, so one alone confirms nothing: it takes two.
const PHONES_CONFIRM = 2;

// Something from outside the sender's words agrees with the report: enough to keep it out of Sampah.
export const backed = ({ otherPhones, freshPhoto, data }: Evidence): boolean =>
  otherPhones > 0 || freshPhoto || data === "data";

// Something the sender could not easily produce alone agrees with the report.
const confirmed = (evidence: Evidence): boolean =>
  backed({ ...evidence, otherPhones: evidence.otherPhones >= PHONES_CONFIRM ? evidence.otherPhones : 0 });

// A reason that is about the sender and not the content: confirmation from outside outweighs it.
const senderDoubted = ({ place, history, struck }: Evidence): boolean =>
  place === "doubted" || history === "invalid" || struck;

function levelOf(evidence: Evidence): Level {
  const { reading } = evidence.settled;
  if (reading === "notAReport" && !backed(evidence) && !evidence.lifeAtRisk) return "sampah";
  if (reading === "notAReport" || reading === "groundForDoubt") return "diragukan";
  if (confirmed(evidence)) return "terkonfirmasi";
  return senderDoubted(evidence) ? "diragukan" : "belumTerkonfirmasi";
}

// What a level rests on, in three lists: what supports the report, what speaks against it, and what is not
// there yet. A missing photo is never a mark against.
export const SUPPORTS = ["otherPhones", "freshPhoto", "dataSeen", "dataDanger", "gps", "handledBefore"] as const;
export const AGAINST = ["notAReport", "groundForDoubt", "placeDoubted", "invalidBefore", "struck"] as const;
export const MISSING = [
  "noReading",
  "noWords",
  "waiting",
  "split",
  "cannotJudge",
  "noOtherPhones",
  "noFreshPhoto",
  "noData",
] as const;
export type Reasons = {
  readonly supports: readonly (typeof SUPPORTS)[number][];
  readonly against: readonly (typeof AGAINST)[number][];
  readonly missing: readonly (typeof MISSING)[number][];
};

const NO_READING: Readonly<Partial<Record<Settled["reading"], (typeof MISSING)[number]>>> = {
  none: "noReading",
  unwritten: "noWords",
  waiting: "waiting",
  split: "split",
  cannotJudge: "cannotJudge",
};

function reasonsOf(evidence: Evidence): Reasons {
  const { settled, otherPhones, freshPhoto, data, place, history, struck } = evidence;
  const when = <T>(yes: boolean, one: T): T[] => (yes ? [one] : []);
  const unread = NO_READING[settled.reading];
  return {
    supports: [
      ...when(otherPhones >= PHONES_CONFIRM, "otherPhones" as const),
      ...when(freshPhoto, "freshPhoto" as const),
      ...when(data === "data", "dataSeen" as const),
      ...when(data === "danger", "dataDanger" as const),
      ...when(place === "gps", "gps" as const),
      ...when(history === "handled", "handledBefore" as const),
    ],
    against: [
      ...when(settled.reading === "notAReport", "notAReport" as const),
      ...when(settled.reading === "groundForDoubt", "groundForDoubt" as const),
      ...when(place === "doubted", "placeDoubted" as const),
      ...when(history === "invalid", "invalidBefore" as const),
      ...when(struck, "struck" as const),
    ],
    missing: [
      ...(unread === undefined ? [] : [unread]),
      ...when(otherPhones < PHONES_CONFIRM, "noOtherPhones" as const),
      ...when(!freshPhoto, "noFreshPhoto" as const),
      ...when(data !== "data" && data !== "danger", "noData" as const),
    ],
  };
}

// A number from 2 to 98 that orders reports inside a level and can later be checked against what reports
// turned out to be. It starts from 80 real reports in 100 and multiplies the odds once for each kind of evidence.
// Only the reading's weights are measured (the 200 test reports, 6 December 2026); the others are the old points
// read on a scale where ten points double the odds. It is kept, not shown.
const START_ODDS = 4;
const READING_ODDS: Readonly<Partial<Record<Settled["reading"], number>>> = {
  noGroundForDoubt: 3,
  groundForDoubt: 1 / 10,
  notAReport: 1 / 10,
};
const DATA_ODDS: Readonly<Partial<Record<BackingState, number>>> = { data: 3, danger: 1.4 };
const PLACE_ODDS = { gps: 1.4, searched: 1, doubted: 1 / 4 } as const;
const HISTORY_ODDS = { handled: 2, none: 1, invalid: 1 / 6 } as const;
const PHONES_ODDS = [1, 2, 4] as const;

function orderOf(evidence: Evidence): number {
  const { settled, otherPhones, freshPhoto, data, place, history, struck } = evidence;
  const odds =
    START_ODDS *
    (READING_ODDS[settled.reading] ?? 1) *
    (PHONES_ODDS[Math.min(otherPhones, 2)] as number) *
    (freshPhoto ? 3 : 1) *
    ((data && DATA_ODDS[data]) ?? 1) *
    PLACE_ODDS[place] *
    HISTORY_ODDS[history] *
    (struck ? 1 / 8 : 1);
  return Math.max(2, Math.min(98, Math.round((100 * odds) / (1 + odds))));
}

export type Leveled = { readonly level: Level; readonly reasons: Reasons; readonly order: number };

export const leveled = (evidence: Evidence): Leveled => ({
  level: levelOf(evidence),
  reasons: reasonsOf(evidence),
  order: orderOf(evidence),
});
