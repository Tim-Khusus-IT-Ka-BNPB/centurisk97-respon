import { DAY_MS, HOUR_MS, MINUTE_MS } from "./time";

// A report kept on a phone with no signal (lapor-luring LR-09, Q3): the phone's clock is a note for
// the desk, never the time of the event or of the report. One that waited more than 2 hours no longer rings as a live
// emergency. How long it waited is told by the phone's own two times, and by the service's time where the phone's
// clock was right when it saved it. Where the two do not agree nobody can tell: it rings, and has no time saved.
const KEPT_MS = 14 * DAY_MS;
const AHEAD_MS = 5 * MINUTE_MS;
export const LATE_MS = 2 * HOUR_MS;

// A report the phone saved over 14 days ago: it no longer sends that one by itself.
export const keptTooLong = (savedMs: number, nowMs: number): boolean => savedMs < nowMs - KEPT_MS;

// A phone's time the service can believe: no more than 5 minutes ahead, no more than 14 days old.
export function believable(ms: number | undefined, nowMs: number): ms is number {
  const at = ms ?? Number.NaN;
  return at <= nowMs + AHEAD_MS && !keptTooLong(at, nowMs);
}

// Whether a phone's clock is over an hour behind a time it was given before: it is wrong, and by how much nobody can
// say. One that is less behind makes no report of the last hour a late one, and still tells how long one waited.
export const runsBehind = (phoneMs: number, givenMs: number): boolean => phoneMs < givenMs - HOUR_MS;

// Whether a phone whose clock was behind when it saved a report still goes by that same clock: its two times then tell
// how long the report waited, though never when it was saved. Put right or set again since, they tell nothing.
export const sameClock = (savedMs: number, phoneMs: number, givenMs: number): boolean =>
  phoneMs >= savedMs && runsBehind(phoneMs, givenMs);

export type OfflineMark = {
  // When the phone saved it, or null when its clock could not be believed.
  readonly savedAt: number | null;
  readonly late: boolean;
};

export function offlineMark(
  savedMs: number | undefined,
  sentByPhoneMs: number | undefined,
  nowMs: number,
  // How long ago it was made, as the page it was made in measured it. That measure may stand still while the phone
  // sleeps: it is at least as old, and no more is told where a clock can tell.
  ageMs?: number,
  // Whether the phone knew, when it saved it, that its clock was behind.
  clockBehind = false,
  // Whether that page was in view all along: the phone never slept, and it is as old as measured, whatever a clock says.
  wasInView = false,
): OfflineMark {
  // One not told compares with nothing.
  const saved = savedMs ?? Number.NaN;
  const sent = sentByPhoneMs ?? saved;
  const isBelieved = !clockBehind && believable(saved, nowMs);
  const isRightNow = believable(sent, nowMs) && !runsBehind(sent, nowMs);
  // How long it waited, by each clock that may tell.
  const waits: number[] = [];
  if (isRightNow) {
    // By a clock that is right now, one saved over 14 days ago or ahead of now was saved by another.
    if (isBelieved || (!clockBehind && ageMs === undefined && keptTooLong(saved, nowMs))) waits.push(sent - saved);
  } else {
    if (clockBehind ? sameClock(saved, sent, nowMs) : sent >= saved) waits.push(sent - saved);
    if (isBelieved) waits.push(nowMs - saved);
  }
  const measured = Number(ageMs) > LATE_MS;
  const [told, ...others] = new Set(waits.map((ms) => ms > LATE_MS));
  const isTold = told !== undefined && others.length === 0 && (!wasInView || told === measured);
  return { savedAt: isBelieved && isTold ? saved : null, late: measured || (isTold && told) };
}

// Photos kept with a report made with no signal (LR-06): from the camera, at most 3, judged against
// when the phone saved the report, with 2 minutes' leeway, as the camera's clock is the phone's too.
export const OFFLINE_PHOTOS = 3;
const PHOTO_LEEWAY_MS = 2 * MINUTE_MS;

// The time a kept photo is checked at: the phone's save time and its leeway, or now when it told none.
export const offlinePhotoClock = (savedAt: number | null, nowMs: number): number =>
  savedAt === null ? nowMs : savedAt + PHOTO_LEEWAY_MS;
