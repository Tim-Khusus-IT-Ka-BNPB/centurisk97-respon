import { describe, expect, test } from "vitest";
import {
  believable,
  keptTooLong,
  LATE_MS,
  OFFLINE_PHOTOS,
  offlineMark,
  offlinePhotoClock,
  runsBehind,
  sameClock,
} from "./offline";
import { DAY_MS, MINUTE_MS } from "./time";

const NOW = Date.UTC(2026, 10, 26, 3);

describe("a report kept on a phone with no signal", () => {
  test("a time not told is none to believe", () => {
    expect([believable(undefined, NOW), believable(NOW, NOW)]).toEqual([false, true]);
  });

  test("by a clock that is right, late once it waited more than 2 hours", () => {
    for (const sent of [NOW, NOW + 5 * MINUTE_MS, NOW - LATE_MS / 2]) {
      const saved = sent - LATE_MS;
      expect(offlineMark(saved, sent, NOW)).toEqual({ savedAt: saved, late: false });
      expect(offlineMark(saved - 1, sent, NOW)).toEqual({ savedAt: saved - 1, late: true });
      expect(offlineMark(sent + MINUTE_MS, sent, NOW + 6 * MINUTE_MS)).toEqual({
        savedAt: sent + MINUTE_MS,
        late: false,
      });
    }
    expect(LATE_MS).toBe(7_200_000);
  });

  test.each([6 * MINUTE_MS, DAY_MS, 90 * DAY_MS])("by a clock %d ms ahead all along, an old one is late", (aheadMs) => {
    const sent = NOW + aheadMs;
    for (const waited of [LATE_MS + 1 + (aheadMs <= DAY_MS ? aheadMs : 0), 13 * DAY_MS])
      expect(offlineMark(sent - waited, sent, NOW).late).toBe(true);
    expect(offlineMark(sent - LATE_MS, sent, NOW).late).toBe(false);
  });

  test("where the phone's two times and the service's tell different waits nobody knows: it rings, with no time saved", () => {
    const unknown = { savedAt: null, late: false };
    const saved = NOW - 3 * LATE_MS;
    // Behind now, and it waited 2 hours by its own clock, 6 by the service's.
    expect(offlineMark(saved, saved + LATE_MS, NOW)).toEqual(unknown);
    expect(offlineMark(saved, saved + LATE_MS + 1, NOW)).toEqual({ savedAt: saved, late: true });
    expect(offlineMark(saved, undefined, NOW)).toEqual(unknown);
    // Put a day ahead since, or ahead all along.
    expect(offlineMark(NOW - MINUTE_MS, NOW + DAY_MS, NOW)).toEqual(unknown);
    // The same clock, only just wrong: both tell a short wait, or a long one.
    const ahead = NOW + 5 * MINUTE_MS + 1;
    expect(offlineMark(NOW - MINUTE_MS, ahead, NOW)).toEqual({ savedAt: NOW - MINUTE_MS, late: false });
    expect(offlineMark(saved, ahead, NOW)).toEqual({ savedAt: saved, late: true });
    // Put back since: only the service's time still tells.
    expect(offlineMark(saved, saved - 1, NOW)).toEqual({ savedAt: saved, late: true });
    expect(offlineMark(NOW - LATE_MS, NOW - 2 * LATE_MS, NOW)).toEqual({ savedAt: NOW - LATE_MS, late: false });
    expect(offlineMark(undefined, NOW, NOW)).toEqual(unknown);
    expect(offlineMark(undefined, undefined, NOW)).toEqual(unknown);
  });

  test("a saved time up to 5 minutes ahead and 14 days old is believed, past either it is no note", () => {
    expect(offlineMark(NOW + 5 * MINUTE_MS, NOW, NOW).savedAt).toBe(NOW + 5 * MINUTE_MS);
    expect(offlineMark(NOW - 14 * DAY_MS, NOW, NOW).savedAt).toBe(NOW - 14 * DAY_MS);
    expect(offlineMark(NOW + 5 * MINUTE_MS + 1, NOW, NOW)).toEqual({ savedAt: null, late: false });
  });

  test("a saved time over 14 days old is late, unless the phone's clock says it was sent then too", () => {
    const old = NOW - 14 * DAY_MS - 1;
    expect(offlineMark(old, NOW, NOW)).toEqual({ savedAt: null, late: true });
    // A clock that runs weeks behind: only the gap between its two times counts, and none is told by one set back.
    expect(offlineMark(old, old + LATE_MS, NOW)).toEqual({ savedAt: null, late: false });
    expect(offlineMark(old, old + LATE_MS + 1, NOW)).toEqual({ savedAt: null, late: true });
    expect(offlineMark(old, old - LATE_MS - 1, NOW)).toEqual({ savedAt: null, late: false });
    expect([keptTooLong(old, NOW), keptTooLong(old + 1, NOW)]).toEqual([true, false]);
  });

  test("one saved by another clock than the right one of now is late by its page's own measure, where it has one", () => {
    const old = NOW - 14 * DAY_MS - 1;
    expect(offlineMark(old, NOW, NOW, LATE_MS)).toEqual({ savedAt: null, late: false });
    expect(offlineMark(old, NOW, NOW, LATE_MS + 1)).toEqual({ savedAt: null, late: true });
    expect(offlineMark(undefined, NOW, NOW, LATE_MS + 1)).toEqual({ savedAt: null, late: true });
  });

  test("its page's measure stands still while the phone sleeps: it is as old as that or older", () => {
    const saved = NOW - 5 * LATE_MS;
    expect(offlineMark(saved, NOW, NOW, 1000)).toEqual({ savedAt: saved, late: true });
    expect(offlineMark(NOW - MINUTE_MS, NOW, NOW, LATE_MS + 1)).toEqual({ savedAt: NOW - MINUTE_MS, late: true });
  });

  test("a page in view all along knows how old it is: a clock put right meanwhile makes none late, and tells no time saved", () => {
    const saved = NOW - 2 * LATE_MS;
    expect(offlineMark(saved, NOW, NOW, MINUTE_MS, false, true)).toEqual({ savedAt: null, late: false });
    expect(offlineMark(saved, NOW, NOW, 2 * LATE_MS, false, true)).toEqual({ savedAt: saved, late: true });
    expect(offlineMark(NOW - MINUTE_MS, NOW, NOW, MINUTE_MS, false, true)).toEqual({
      savedAt: NOW - MINUTE_MS,
      late: false,
    });
    expect(offlineMark(NOW - MINUTE_MS, NOW, NOW, LATE_MS + 1, false, true)).toEqual({ savedAt: null, late: true });
  });

  test("a phone's clock runs behind once it is over an hour before a time given earlier", () => {
    expect([runsBehind(NOW - LATE_MS / 2, NOW), runsBehind(NOW - LATE_MS / 2 - 1, NOW)]).toEqual([false, true]);
    expect(runsBehind(NOW + DAY_MS, NOW)).toBe(false);
  });

  test("a phone goes by the same wrong clock while that is behind, and not before the time it saved a report at", () => {
    const saved = NOW - 3 * DAY_MS;
    expect([sameClock(saved, saved, NOW), sameClock(saved, saved - 1, NOW)]).toEqual([true, false]);
    expect([sameClock(saved, NOW - LATE_MS / 2 - 1, NOW), sameClock(saved, NOW - LATE_MS / 2, NOW)]).toEqual([
      true,
      false,
    ]);
  });

  test.each([3, 30])("by a clock %d days behind all along it tells how long it waited, and no time saved", (days) => {
    const sent = NOW - days * DAY_MS;
    const mark = (saved: number, sentMs: number | undefined, ageMs?: number) =>
      offlineMark(saved, sentMs, NOW, ageMs, true);
    expect(mark(sent - LATE_MS, sent)).toEqual({ savedAt: null, late: false });
    expect(mark(sent - LATE_MS - 1, sent)).toEqual({ savedAt: null, late: true });
    // However little of it the page that made it was awake for.
    expect(mark(sent - LATE_MS - 1, sent, MINUTE_MS)).toEqual({ savedAt: null, late: true });
    // Put right since, or set back once more, its two times are of two clocks: it rings, unless its page measured hours.
    for (const other of [NOW, NOW + DAY_MS, sent - 2 * LATE_MS]) {
      expect(mark(sent, other)).toEqual({ savedAt: null, late: false });
      expect(mark(sent, other, LATE_MS + 1)).toEqual({ savedAt: null, late: true });
    }
    expect(offlineMark(undefined, sent, NOW, undefined, true)).toEqual({ savedAt: null, late: false });
  });

  test("its photos, at most 3, are checked at the phone's save time and 2 minutes, or now with none", () => {
    expect(OFFLINE_PHOTOS).toBe(3);
    expect(offlinePhotoClock(NOW - LATE_MS, NOW)).toBe(NOW - LATE_MS + 2 * MINUTE_MS);
    expect(offlinePhotoClock(null, NOW)).toBe(NOW);
  });
});
