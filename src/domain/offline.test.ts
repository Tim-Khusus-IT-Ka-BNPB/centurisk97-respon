import { describe, expect, test } from "vitest";
import { keptTooLong, LATE_MS, OFFLINE_PHOTOS, offlineMark, offlinePhotoClock, runsBehind, sameClock } from "./offline";
import { DAY_MS, MINUTE_MS } from "./time";

const NOW = Date.UTC(2026, 10, 26, 3);

describe("a report kept on a phone with no signal", () => {
  test("late only when the phone's own two times are more than 2 hours apart", () => {
    const saved = NOW - 3 * LATE_MS;
    expect(offlineMark(saved, saved + LATE_MS, NOW)).toEqual({ savedAt: saved, late: false });
    expect(offlineMark(saved, saved + LATE_MS + 1, NOW)).toEqual({ savedAt: saved, late: true });
    // With no send time, or one that cannot be believed, the alarm stays on.
    expect(offlineMark(saved, undefined, NOW)).toEqual({ savedAt: saved, late: false });
    expect(offlineMark(saved, NOW + 5 * MINUTE_MS + 1, NOW)).toEqual({ savedAt: saved, late: false });
  });

  test("a saved time up to 5 minutes ahead and 14 days old is believed, past either it is no note", () => {
    expect(offlineMark(NOW + 5 * MINUTE_MS, undefined, NOW).savedAt).toBe(NOW + 5 * MINUTE_MS);
    expect(offlineMark(NOW - 14 * DAY_MS, undefined, NOW).savedAt).toBe(NOW - 14 * DAY_MS);
    expect(offlineMark(NOW + 5 * MINUTE_MS + 1, NOW, NOW)).toEqual({ savedAt: null, late: false });
    expect(offlineMark(undefined, NOW, NOW)).toEqual({ savedAt: null, late: false });
    expect(LATE_MS).toBe(7_200_000);
  });

  test("a saved time over 14 days old is late, unless the phone's clock says it was sent then too", () => {
    const old = NOW - 14 * DAY_MS - 1;
    expect(offlineMark(old, NOW, NOW)).toEqual({ savedAt: null, late: true });
    expect(offlineMark(old, undefined, NOW)).toEqual({ savedAt: null, late: true });
    // A clock that runs weeks behind: only the gap between its two times counts.
    expect(offlineMark(old, old + LATE_MS, NOW)).toEqual({ savedAt: null, late: false });
    expect(offlineMark(old, old + LATE_MS + 1, NOW)).toEqual({ savedAt: null, late: true });
    expect(offlineMark(old, old - LATE_MS - 1, NOW)).toEqual({ savedAt: null, late: true });
    // One ahead of the service is not old, however long after it was sent.
    const ahead = NOW + DAY_MS;
    expect(offlineMark(ahead, ahead + DAY_MS, NOW)).toEqual({ savedAt: null, late: false });
    expect([keptTooLong(old, NOW), keptTooLong(old + 1, NOW)]).toEqual([true, false]);
  });

  test("one whose saved time cannot be believed is late by its page's own measure, where it has one", () => {
    const old = NOW - 14 * DAY_MS - 1;
    expect(offlineMark(old, NOW, NOW, LATE_MS)).toEqual({ savedAt: null, late: false });
    expect(offlineMark(old, old, NOW, LATE_MS + 1)).toEqual({ savedAt: null, late: true });
    expect(offlineMark(undefined, NOW, NOW, LATE_MS + 1)).toEqual({ savedAt: null, late: true });
  });

  test("where the phone's two times are believed they decide, as its page's measure stands still while it sleeps", () => {
    const saved = NOW - 5 * LATE_MS;
    expect(offlineMark(saved, NOW, NOW, 1000)).toEqual({ savedAt: saved, late: true });
    expect(offlineMark(NOW - LATE_MS, NOW, NOW, LATE_MS + 1)).toEqual({ savedAt: NOW - LATE_MS, late: false });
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
    // Put right since, or set back once more, its two times are of two clocks: it rings, unless its page measured hours.
    for (const other of [NOW, undefined, sent - 2 * LATE_MS]) {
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
