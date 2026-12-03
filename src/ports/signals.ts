import type { Backing, HazardGroup } from "../domain/backing";
import type { ModelJudgement } from "../domain/triage";
import type { TriageInput } from "../domain/triageRequest";

// What data-processor is asked of a report: never a name, a number or a ticket.
export type ReportQuestion = {
  readonly hazard: string;
  readonly subtype: string;
  readonly district: string;
  readonly point: { readonly lat: number; readonly lon: number } | null;
  // From when to when it says it happened; null when that is over 30 days ago.
  readonly told: { readonly from: string; readonly to: string } | null;
  readonly sent: string;
  // What respon adds up itself (ownScore), or what it came to with the AI before.
  readonly base: number;
  // What its AI may read; null asks for the data alone.
  readonly words: TriageInput | null;
};

// How real it says the report is.
export type ReportAnswer = {
  readonly rules: number;
  readonly group: HazardGroup;
  readonly backing: Backing;
  // Null when its AI was not asked or did not answer.
  readonly judgement: ModelJudgement | null;
  readonly model: string | null;
  // The base with the AI's points, and the score with the data's too.
  readonly base: number;
  readonly score: number;
};

// What data-processor says, as respon copies it.
export type FeedSignal = {
  readonly seq: number;
  readonly source: string;
  readonly key: string;
  // A kind respon does not know yet is kept too, so the line goes on past it.
  readonly kind: string;
  readonly startsAt: string;
  readonly endsAt: string | null;
  readonly lat: number | null;
  readonly lon: number | null;
  readonly areas: readonly string[];
  readonly value: Readonly<Record<string, string | number | null>>;
  readonly version: number;
};

export type FeedSource = {
  readonly name: string;
  readonly credit: string;
  // How old its newest reading may be before it counts as stopped.
  readonly maxAgeMinutes: number;
  readonly asOf: string | null;
  readonly okSince: string | null;
};

export type SignalFeed = {
  readonly sources: readonly FeedSource[];
  readonly signals: readonly FeedSignal[];
  // There are more after these.
  readonly more: boolean;
  // The last place in its line now.
  readonly last: number;
};

export type SignalPort = {
  // What is new or changed after a place in its line, not over before `since`; null when it does not answer.
  after(seq: number, since: Date): Promise<SignalFeed | null>;
  // How real a report is; null when it does not answer.
  check(question: ReportQuestion): Promise<ReportAnswer | null>;
};
