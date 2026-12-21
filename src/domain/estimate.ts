import { OVER } from "./sameEvent";
import type { TicketStatus } from "./stages";
import { DAY_MS } from "./time";

// How likely the SI finds it that a report is real (decision 0025): an estimate for an officer to read, which moves
// no report and sets no level.

// It is asked again as data comes in for three days after the report was sent, unless an officer decided sooner.
export const RENEWED_FOR_MS = 3 * DAY_MS;

export const isRenewed = (status: TicketStatus, sentMs: number, nowMs: number): boolean =>
  nowMs - sentMs < RENEWED_FOR_MS && !OVER.includes(status);
