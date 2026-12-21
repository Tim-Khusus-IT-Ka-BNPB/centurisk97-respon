import type { Answer, EstimateAnswer, EstimateQuestion, Feed, Question } from "@centurisk97/platform/report-check";

// What data-processor is asked of a report (never a name, a number or a ticket), how real it says the report
// is, how likely the SI finds it, and what it says of outside data. All are the report-check format's (the platform
// package), which data-processor goes by too, so neither side can change them alone.
export type { EstimateAnswer, EstimateQuestion };
export type ReportQuestion = Question;
export type ReportAnswer = Answer;
export type SignalFeed = Feed;
export type FeedSignal = Feed["signals"][number];
export type FeedSource = Feed["sources"][number];

export type SignalPort = {
  // What is new or changed after a place in its line, not over before `since`; null when it does not answer.
  after(seq: number, since: Date): Promise<SignalFeed | null>;
  // How real a report is; null when it does not answer.
  check(question: ReportQuestion): Promise<ReportAnswer | null>;
  // How likely the SI finds it that a report is real; null when data-processor does not answer.
  estimate(question: EstimateQuestion): Promise<EstimateAnswer | null>;
};
