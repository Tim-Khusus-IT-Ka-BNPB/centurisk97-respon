import { describe, expect, test } from "vitest";
import {
  checkEventTime,
  eventInstantMs,
  localClock,
  localDate,
  namesATime,
  nearestHour,
  parseEventTimeText,
  provinceZone,
  tellsOfMonths,
  zoneOffsetMs,
} from "./eventTime";

// 14.30 WIB on 19 November 2026.
const now = Date.UTC(2026, 10, 19, 7, 30);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

describe("zone of a province", () => {
  test("WITA and WIT provinces, WIB otherwise and before a place", () => {
    for (const code of ["51", "52", "53", "63", "64", "65", "71", "72", "73", "74", "75", "76"]) {
      expect(provinceZone(code)).toBe("WITA");
    }
    for (const code of ["81", "82", "91", "92", "93", "94", "95", "96"]) expect(provinceZone(code)).toBe("WIT");
    expect(provinceZone("31")).toBe("WIB");
    expect(provinceZone(null)).toBe("WIB");
  });

  test("offsets and local dates", () => {
    expect([zoneOffsetMs("WIB"), zoneOffsetMs("WITA"), zoneOffsetMs("WIT")]).toEqual(
      [7, 8, 9].map((h) => h * 3_600_000),
    );
    const lateEvening = Date.UTC(2026, 10, 19, 15, 30);
    expect(localDate(lateEvening, "WIB")).toBe("2026-11-19");
    expect(localDate(lateEvening, "WIT")).toBe("2026-11-20");
    expect(localClock(Date.parse("2026-11-19T17:05:00.000Z"), "WIB")).toBe("00:05");
    expect(localClock(Date.parse("2026-11-19T17:05:00.000Z"), "WIT")).toBe("02:05");
  });
});

describe("event time from the time card", () => {
  const at = (ms: number, zone: "WIB" | "WIT" = "WIB") => {
    const local = new Date(ms + zoneOffsetMs(zone)).toISOString();
    return { kind: "dateTime", localDate: local.slice(0, 10), localTime: local.slice(11, 16), zone } as const;
  };

  test("exactly 10 minutes ahead and exactly 30 days back pass", () => {
    expect(checkEventTime(at(now + 10 * MINUTE), now)).toBeNull();
    expect(checkEventTime(at(now - 30 * DAY), now)).toBeNull();
  });

  test("11 minutes ahead and 30 days and 1 minute back are refused", () => {
    expect(checkEventTime(at(now + 11 * MINUTE), now)).toBe("inFuture");
    expect(checkEventTime(at(now - 30 * DAY - MINUTE), now)).toBe("tooOld");
  });

  test("the hour is read in the zone of the place", () => {
    const elevenAhead = { kind: "dateTime", localDate: "2026-11-19", localTime: "16:41", zone: "WIT" } as const;
    expect(checkEventTime(elevenAhead, now)).toBe("inFuture");
    expect(checkEventTime({ ...elevenAhead, localTime: "16:40" }, now)).toBeNull();
    expect(checkEventTime(at(now, "WIT"), now)).toBeNull();
  });

  test("a date with no hour passes from today back to the date 30 days ago", () => {
    expect(checkEventTime({ kind: "dateOnly", localDate: "2026-11-19", zone: "WIB" }, now)).toBeNull();
    expect(checkEventTime({ kind: "dateOnly", localDate: "2026-10-20", zone: "WIB" }, now)).toBeNull();
    expect(checkEventTime({ kind: "dateOnly", localDate: "2026-11-20", zone: "WIB" }, now)).toBe("inFuture");
    expect(checkEventTime({ kind: "dateOnly", localDate: "2026-10-19", zone: "WIB" }, now)).toBe("tooOld");
  });

  test("tomorrow is allowed once 10 minutes before local midnight", () => {
    const nearMidnight = Date.UTC(2026, 10, 19, 16, 50);
    expect(checkEventTime({ kind: "dateOnly", localDate: "2026-11-20", zone: "WIB" }, nearMidnight)).toBeNull();
    expect(checkEventTime({ kind: "dateOnly", localDate: "2026-11-20", zone: "WIB" }, nearMidnight - MINUTE)).toBe(
      "inFuture",
    );
  });

  test("older than 30 days is a choice of its own", () => {
    expect(checkEventTime({ kind: "olderThan30Days" }, now)).toBeNull();
  });

  test("impossible dates and hours are refused", () => {
    for (const localDate of ["2026-02-30", "2026-13-01", "2026-11-1", "19-11-2026", "2026-11-00"]) {
      expect(checkEventTime({ kind: "dateOnly", localDate, zone: "WIB" }, now)).toBe("dateFormat");
    }
    for (const localDate of ["0050-01-01", "abc", "2026-11-19x", "x2026-11-19"]) {
      expect(checkEventTime({ kind: "dateOnly", localDate, zone: "WIB" }, now)).toBe("dateFormat");
    }
    expect(checkEventTime({ kind: "dateOnly", localDate: "2025-12-31", zone: "WIB" }, now)).toBe("tooOld");
    for (const localTime of ["24:00", "10:60", "9:00", "1000", "x10:00", "10:00x"]) {
      expect(checkEventTime({ kind: "dateTime", localDate: "2026-11-19", localTime, zone: "WIB" }, now)).toBe(
        "hourFormat",
      );
    }
    expect(checkEventTime({ kind: "dateTime", localDate: "2026-11-19", localTime: "23:59", zone: "WIB" }, now)).toBe(
      "inFuture",
    );
    expect(
      checkEventTime({ kind: "dateTime", localDate: "2026-11-19", localTime: "00:00", zone: "WIB" }, now),
    ).toBeNull();
  });
});

describe("the instant of an event time", () => {
  test("a date with its hour is an instant in its zone; a date alone or an old event is none", () => {
    expect(eventInstantMs({ kind: "dateTime", localDate: "2026-11-25", localTime: "10:30", zone: "WITA" })).toBe(
      Date.UTC(2026, 10, 25, 2, 30),
    );
    expect(eventInstantMs({ kind: "dateOnly", localDate: "2026-11-25", zone: "WIB" })).toBeNull();
    expect(eventInstantMs({ kind: "olderThan30Days" })).toBeNull();
  });
});

describe("event time from typed words", () => {
  const value = (text: string, zone: "WIB" | "WITA" = "WIB", at = now) => parseEventTimeText(text, at, zone);

  test("ported vectors", () => {
    expect(value("tadi malam jam 21.00")).toEqual({
      value: { kind: "dateTime", localDate: "2026-11-18", localTime: "21:00", zone: "WIB" },
    });
    expect(value("19 November 2026 jam 9 pagi")).toEqual({
      value: { kind: "dateTime", localDate: "2026-11-19", localTime: "09:00", zone: "WIB" },
    });
    expect(value("hari ini jam 22.00")).toEqual({ error: "inFuture" });
    expect(value("19/11/2026 10.15", "WITA")).toEqual({
      value: { kind: "dateTime", localDate: "2026-11-19", localTime: "10:15", zone: "WITA" },
    });
  });

  test("a date with no hour is kept as a date only, never guessed", () => {
    expect(value("hari ini")).toEqual({ value: { kind: "dateOnly", localDate: "2026-11-19", zone: "WIB" } });
  });

  test("an hour with no date asks for the date", () => {
    expect(value("jam 3 sore")).toEqual({ error: "dateRequired" });
    expect(value("")).toEqual({ error: "dateRequired" });
  });

  test("relative days", () => {
    const date = (text: string, at = now) => {
      const parsed = value(text, "WIB", at);
      return "value" in parsed && parsed.value.kind !== "olderThan30Days" ? parsed.value.localDate : parsed;
    };
    expect(date("kemarin")).toBe("2026-11-18");
    expect(date("kemarin lusa")).toBe("2026-11-17");
    expect(date("semalam")).toBe("2026-11-18");
    expect(date("tadi malam", Date.UTC(2026, 10, 19, 11, 0))).toBe("2026-11-19");
    expect(date("tadi malam", Date.UTC(2026, 10, 19, 10, 59))).toBe("2026-11-18");
    for (const word of ["tadi", "barusan", "sekarang", "baru saja"]) expect(date(word)).toBe("2026-11-19");
    for (const word of ["pagi ini", "siang ini", "sore ini", "sejak subuh", "sejak pagi air naik", "sejak siang"])
      expect(date(word)).toBe("2026-11-19");
  });

  test("texting short forms of the day words are read", () => {
    expect(value("td pagi jam 7an")).toEqual({
      value: { kind: "dateTime", localDate: "2026-11-19", localTime: "07:00", zone: "WIB" },
    });
    expect(value("tdi siang")).toEqual({ value: { kind: "dateOnly", localDate: "2026-11-19", zone: "WIB" } });
    for (const word of [
      ...["kmrn sore", "kmren", "kmarin malam", "kemaren", "kemren", "kmrin", "kemrn", "smlm", "semlm", "smalam"],
      ...["smalem", "semalem", "tdi mlm", "td mlam", "tadi malem"],
    ])
      expect(value(word), word).toEqual({ value: { kind: "dateOnly", localDate: "2026-11-18", zone: "WIB" } });
    for (const night of ["td mlm jam 11", "tadi jm 11 mlm", "tdi jam 11mlm"])
      expect(value(night), night).toEqual({
        value: { kind: "dateTime", localDate: "2026-11-18", localTime: "23:00", zone: "WIB" },
      });
    expect(value("tadi jam 2 dinihari")).toEqual({
      value: { kind: "dateTime", localDate: "2026-11-19", localTime: "02:00", zone: "WIB" },
    });
    // Only the whole short word: "tdk" and "atd" are not "tadi".
    expect(value("tdk tahu")).toEqual({ error: "dateRequired" });
    expect(namesATime("td pagi")).toBe(true);
  });

  test("the night told with its hour is the last such hour up to now", () => {
    const at = (text: string, hour: number, minute = 0) => {
      const parsed = value(text, "WIB", Date.UTC(2026, 10, 19, hour - 7, minute));
      return "value" in parsed && parsed.value.kind === "dateTime"
        ? `${parsed.value.localDate} ${parsed.value.localTime}`
        : parsed;
    };
    expect(at("tadi malam jam 2", 8)).toBe("2026-11-19 02:00");
    expect(at("semalam jam 1", 8)).toBe("2026-11-19 01:00");
    expect(at("kemarin malam jam 2", 8)).toBe("2026-11-19 02:00");
    expect(at("tadi malam jam 22.00", 8)).toBe("2026-11-18 22:00");
    expect(at("tadi malam jam 10", 8)).toBe("2026-11-18 22:00");
    expect(at("jam 12 malam tadi", 8)).toBe("2026-11-19 00:00");
    expect(at("tadi malam jam 12 malam", 8)).toBe("2026-11-19 00:00");
    expect(at("tadi malam jam 2", 23)).toBe("2026-11-19 02:00");
    expect(at("tadi malam jam 22", 20)).toBe("2026-11-18 22:00");
    expect(at("tadi malam jam 22", 23)).toBe("2026-11-19 22:00");
    // Up to ten minutes ahead it is still now, past that the night before.
    expect(at("tadi malam jam 2", 1, 50)).toBe("2026-11-19 02:00");
    expect(at("tadi malam jam 2", 1, 49)).toBe("2026-11-18 02:00");
    expect(at("tadi malam jam 2.30", 2, 20)).toBe("2026-11-19 02:30");
    expect(at("tadi malam jam 2.30", 2, 19)).toBe("2026-11-18 02:30");
  });

  test("the first hour told stands beside another of the same part of the day", () => {
    const evening = Date.UTC(2026, 10, 19, 12);
    expect(value("tadi jam 3 sore hujan, jam 5 sore banjir", "WIB", evening)).toMatchObject({
      value: { localDate: "2026-11-19", localTime: "15:00" },
    });
    // Past midnight the afternoon told is of the day before, whatever follows it.
    const pastMidnight = Date.UTC(2026, 10, 18, 17, 20);
    expect(value("hujan sore tadi, malamnya banjir", "WIB", pastMidnight)).toMatchObject({
      value: { kind: "dateOnly", localDate: "2026-11-18" },
    });
  });

  test("a bare hour said today is the last such hour up to now", () => {
    const at = (text: string, hour: number, minute = 0) => {
      const parsed = value(text, "WIB", Date.UTC(2026, 10, 19, hour - 7, minute));
      return "value" in parsed && parsed.value.kind === "dateTime" ? parsed.value.localTime : parsed;
    };
    expect(at("sekitar jam 3 tadi", 15, 43)).toBe("15:00");
    expect(at("tadi jam 4", 15, 43)).toBe("04:00");
    expect(at("tadi jam 3.30", 15, 43)).toBe("15:30");
    expect(at("tadi jam 3", 9)).toBe("03:00");
    expect(at("tadi jam 1", 13, 30)).toBe("13:00");
    expect(at("tadi jam 11", 23, 30)).toBe("23:00");
    expect(at("tadi jam 0", 15, 43)).toBe("00:00");
    // The minutes count toward "not ahead": 15.30 is eleven minutes ahead of 15.19.
    expect(at("tadi jam 3.30", 15, 19)).toBe("03:30");
    expect(at("tadi jam 3.30", 15, 20)).toBe("15:30");
    // Up to ten minutes ahead is still now.
    expect(at("tadi jam 4", 15, 50)).toBe("16:00");
    expect(at("tadi jam 4", 15, 49)).toBe("04:00");
    // Written with a zero and its minutes it is of a 24-hour clock.
    expect(at("hari ini pukul 04.12", 18, 30)).toBe("04:12");
    expect(at("tadi jam 06:20", 18, 30)).toBe("06:20");
    expect(at("tadi jam 6.20", 18, 30)).toBe("18:20");
    expect(at("tadi jam 06", 18, 30)).toBe("18:00");
    expect(at("tadi sore jam 04.12", 18, 30)).toBe("16:12");
    // A part of the day, noon, a 24-hour clock or another day keeps the hour as said.
    expect(at("tadi pagi jam 3", 15, 43)).toBe("03:00");
    expect(at("tadi jam 12", 15, 43)).toBe("12:00");
    expect(at("tadi jam 14", 15, 43)).toBe("14:00");
    expect(at("kemarin jam 3", 15, 43)).toBe("03:00");
  });

  // The day and hour read from words typed on 19 November 2026 at the local clock of a zone.
  const typedAt = (clock: string, zone: "WIB" | "WITA" | "WIT" = "WIB") => {
    const at = Date.parse(`2026-11-19T${clock}:00Z`) - zoneOffsetMs(zone);
    return (text: string) => {
      const parsed = parseEventTimeText(text, at, zone);
      if ("error" in parsed) return parsed.error;
      if (parsed.value.kind === "olderThan30Days" || parsed.value.zone !== zone) return parsed;
      return `${parsed.value.localDate} ${parsed.value.kind === "dateTime" ? parsed.value.localTime : "-"}`;
    };
  };

  test.each(["WIB", "WITA", "WIT"] as const)("just after midnight in %s, tadi is of the day before", (zone) => {
    const read = typedAt("00:20", zone);
    for (const [text, time] of [
      ["tadi jam 11 malam", "2026-11-18 23:00"],
      ["jam 11 malam tadi", "2026-11-18 23:00"],
      ["tadi jam 23.50", "2026-11-18 23:50"],
      ["barusan jam 11.30 malam", "2026-11-18 23:30"],
      ["baru saja, pukul 23.55", "2026-11-18 23:55"],
      ["tadi sore jam 5", "2026-11-18 17:00"],
      ["sejak sore jam 5 air naik", "2026-11-18 17:00"],
      ["tadi pagi jam 6", "2026-11-18 06:00"],
      ["tadi dini hari jam 3", "2026-11-18 03:00"],
      ["tadi siang", "2026-11-18 -"],
      ["tadi sore", "2026-11-18 -"],
      ["sore tadi", "2026-11-18 -"],
      ["sejak pagi", "2026-11-18 -"],
      ["sejak subuh", "2026-11-18 -"],
      ["malam tadi", "2026-11-18 -"],
      ["tadi sore, sekarang air surut", "2026-11-18 -"],
      // A bare hour is either of the clock's two: the last one up to now.
      ["tadi jam 9", "2026-11-18 21:00"],
      ["tadi jam 11.45", "2026-11-18 23:45"],
      ["tadi jam 1", "2026-11-18 13:00"],
      ["tadi jam 12", "2026-11-19 00:00"],
      ["tadi jam 12.15", "2026-11-19 00:15"],
      // Said for just now or past midnight, it is of the new day.
      ["tadi jam 12 malam", "2026-11-19 00:00"],
      ["tadi jam 00.10", "2026-11-19 00:10"],
      ["tadi", "2026-11-19 -"],
      ["barusan", "2026-11-19 -"],
      // A time said for today or later is taken at its word.
      ["hari ini jam 11 malam", "inFuture"],
      ["tadi hujan, nanti jam 11 malam banjir", "inFuture"],
      ["tadi dikabari besok jam 8", "inFuture"],
      ["tadi dikabari lusa jam 8", "inFuture"],
      ["tadi hujan, sore ini jam 5 banjir", "inFuture"],
      ["sekarang jam 11 malam", "inFuture"],
      ["tadi sore hari ini", "2026-11-19 -"],
      ["sore ini", "2026-11-19 -"],
      ["tadi jam 25", "hourFormat"],
      ["jam 11 malam", "dateRequired"],
      ["sore", "dateRequired"],
    ] as const)
      expect(read(text), text).toBe(time);
  });

  test("by day, tadi steps back for an hour or a part of the day still well ahead", () => {
    expect(typedAt("12:00")("tadi jam 11 malam")).toBe("2026-11-18 23:00");
    expect(typedAt("12:00")("hari ini jam 11 malam")).toBe("inFuture");
    expect(typedAt("10:00")("tadi jam 14")).toBe("2026-11-18 14:00");
    expect(typedAt("10:00")("tadi jam 12")).toBe("2026-11-19 00:00");
    expect(typedAt("10:00")("hari ini jam 12")).toBe("inFuture");
    expect(typedAt("10:00")("malam tadi")).toBe("2026-11-18 -");
    expect(typedAt("08:00")("jam 10 malam tadi")).toBe("2026-11-18 22:00");
    expect(typedAt("14:30")("tadi siang")).toBe("2026-11-19 -");
    // Noon stays noon late at night, when midnight is minutes away.
    expect(typedAt("23:55")("tadi jam 12")).toBe("2026-11-19 12:00");
    expect(typedAt("23:55")("hari ini jam 12")).toBe("2026-11-19 12:00");
    expect(typedAt("23:55")("tadi jam 13")).toBe("2026-11-19 13:00");
  });

  test("up to two hours ahead is taken for a slip: asked again, never moved a day", () => {
    expect(typedAt("14:45")("tadi jam 3 sore")).toBe("inFuture");
    expect(typedAt("13:00")("tadi jam 3 sore")).toBe("inFuture");
    expect(typedAt("12:59")("tadi jam 3 sore")).toBe("2026-11-18 15:00");
    for (const [part, hour] of [
      ["subuh", "02"],
      ["pagi", "03"],
      ["siang", "09"],
      ["sore", "13"],
    ] as const) {
      expect(typedAt(`${hour}:00`)(`tadi ${part}`)).toBe("2026-11-19 -");
      expect(typedAt(`${String(Number(hour) - 1).padStart(2, "0")}:59`)(`${part} tadi`)).toBe("2026-11-18 -");
    }
    // A part of the day that is not the one tadi speaks of says nothing.
    expect(typedAt("08:00")("tadi, dekat pasar sore")).toBe("2026-11-19 -");
    expect(typedAt("08:00")("tadi sorenya")).toBe("2026-11-19 -");
    expect(typedAt("08:00")("tadi pagi, sampai sore")).toBe("2026-11-19 -");
  });

  const ZONES = ["WIB", "WITA", "WIT"] as const;
  const [DAY_BEFORE, TODAY, ASKED] = ["2026-11-18", "2026-11-19", "dateRequired"];

  // Read at 01.00, 09.00, 19.00 and 23.50.
  const LAST_NIGHT = `${DAY_BEFORE} 02:00`;
  const PAST_TWO = `${TODAY} 02:00`;
  const MIDNIGHT = `${TODAY} 00:00`;
  test.each(ZONES)("the night and the hour past midnight are of their own day in %s", (zone) => {
    const reads = ["01:00", "09:00", "19:00", "23:50"].map((clock) => typedAt(clock, zone));
    const table: readonly (readonly [string, ...string[]])[] = [
      // With no day told, none is guessed.
      ...["subuh", "dini hari", "tengah malam", "jam 12 malam", "jam 12 siang"].map(
        (text) => [text, ASKED, ASKED, ASKED, ASKED] as const,
      ),
      ["tadi subuh", `${DAY_BEFORE} -`, `${TODAY} -`, `${TODAY} -`, `${TODAY} -`],
      ["dinihari tadi", `${TODAY} -`, `${TODAY} -`, `${TODAY} -`, `${TODAY} -`],
      ["tadi jam 12.30 dini hari", `${TODAY} 00:30`, `${TODAY} 00:30`, `${TODAY} 00:30`, `${TODAY} 00:30`],
      ["tadi tengah malam", `${TODAY} -`, `${TODAY} -`, `${TODAY} -`, `${TODAY} -`],
      ["tengah malam tadi", `${TODAY} -`, `${TODAY} -`, `${TODAY} -`, `${TODAY} -`],
      ["tadi jam 12 malam", MIDNIGHT, MIDNIGHT, MIDNIGHT, MIDNIGHT],
      ["tadi malam jam 12", MIDNIGHT, MIDNIGHT, MIDNIGHT, MIDNIGHT],
      ["tadi jam 12 siang", `${DAY_BEFORE} 12:00`, `${DAY_BEFORE} 12:00`, `${TODAY} 12:00`, `${TODAY} 12:00`],
      ["tadi pagi jam 5", `${DAY_BEFORE} 05:00`, `${TODAY} 05:00`, `${TODAY} 05:00`, `${TODAY} 05:00`],
      ["sejak semalam jam 2", LAST_NIGHT, PAST_TWO, PAST_TWO, PAST_TWO],
      ["tadi malam jam 2", LAST_NIGHT, PAST_TWO, PAST_TWO, PAST_TWO],
      // In the small hours yesterday's night is this one or the one before.
      ["kmrn mlm", ASKED, `${DAY_BEFORE} -`, `${DAY_BEFORE} -`, `${DAY_BEFORE} -`],
      ["kemarin malam jam 11", ASKED, `${DAY_BEFORE} 23:00`, `${DAY_BEFORE} 23:00`, `${DAY_BEFORE} 23:00`],
      ["kemarin malam jam 12", ASKED, MIDNIGHT, MIDNIGHT, MIDNIGHT],
      ["kemarin jam 12 malam", ASKED, MIDNIGHT, MIDNIGHT, MIDNIGHT],
      ["kemarin malam longsor, sekitar jam 12", ASKED, MIDNIGHT, MIDNIGHT, MIDNIGHT],
      ["kemarin longsor malam hari, sekitar jam 12", ASKED, MIDNIGHT, MIDNIGHT, MIDNIGHT],
      ["jam 2 malam kemarin", ASKED, PAST_TWO, PAST_TWO, PAST_TWO],
      ["kemarin jam 2 malam", ASKED, LAST_NIGHT, LAST_NIGHT, LAST_NIGHT],
      ["kemarin dini hari jam 2", LAST_NIGHT, LAST_NIGHT, LAST_NIGHT, LAST_NIGHT],
      ["kemarin jam 2 dinihari", LAST_NIGHT, LAST_NIGHT, LAST_NIGHT, LAST_NIGHT],
      ["kemarin jam 12 siang", ...Array.from({ length: 4 }, () => `${DAY_BEFORE} 12:00`)],
      ["kemarin lusa malam jam 12", ASKED, `${DAY_BEFORE} 00:00`, `${DAY_BEFORE} 00:00`, `${DAY_BEFORE} 00:00`],
      // The same night, told by its date.
      ["18 november jam 12 malam", MIDNIGHT, MIDNIGHT, MIDNIGHT, MIDNIGHT],
      ["malam 18 november jam 2", LAST_NIGHT, PAST_TWO, PAST_TWO, PAST_TWO],
      ["18 november malam jam 9", ...Array.from({ length: 4 }, () => `${DAY_BEFORE} 21:00`)],
      ["18 november malam", ...Array.from({ length: 4 }, () => `${DAY_BEFORE} -`)],
    ];
    for (const [text, ...times] of table) expect([text, ...reads.map((read) => read(text))]).toEqual([text, ...times]);
  });

  test.each(ZONES)("semalam is the night before, said in the evening too, in %s", (zone) => {
    for (const clock of ["00:05", "05:00", "09:00", "19:00", "23:50"]) {
      const read = typedAt(clock, zone);
      for (const text of ["semalam", "hujan semalaman", "sejak smlm", "semalam habis maghrib"])
        expect(read(text), `${clock} ${text}`).toBe(`${DAY_BEFORE} -`);
      expect(read("semalam jam 11"), clock).toBe(`${DAY_BEFORE} 23:00`);
      expect(read("semalam jam 6"), clock).toBe(`${DAY_BEFORE} 18:00`);
    }
  });

  test.each(ZONES)("a prayer is told as its part of the day in %s", (zone) => {
    const evening = ["maghrib", "magrib", "petang", "isya", "isyak"];
    for (const clock of ["00:05", "05:00", "09:00", "15:59"])
      for (const part of evening)
        expect(typedAt(clock, zone)(`habis ${part} tadi`), `${clock} ${part}`).toBe(`${DAY_BEFORE} -`);
    for (const clock of ["19:00", "23:50"])
      for (const part of evening) expect(typedAt(clock, zone)(`tadi ${part}`), `${clock} ${part}`).toBe(`${TODAY} -`);
    for (const part of ["dzuhur", "dhuhur", "duhur", "zuhur", "ashar", "asar"]) {
      expect(typedAt("05:00", zone)(`tadi ${part}`), part).toBe(`${DAY_BEFORE} -`);
      expect(typedAt("15:59", zone)(`tadi ${part}`), part).toBe(`${TODAY} -`);
    }
    // "Sejak malam" is asked, so "sejak habis isya" is too.
    for (const beside of [
      "habis",
      "abis",
      "sehabis",
      "setelah sholat",
      "waktu",
      "pas",
      "menjelang",
      "ba'da",
      "sekitar habis",
    ])
      for (const part of evening)
        for (const word of part.startsWith("isya") ? ["tadi"] : ["tadi", "sejak"]) {
          const text = `banjir ${word} ${beside} ${part}`;
          for (const clock of ["00:05", "08:00", "12:30"])
            expect(typedAt(clock, zone)(text), `${clock} ${text}`).toBe(`${DAY_BEFORE} -`);
          expect(typedAt("21:30", zone)(text), text).toBe(`${TODAY} -`);
        }
    expect(typedAt("08:00", zone)("tadi habis subuh")).toBe(`${TODAY} -`);
    expect(typedAt("08:00", zone)("tadi habis isya jam 8")).toBe(`${DAY_BEFORE} 20:00`);
    // Not of a part of the day, the word is the story's.
    expect(typedAt("08:00", zone)("tadi habis hujan maghrib")).toBe(typedAt("08:00", zone)("tadi, hujan maghrib"));
    expect(typedAt("17:45", zone)("tadi maghrib")).toBe(`${TODAY} -`);
    expect(typedAt("05:00", zone)("sejak maghrib hujan")).toBe(`${DAY_BEFORE} -`);
    expect(typedAt("05:00", zone)("maghrib ini")).toBe(`${TODAY} -`);
    expect(typedAt("05:00", zone)("tadi maghrib jam 6")).toBe(`${DAY_BEFORE} 18:00`);
    expect(typedAt("05:00", zone)("tadi jam 7 habis isya")).toBe(`${DAY_BEFORE} 19:00`);
    expect(typedAt("05:00", zone)("tadi dzuhur jam 12")).toBe(`${DAY_BEFORE} 12:00`);
  });

  test("the small hours end at four", () => {
    expect(typedAt("03:59")("kemarin hujan, malam banjir")).toBe(ASKED);
    expect(typedAt("03:59")("malam hari hujan sejak kemarin")).toBe(ASKED);
    expect(typedAt("04:00")("kemarin hujan, malam banjir")).toBe(`${DAY_BEFORE} -`);
    expect(typedAt("03:59")("kemarin")).toBe(`${DAY_BEFORE} -`);
  });

  test.each(ZONES)("the part of the day beside an hour is the one it is told with in %s", (zone) => {
    for (const clock of ["09:00", "19:00", "23:50"])
      for (const [text, time] of [
        ["hujan sejak kemarin sore, banjir masuk jam 3 pagi tadi", `${TODAY} 03:00`],
        ["tadi malam hujan deras, jam 6 pagi banjir masuk rumah", `${TODAY} 06:00`],
        ["tadi malam hujan deras, paginya jam 6 banjir masuk rumah", `${TODAY} 06:00`],
        ["sejak sore hujan, air masuk rumah jam 1 malam", `${TODAY} 01:00`],
        ["semalam gempa jam 3 pagi", `${TODAY} 03:00`],
        ["tadi malam jam 3 dini hari", `${TODAY} 03:00`],
        ["kemarin sore hujan, malam jam 8 banjir", `${DAY_BEFORE} 20:00`],
        ["kemarin sore hujan, jam 15 sore banjir", `${DAY_BEFORE} 15:00`],
        ["kemarin sore hujan, jam 3 siang banjir", `${DAY_BEFORE} 15:00`],
        ["kemarin siang jam 10.30", `${DAY_BEFORE} 10:30`],
        ["sejak kemarin jam 3 pagi", `${DAY_BEFORE} 03:00`],
        ["kemarin pukul 20.15 malam", `${DAY_BEFORE} 20:15`],
        // One told elsewhere goes with an hour told with none.
        ["kemarin sore longsor di desa kami, sekitar jam 5", `${DAY_BEFORE} 17:00`],
        ["kemarin malam banjir, jam 9-an", `${DAY_BEFORE} 21:00`],
        // The first of two hours, unless the second is told with another part of the day.
        ["tadi pagi jam 7 longsor, jam 8 masih hujan", `${TODAY} 07:00`],
        // How it is now is not when it began.
        ["kemarin jam 3 sore banjir, sekarang jam 7 malam masih naik", `${DAY_BEFORE} 15:00`],
        ["18 november jam 3 sore banjir, sekarang jam 7 malam masih naik", `${DAY_BEFORE} 15:00`],
        ["18 november sore hujan, tadi jam 5 banjir", `${DAY_BEFORE} 17:00`],
      ] as const)
        expect(typedAt(clock, zone)(text), `${clock} ${text}`).toBe(time);
  });

  test("two parts of the day or two days that both could be meant are asked", () => {
    for (const clock of ["01:00", "09:00", "19:00", "23:50"])
      for (const text of [
        "tadi sore jam 3 saya pulang, malam jam 8 banjir",
        "tadi malam jam 9 kejadiannya, tadi pagi jam 7 saya lihat",
        "tadi pagi hujan, sore banjir, sekitar jam 5",
        "jam 3 hujan, banjir jam 9 malam tadi",
        // The day after the one told, or the same.
        "hujan sejak kemarin sore, jam 3 pagi banjir",
        "sore kemarin hujan, jam 3 pagi banjir",
        "kemarin sore jam 3 pagi",
        "kemarin malam hujan, 14.30 banjir",
        "18 november sore hujan, jam 3 pagi banjir",
        "18 november sore hujan, paginya banjir",
        "hujan sejak kemarin sore, paginya banjir",
        "tadi malam hujan, paginya banjir",
        "kemarin lusa hujan, tadi pagi banjir",
        "kemarin hujan, hari ini sekarang banjir",
      ])
        expect(typedAt(clock)(text), `${clock} ${text}`).toBe(ASKED);
    // An hour told with its own day, and another part of the day that would make it another hour.
    expect(typedAt("09:00")("kemarin sore hujan, tadi jam 5 longsor")).toBe(ASKED);
    expect(typedAt("19:00")("kemarin sore hujan, tadi jam 5 longsor")).toBe(`${TODAY} 17:00`);
    expect(typedAt("09:00")("dari kemarin hujan terus, tadi jam 5 longsor")).toBe(`${TODAY} 05:00`);
  });

  test("two parts of one day tell that day", () => {
    for (const clock of ["09:00", "20:00"])
      for (const [text, day] of [
        ["hujan sejak kemarin sore, malamnya banjir", DAY_BEFORE],
        ["semalam banjir, sampai pagi belum surut", DAY_BEFORE],
        ["tadi malam banjir hingga pagi ini", clock === "09:00" ? DAY_BEFORE : TODAY],
        ["banjir sejak kemarin sampai sekarang", DAY_BEFORE],
        ["sekarang", TODAY],
      ] as const)
        expect(typedAt(clock)(text), `${clock} ${text}`).toBe(`${day} -`);
    expect(typedAt("20:00")("tadi pagi hujan, tadi malam banjir")).toBe(`${TODAY} -`);
    expect(typedAt("00:20")("tadi sore hujan, malam banjir")).toBe(`${DAY_BEFORE} -`);
  });

  test("a written date keeps its day and the hour as said", () => {
    expect(typedAt("00:20")("19/11/2026, tadi jam 11 malam")).toBe("inFuture");
    expect(typedAt("15:43")("19/11/2026, tadi jam 3")).toBe(`${TODAY} 03:00`);
  });

  test("written and numeric dates", () => {
    const dateOf = (text: string) => {
      const parsed = value(text, "WIB", Date.UTC(2026, 11, 30, 5, 0));
      return "value" in parsed && parsed.value.kind === "dateOnly" ? parsed.value.localDate : parsed;
    };
    expect(dateOf("3 des 2026")).toBe("2026-12-03");
    expect(dateOf("1 Desember 2026")).toBe("2026-12-01");
    expect(dateOf("03-12-26")).toBe("2026-12-03");
    expect(dateOf("3.12.2026")).toBe("2026-12-03");
    expect(dateOf("1 Desmber 2026")).toBe("2026-12-01");
    expect(dateOf("3 xyz 2026")).toEqual({ error: "dateRequired" });
    expect(dateOf("3/12/100")).toEqual({ error: "dateFormat" });
    expect(dateOf("30 Januari 2026")).toEqual({ error: "tooOld" });
  });

  test("a day and month alone are of the last such day", () => {
    const dateOf = (text: string) => {
      const parsed = value(text, "WIB", Date.UTC(2026, 0, 5, 5, 0));
      return "value" in parsed && parsed.value.kind === "dateOnly" ? parsed.value.localDate : parsed;
    };
    for (const [text, date] of [
      ["4 januari", "2026-01-04"],
      ["5 jan", "2026-01-05"],
      ["pada 31 des lalu", "2025-12-31"],
      ["10 rumah 20 desember", "2025-12-20"],
      ["4/1", "2026-01-04"],
      ["5/1", "2026-01-05"],
      ["20/12", "2025-12-20"],
      ["sejak 04/01 pagi", "2026-01-04"],
      ["sejak 4/1 pagi", "2026-01-04"],
    ] as const)
      expect(dateOf(text), text).toBe(date);
    for (const text of ["5 desa terendam", "4 rumah", "4/1/", "/4/1", "14/123", "114/1", "4 januarix"])
      expect(dateOf(text), text).toEqual({ error: "dateRequired" });
    for (const text of ["1/4", "4 januari 2025"]) expect(dateOf(text), text).toEqual({ error: "tooOld" });
    expect(dateOf("4/13")).toEqual({ error: "dateFormat" });
    // Midnight of the day told.
    expect(value("5 jan", "WIB", Date.UTC(2026, 0, 4, 17, 0))).toEqual({
      value: { kind: "dateOnly", localDate: "2026-01-05", zone: "WIB" },
    });
    expect(value("4 januari jam 9", "WIB", Date.UTC(2026, 0, 5, 5, 0))).toEqual({
      value: { kind: "dateTime", localDate: "2026-01-04", localTime: "09:00", zone: "WIB" },
    });
  });

  test("so long ago tells the day and no hour", () => {
    // 01.30 in the morning of the 19th.
    const at = Date.UTC(2026, 10, 18, 18, 30);
    for (const [text, date] of [
      ["30 menit lalu", "2026-11-19"],
      ["sejam lalu", "2026-11-19"],
      ["sejam yang lalu", "2026-11-19"],
      ["1jam lalu", "2026-11-19"],
      ["2 jam lalu", "2026-11-18"],
      ["sekitar 12 jam yang lalu", "2026-11-18"],
      ["sehari lalu", "2026-11-18"],
      ["3 hari lalu", "2026-11-16"],
      ["setengah jam lalu", "2026-11-19"],
      ["sekitar setengah jam yang lalu", "2026-11-19"],
      ["setengah hari lalu", "2026-11-18"],
    ] as const)
      expect(value(text, "WIB", at), text).toEqual({ value: { kind: "dateOnly", localDate: date, zone: "WIB" } });
    for (const text of ["jam lalu", "2 jam", "2 jam laluan", "2 pekan lalu"])
      expect(value(text, "WIB", at), text).toEqual({ error: "dateRequired" });
  });

  test("clock words turn morning numbers into afternoon and evening", () => {
    const timeOf = (text: string) => {
      const parsed = value(`kemarin ${text}`);
      return "value" in parsed && parsed.value.kind === "dateTime" ? parsed.value.localTime : parsed;
    };
    expect(timeOf("jam 1 siang")).toBe("13:00");
    expect(timeOf("jam 6 siang")).toBe("06:00");
    expect(timeOf("jam 4 sore")).toBe("16:00");
    expect(timeOf("pukul 12 sore")).toBe("12:00");
    expect(timeOf("pkl 7 malam")).toBe("19:00");
    expect(timeOf("jam 5 malam")).toBe("05:00");
    expect(timeOf("jam 6 malam")).toBe("18:00");
    expect(timeOf("jam 11 malam")).toBe("23:00");
    expect(timeOf("jam9")).toBe("09:00");
    expect(timeOf("jam 12 malam")).toBe("00:00");
    expect(timeOf("08:45")).toBe("08:45");
    expect(timeOf("jam 123")).toEqual({ value: { kind: "dateOnly", localDate: "2026-11-18", zone: "WIB" } });
    expect(timeOf("jam 25")).toEqual({ error: "hourFormat" });
  });

  test("half an hour before the hour told is half past the one before it", () => {
    for (const clock of ["00:30", "09:00"]) {
      const read = typedAt(clock);
      expect(read("tadi jam setengah 12 malam")).toBe(`${DAY_BEFORE} 23:30`);
      expect(read("semalam setengah 9")).toBe(`${DAY_BEFORE} 20:30`);
      expect(read("kemarin jam setengah 1 siang")).toBe(`${DAY_BEFORE} 12:30`);
      expect(read("tadi jam setengah 1 malam")).toBe(`${TODAY} 00:30`);
      expect(read("kemarin jam setengah 5 sore")).toBe(`${DAY_BEFORE} 16:30`);
      expect(read("setengah jam lalu")).toBe(`${TODAY} -`);
    }
  });

  test("an hour told in words is read as one in digits, past midnight too", () => {
    const read = typedAt("09:00");
    for (const [words, told] of [
      ["tadi malam jam satu longsor pak", `${TODAY} 01:00`],
      ["semalam jam sebelas", `${DAY_BEFORE} 23:00`],
      ["semalem jem sebelas", `${DAY_BEFORE} 23:00`],
      ["semalam jam sepuluhan", `${DAY_BEFORE} 22:00`],
      ["semalam pukul delapan", `${DAY_BEFORE} 20:00`],
      ["semalam jm sembilanan", `${DAY_BEFORE} 21:00`],
      ["semalam jam dua belas malam", `${TODAY} 00:00`],
      ["semalam jam dua belasan", `${TODAY} 00:00`],
      ["kemarin pkl tiga belas", `${DAY_BEFORE} 13:00`],
      ["kemarin jam dua puluh", `${DAY_BEFORE} 20:00`],
      ["kemarin jam dua puluh satu", `${DAY_BEFORE} 21:00`],
      ["tadi pagi setengah tujuh", `${TODAY} 06:30`],
      ["tadi pagi jam setengah enam", `${TODAY} 05:30`],
      ["tadi pagi jam setengah lima rumah roboh", `${TODAY} 04:30`],
      // As it is typed.
      ["td jam stgh 5 pagi", `${TODAY} 04:30`],
      ["tadi jam stengah 5 pagi", `${TODAY} 04:30`],
      ["tadi pagi stngh lima", `${TODAY} 04:30`],
      ["tadi pagi jam setngah 5", `${TODAY} 04:30`],
      ["tadi pagi jamnya setengah lima", `${TODAY} 04:30`],
      ["tadi pagi jamnya 5", `${TODAY} 05:00`],
      ["tadi pagi pukulnya lima", `${TODAY} 05:00`],
      ["kemarin sore jam empat, lima rumah roboh", `${DAY_BEFORE} 16:00`],
    ] as const)
      expect(read(words), words).toBe(told);
    // No hour of their own: a depth, houses, and "dozens".
    for (const words of ["kemarin air setengah dua meter", "kemarin setengah satu kampung terendam"])
      expect(read(words), words).toBe(`${DAY_BEFORE} -`);
    expect(read("semalam jam dua puluhan orang hanyut")).toBe(`${DAY_BEFORE} -`);
    expect(namesATime("satu orang hilang")).toBe(false);
    // Two that could both be meant are asked, as in digits.
    for (const words of [
      "tadi jamnya 1 malam hujan, jamnya 5 pagi longsor",
      "tadi jam satu malam hujan, jam lima pagi longsor",
      "tadi setengah satu malam hujan, setengah lima pagi longsor",
    ])
      expect(read(words), words).toBe("dateRequired");
  });

  test("minutes told beside the hour go with it, and people counted after it do not", () => {
    const read = typedAt("09:00");
    for (const [words, told] of [
      ["tadi pagi jam 7 kurang 10", `${TODAY} 06:50`],
      ["tadi pagi jam 6 lewat 15", `${TODAY} 06:15`],
      ["kemarin jam 9 lewat 15 malam", `${DAY_BEFORE} 21:15`],
      ["tadi pagi pukul 7 lebih 5 menit", `${TODAY} 07:05`],
      ["tadi pagi pkl 7 lewat seperempat", `${TODAY} 07:15`],
      ["kemarin siang jam 1 kurang seperempat", `${DAY_BEFORE} 12:45`],
      ["tadi pagi jam tujuh kurang sepuluh menit", `${TODAY} 06:50`],
      ["tadi pagi jam tujuh lewat lima belas", `${TODAY} 07:15`],
      ["tadi pagi jam 7 lebih 0", `${TODAY} 07:00`],
      ["tadi pagi jam 7 lebih 20 orang hanyut", `${TODAY} 07:00`],
      ["tadi pagi jam 7 lebih lima rumah roboh", `${TODAY} 07:00`],
      ["tadi pagi jam 7 lebih 200 mengungsi", `${TODAY} 07:00`],
    ] as const)
      expect(read(words), words).toBe(told);
    expect(typedAt("14:00")("tadi jam 1 kurang 10")).toBe(`${TODAY} 12:50`);
    expect(read("semalam jam dua belas lewat lima")).toBe(`${TODAY} 00:05`);
  });

  test("minutes told in words right after the hour go with it, and what is counted there does not", () => {
    const read = typedAt("09:00");
    for (const [words, told] of [
      ["tadi pagi jam enam tiga puluh longsor", `${TODAY} 06:30`],
      ["tadi pagi jam 6 tiga puluh", `${TODAY} 06:30`],
      ["tadi pagi pukul enam lima belas menit", `${TODAY} 06:15`],
      ["tadi pagi pkl enam empat puluh lima air naik", `${TODAY} 06:45`],
      ["kemarin jam empat belas tiga puluh", `${DAY_BEFORE} 14:30`],
      ["kemarin jam dua puluh tiga puluh", `${DAY_BEFORE} 20:30`],
      ["kemarin jam dua puluh lima belas", `${DAY_BEFORE} 20:15`],
      ["kemarin malam jam tujuh tiga puluh", `${DAY_BEFORE} 19:30`],
      ["tadi pagi jam enam, tiga puluh hanyut", `${TODAY} 06:00`],
      ["tadi pagi jam enam tiga puluh orang hanyut", `${TODAY} 06:00`],
      ["tadi pagi jam enam tiga puluh meninggal", `${TODAY} 06:00`],
      ["tadi pagi jam enam tiga puluh yang hilang", `${TODAY} 06:00`],
      ["tadi pagi jam enam lima belas rumah roboh", `${TODAY} 06:00`],
      ["tadi pagi jam enam tiga puluh dua hanyut", `${TODAY} 06:00`],
    ] as const)
      expect(read(words), words).toBe(told);
  });

  test("every step of five minutes told in words goes with the hour, in one figure or digit by digit", () => {
    const read = typedAt("09:00");
    for (const [minutes, ...ways] of [
      ["05", "lima", "nol lima", "kosong lima"],
      ["10", "sepuluh"],
      ["15", "lima belas", "satu lima"],
      ["20", "dua puluh"],
      ["25", "dua puluh lima", "dua lima"],
      ["30", "tiga puluh"],
      ["35", "tiga puluh lima", "tiga lima"],
      ["40", "empat puluh"],
      ["45", "empat puluh lima", "empat lima"],
      ["50", "lima puluh"],
      ["55", "lima puluh lima", "lima lima"],
    ])
      for (const words of ways)
        for (const after of ["", " longsor", ", 3 orang hanyut", " air naik", " menit", " pak"])
          expect(read(`tadi pagi jam enam ${words}${after}`), words + after).toBe(`${TODAY} 06:${minutes}`);
    for (const [words, told] of [
      ["kemarin jam dua belas lima belas siang", `${DAY_BEFORE} 12:15`],
      ["kemarin jam dua puluh lima", `${DAY_BEFORE} 20:05`],
      ["kemarin pukul dua puluh lima lima", `${DAY_BEFORE} 20:55`],
      ["kemarin jam dua puluh satu sepuluh", `${DAY_BEFORE} 21:10`],
      ["kemarin malam jam tujuh dua puluh", `${DAY_BEFORE} 19:20`],
      ["tadi pagi jam tujuh lewat dua puluh lima", `${TODAY} 07:25`],
      ["tadi pagi jam tujuh lewat dua lima", `${TODAY} 07:25`],
      ["tadi pagi jam tujuh lewat lima", `${TODAY} 07:05`],
      ["tadi pagi jam tujuh kurang dua lima", `${TODAY} 06:35`],
      ["jam tujuh lewat dua lima tadi pagi", `${TODAY} 07:25`],
      ["jam enam lima puluh pagi tadi", `${TODAY} 06:50`],
    ] as const)
      expect(read(words), words).toBe(told);
  });

  test("what is counted right after an hour in words is no minutes of it", () => {
    const read = typedAt("09:00");
    for (const line of [
      "lima orang hanyut|dua puluh lima warga terjebak|tiga lima orang|lima puluh kk|lima ibu hamil terjebak|lima keluarga",
      "dua puluh siswa|lima belas petugas datang|dua puluh dua hanyut|lima yang hilang|sepuluh luka|lima tertimbun",
      "lima meninggal|dua puluh ekor sapi mati|sepuluh rumah roboh|lima toko terbakar|sepuluh pohon tumbang",
      "lima perahu hanyut|lima mobil terseret|lima belas motor hanyut|sepuluh titik longsor|sepuluh kali gempa",
      "lima ratus orang|lima puluh ribu|sepuluh ribu|lima belas ribu",
    ])
      for (const words of line.split("|")) expect(read(`tadi pagi jam enam ${words}`), words).toBe(`${TODAY} 06:00`);
    expect(read("kemarin jam dua puluh lima orang hanyut")).toBe(`${DAY_BEFORE} 20:00`);
  });

  test("the day someone fell ill or last ate is not the day it happened", () => {
    const read = typedAt("09:00");
    for (const words of [
      "banjir selutut pak anak saya demam dari kemarin butuh obat",
      "banjir, dua anak saya panas badan sejak kemarin",
      "badannya panas tinggi mulai kemarin",
      "badan panas dari kemarin",
      "kami belum makan sejak kemarin",
      "kami belom makan sejak kemarin",
      "anak anak lom minum dari kemarin",
      "bayinya ga minum dari kemarin",
      "ibu saya sakit parah juga pak dari kemarin",
      // Nor is the day that what they need ran out.
      "banjir pak, 2 lansia stroke yang obatnya habis dari kemarin, belum ada bidan",
      "stok beras kami udah habis sejak kemarin",
      "air bersih udah abis mulai kemarin",
      "banjir, makanan habis kemarin",
      "sudah kehabisan obat dari kemarin",
      "kehabisan susu bayi dari kemarin",
    ])
      expect(read(words), words).toBe("dateRequired");
    for (const words of ["rumah kami habis kemarin", "air naik lalu rumah habis kemarin"])
      expect(read(words), words).toBe(`${DAY_BEFORE} -`);
    expect(read("obatnya habis dari kemarin, banjirnya tadi pagi")).toBe(`${TODAY} -`);
    expect(read("anak saya demam dari kemarin, banjirnya tadi pagi")).toBe(`${TODAY} -`);
    expect(read("banyak yang sakit sejak banjir kemarin")).toBe(`${DAY_BEFORE} -`);
    expect(read("penyakit banyak kemarin")).toBe(`${DAY_BEFORE} -`);
  });

  test("a depth, an area, an amount and a coordinate are no hour", () => {
    const read = typedAt("14:00");
    for (const figure of [
      ...["tinggi air 1.50 meter", "airnya 1.50m", "1.50 meteran", "1,2 km dari 1.20 km", "luas 12.30 hektar"],
      ...["12.30 ha", "1.50 m2", "1.50 mtr", "10.50 cm", "3.20 mm", "10.50 kg", "2.50 ton", "10.50 liter", "12.50%"],
      ...["Rp 10.50 juta", "10.50 jt", "20.50 persen", "Rp 12.500", "1.200 rumah", "di -6.20, 106.84"],
      ...["tinggi air 1.50", "setinggi 1.50", "tingginya 1.50", "ketinggian banjir sekitar 1.50"],
      ...[
        "kedalaman kira-kira 1.50",
        "sedalam 1.20",
        "luas 12.30",
        "lebar hampir 2.50",
        "panjangnya kurang lebih 10.50",
      ],
      ...["tinggi muka air 1.50", "tinggi genangan sampai 1.50", "hujan 1 jam 15 menit", "hujan 1 jam 5menit"],
    ]) {
      expect(read(`banjir tadi, ${figure}`), figure).toBe("2026-11-19 -");
      expect(namesATime(figure), figure).toBe(figure.includes("jam"));
    }
    // An hour told beside one is still read, and a word that only begins like a unit is none.
    expect(read("tadi jam 9.30, tinggi air 1.50 meter")).toBe("2026-11-19 09:30");
    expect(read("tinggi air 1.50 meter, tadi 10.15")).toBe("2026-11-19 10:15");
    expect(read("air makin tinggi jam 10.15 tadi")).toBe("2026-11-19 10:15");
    expect(read("tadi 10.15 mobil hanyut")).toBe("2026-11-19 10:15");
  });

  test("every month name is read", () => {
    const months = [
      "januari",
      "februari",
      "maret",
      "april",
      "mei",
      "juni",
      "juli",
      "agustus",
      "september",
      "oktober",
      "november",
      "desember",
    ];
    months.forEach((month, index) => {
      const parsed = parseEventTimeText(`1 ${month} 2026`, Date.UTC(2026, index, 2), "WIB");
      expect(parsed).toEqual({
        value: { kind: "dateOnly", localDate: `2026-${String(index + 1).padStart(2, "0")}-01`, zone: "WIB" },
      });
    });
  });

  test("text around a date is not glued into an hour", () => {
    expect(parseEventTimeText("jam 7.3 des 202645", Date.UTC(2026, 11, 30, 5), "WIB")).toEqual({
      value: { kind: "dateTime", localDate: "2026-12-03", localTime: "07:00", zone: "WIB" },
    });
  });

  test("the date words are not read as an hour", () => {
    expect(value("19.11.2026")).toEqual({ value: { kind: "dateOnly", localDate: "2026-11-19", zone: "WIB" } });
  });
});

describe("an hour put right with no part of the day beside it", () => {
  const at = (localTime: string) => ({ kind: "dateTime", localDate: "2026-11-18", localTime, zone: "WIB" }) as const;
  test.each([
    ["eh salah, jam 9 deng", "09:00", "20:00", "2026-11-18 21:00"],
    ["jam 8.30", "08:30", "19:00", "2026-11-18 20:30"],
    ["jam 12", "12:00", "23:00", "2026-11-19 00:00"],
    ["jam 1", "01:00", "23:00", "2026-11-19 01:00"],
    ["jam 11", "11:00", "00:30", "2026-11-17 23:00"],
    ["jam 11", "11:00", "15:00", "2026-11-18 11:00"],
    ["jam 7", "07:00", "09:00", "2026-11-18 07:00"],
    ["jam 12", "12:00", "11:00", "2026-11-18 12:00"],
    // Six hours either way, it is as read.
    ["jam 3", "03:00", "09:00", "2026-11-18 03:00"],
    ["jam 9 pagi", "09:00", "20:00", "2026-11-18 09:00"],
    ["jam 09.00", "09:00", "20:00", "2026-11-18 09:00"],
    ["jam 13", "13:00", "02:00", "2026-11-18 13:00"],
  ])("%s, read as %s, after %s", (words, read, before, expected) => {
    const near = nearestHour(words, at(read), at(before));
    expect(`${near.localDate} ${near.localTime} ${near.zone}`).toBe(`${expected} WIB`);
  });

  test("is as read after a day with no hour", () => {
    const day = { kind: "dateOnly", localDate: "2026-11-18", zone: "WIB" } as const;
    expect(nearestHour("jam 9", at("09:00"), day)).toEqual(at("09:00"));
  });
});

describe("how many months it has gone on", () => {
  test.each([
    "udah 3 bulan lebih ga ujan",
    "Sudah dua bulan kering",
    "10 bln sumur kering",
    "sudah beberapa bulan",
    "berbulan-bulan tidak hujan",
    "berbulan bulan",
    "sudah sebulan lebih",
    "1 bulan lebih",
    "1bulan lebih",
    "udah 3bulan kering",
    "satu bulan lebih tidak hujan",
  ])("%s", (words) => {
    expect(tellsOfMonths(words)).toBe(true);
  });

  test.each([
    "sudah 3 hari",
    "sebulan",
    "1 bulan",
    "21bulan1",
    "tanggal 3 bulan 8",
    "3 bulan lagi",
    "2 bulan depan",
    "bayi 3 bulan",
    "anak umur 7 bulan",
    "3 bulanan",
  ])("%s: tells of none", (words) => {
    expect(tellsOfMonths(words)).toBe(false);
  });
});

describe("words that try to say when", () => {
  test.each([
    "besok",
    "lusa",
    "kemarin",
    "tadi",
    "semalam",
    "barusan",
    "sekarang",
    "pagi",
    "siang",
    "sore",
    "petang",
    "malam",
    "subuh",
    "jam",
    "pukul",
    "pkl",
    "tanggal",
    "tgl",
    "hari",
    "minggu",
    "bulan",
    "tahun",
    "senin",
    "selasa",
    "rabu",
    "kamis",
    "jumat",
    "sabtu",
    "ahad",
    "lalu",
    "awal Desember",
    "14.30",
  ])("%s names a time", (words) => {
    expect(namesATime(`air naik ${words}`)).toBe(true);
  });

  test("a story with numbers but no time names none, nor does a word that only holds a time word", () => {
    expect(namesATime("ono omah sing ambruk, kenek ombak gede 10 meteran, 5 bocah kenter")).toBe(false);
    expect(namesATime("Tinggi sekali")).toBe(false);
    expect(namesATime("pagiran dan jamur")).toBe(false);
  });
});
