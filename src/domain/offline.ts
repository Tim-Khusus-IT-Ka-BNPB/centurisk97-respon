import { DAY_MS, HOUR_MS, MINUTE_MS } from "./time";

// A report kept on a phone with no signal (lapor-luring LR-09, Q3): the phone's clock is a note for
// the desk, never the time of the event or of the report. Sent more than 2 hours after it was saved,
// it no longer rings as a live emergency. Both times are the phone's own, so a clock that is off
// does not make a fresh report look late; a time ahead of the service's keeps the alarm on, and one over 14 days old
// is a fresh report only by a phone that says it was sent then too.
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
  // sleeps, so it tells only of a report whose saved time is no use.
  ageMs?: number,
  // Whether the phone knew, when it saved it, that its clock was behind.
  clockBehind = false,
): OfflineMark {
  if (clockBehind) {
    const waited = sameClock(savedMs ?? nowMs, sentByPhoneMs ?? nowMs, nowMs) ? savedMs : undefined;
    return { ...offlineMark(waited, sentByPhoneMs, nowMs, ageMs), savedAt: null };
  }
  if (!believable(savedMs, nowMs)) {
    if (ageMs !== undefined) return { savedAt: null, late: ageMs > LATE_MS };
    const at = savedMs ?? nowMs;
    return { savedAt: null, late: keptTooLong(at, nowMs) && Math.abs((sentByPhoneMs ?? nowMs) - at) > LATE_MS };
  }
  const late = believable(sentByPhoneMs, nowMs) && sentByPhoneMs - savedMs > LATE_MS;
  return { savedAt: savedMs, late };
}

// Photos kept with a report made with no signal (LR-06): from the camera, at most 3, judged against
// when the phone saved the report, with 2 minutes' leeway, as the camera's clock is the phone's too.
export const OFFLINE_PHOTOS = 3;
const PHOTO_LEEWAY_MS = 2 * MINUTE_MS;

// The time a kept photo is checked at: the phone's save time and its leeway, or now when it told none.
export const offlinePhotoClock = (savedAt: number | null, nowMs: number): number =>
  savedAt === null ? nowMs : savedAt + PHOTO_LEEWAY_MS;
