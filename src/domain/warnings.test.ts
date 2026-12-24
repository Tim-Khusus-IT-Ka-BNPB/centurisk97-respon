import { describe, expect, test } from "vitest";
import type { ForecastFile, Level } from "./forecast";
import { HOUR_MS } from "./time";
import {
  ALL_HAZARDS,
  heldAtNight,
  mergedRises,
  pushEndpointOk,
  pushKeysOk,
  type Rise,
  risenWarnings,
  sentKey,
  statusRises,
  WARNING_HAZARDS,
  warningsAhead,
} from "./warnings";

describe("a phone's push", () => {
  test.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://android.googleapis.com/gcm/send/abc",
    "https://web.push.apple.com/QGx",
    "https://api.push.apple.com/x",
    "https://wns2-par02p.notify.windows.com/w/?token=x",
    "https://updates.push.services.mozilla.com/wpush/v2/x",
    "https://push.apple.com/x",
    "https://notify.windows.com/x",
    "https://push.services.mozilla.com/x",
    `https://fcm.googleapis.com/${"a".repeat(1000 - 27)}`,
  ])("%s is a push service", (endpoint) => {
    expect(pushEndpointOk(endpoint)).toBe(true);
  });

  test.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com.example.test/x",
    "https://evilpush.apple.com.example.test/x",
    "https://notpush.apple.comx/x",
    "https://example.test/fcm.googleapis.com",
    "not an address",
    `https://fcm.googleapis.com/${"a".repeat(1000 - 26)}`,
    "https://xfcm.googleapis.com/x",
    "https://xandroid.googleapis.com/x",
    "https://android.googleapis.com.example.test/x",
    "https://web.push.apple.com.example.test/x",
    "https://x.notify.windows.com.example.test/x",
    "https://updates.push.services.mozilla.com.example.test/x",
  ])("%s is not", (endpoint) => {
    expect(pushEndpointOk(endpoint)).toBe(false);
  });

  test("the phone's keys are base64url of the browser's lengths", () => {
    const p256dh = "B".repeat(87);
    expect(pushKeysOk(p256dh, "a".repeat(22))).toBe(true);
    expect(pushKeysOk("B".repeat(80), "a".repeat(20))).toBe(true);
    expect(pushKeysOk("B".repeat(100), "a".repeat(30))).toBe(true);
    expect(pushKeysOk("B".repeat(79), "a".repeat(22))).toBe(false);
    expect(pushKeysOk("B".repeat(101), "a".repeat(22))).toBe(false);
    expect(pushKeysOk(p256dh, "a".repeat(19))).toBe(false);
    expect(pushKeysOk(p256dh, "a".repeat(31))).toBe(false);
    expect(pushKeysOk(`${"B".repeat(86)}=`, "a".repeat(22))).toBe(false);
    expect(pushKeysOk(p256dh, `${"a".repeat(21)}+`)).toBe(false);
  });

  test("every hazard is one bit, and all of them make the whole choice", () => {
    expect(WARNING_HAZARDS.reduce((sum, [, bit]) => sum | bit, 0)).toBe(ALL_HAZARDS);
  });
});

const FILE: ForecastFile = {
  dibuat: "2026-11-26T06:00:00+07:00",
  kode: {
    HJN: { label: "Hujan", hari: ["2026-11-26", "2026-11-27", "2026-11-28"], kol: ["tot"] },
    BNJ: { label: "Banjir", hari: ["2026-11-26", "2026-11-27", "2026-11-28"], kol: ["lv", "ps"] },
    ASP: { label: "Asap", hari: ["2026-11-26", "2026-11-27", "2026-11-28"], kol: ["kat"] },
    LSR: { label: "Longsor", hari: ["2026-11-25", "2026-11-26", "2026-11-27"], kol: ["lv"] },
  },
  kab: [
    {
      id: "1108",
      nama: "Kab. Aceh Utara",
      pn: "Aceh",
      HJN: [[1], [1], [1]],
      BNJ: [
        [2, 0.4],
        [1, 0.2],
        [0, 0],
      ],
      ASP: [[null], [3], [0]],
      LSR: [[3], [0], [1]],
    },
    { id: "3201", nama: "Kab. Bogor", pn: "Jawa Barat", HJN: [[1], [1], [1]] },
  ],
  waspada: [],
};
// 26 November, 10.00 WIB.
const NOW = Date.UTC(2026, 10, 26, 3);
const rise = (hazard: string, date: string, level: Level): Rise => ({
  regencyCode: "11.08",
  regencyName: "Kab. Aceh Utara",
  hazard,
  date,
  level,
});

describe("when a warning goes out", () => {
  test("each level above Normal from today on, by the file's own rules; days past and blanks never", () => {
    expect(risenWarnings(FILE, new Map(), NOW)).toEqual([
      rise("BNJ", "2026-11-26", 2),
      rise("BNJ", "2026-11-27", 1),
      rise("LSR", "2026-11-27", 1),
      rise("ASP", "2026-11-27", 3),
    ]);
  });

  test("only a rise past what was sent; a fall or the same level is not sent again", () => {
    const sent = new Map([
      [sentKey({ regencyCode: "11.08", hazard: "BNJ", date: "2026-11-26" }), 2],
      [sentKey({ regencyCode: "11.08", hazard: "BNJ", date: "2026-11-27" }), 3],
      [sentKey({ regencyCode: "11.08", hazard: "ASP", date: "2026-11-27" }), 2],
    ]);
    expect(risenWarnings(FILE, sent, NOW)).toEqual([rise("LSR", "2026-11-27", 1), rise("ASP", "2026-11-27", 3)]);
  });

  test("an outlook older than 36 hours sends nothing", () => {
    const made = Date.parse(FILE.dibuat);
    // At 18.00 WIB the next day, the first day has passed.
    expect(risenWarnings(FILE, new Map(), made + 36 * HOUR_MS)).toHaveLength(3);
    expect(risenWarnings(FILE, new Map(), made + 36 * HOUR_MS + 1)).toEqual([]);
    // A file made now may still hold a hazard's figures of days ago, or say a time nobody can read.
    const flood = (dibuat: string | undefined) =>
      risenWarnings(
        { ...FILE, kode: { ...FILE.kode, BNJ: { ...(FILE.kode.BNJ as (typeof FILE.kode)[string]), dibuat } } } as never,
        new Map(),
        made,
      ).filter((one) => one.hazard === "BNJ").length;
    const ago = (ms: number) => new Date(made - ms).toISOString();
    expect([flood(undefined) > 0, flood(ago(36 * HOUR_MS)) > 0]).toEqual([true, true]);
    expect([flood(ago(36 * HOUR_MS + 1)), flood("kemarin")]).toEqual([0, 0]);
  });

  test("Waspada waits out the night, 22.00 to 05.00 WIB; Siaga and Awas never wait", () => {
    const wib = (hour: number, minute = 0) => Date.UTC(2026, 10, 26, hour - 7, minute);
    expect([21, 22, 23, 4, 5].map((hour) => heldAtNight(1, wib(hour)))).toEqual([false, true, true, true, false]);
    expect(heldAtNight(1, wib(4, 59))).toBe(true);
    expect(heldAtNight(2, wib(23))).toBe(false);
    expect(heldAtNight(3, wib(23))).toBe(false);
    expect(risenWarnings(FILE, new Map(), wib(23))).toEqual([
      rise("BNJ", "2026-11-26", 2),
      rise("ASP", "2026-11-27", 3),
    ]);
  });
});

describe("the regencies on watch from today on", () => {
  const made = Date.parse(FILE.dibuat);
  const ahead = (nowMs: number, file = FILE) =>
    warningsAhead(file, nowMs)?.map((one) => [one.regencyCode, one.level, one.threats]) ?? null;

  test("a day gone counts no more, from midnight WIB", () => {
    const flood = { ...FILE, kab: [{ ...(FILE.kab[0] as (typeof FILE.kab)[number]), ASP: [[0], [1], [0]] }] };
    const midnight = Date.UTC(2026, 10, 26, 17);
    expect(ahead(midnight - 1, flood)).toEqual([["11.08", 2, ["BNJ"]]]);
    expect(ahead(midnight, flood)).toEqual([["11.08", 1, ["BNJ", "LSR", "ASP"]]]);
  });

  test("an outlook older than 36 hours, or with no day left, cannot know: never calm", () => {
    expect(ahead(made + 36 * HOUR_MS)).toEqual([["11.08", 3, ["ASP"]]]);
    expect(ahead(made + 36 * HOUR_MS + 1)).toBeNull();
    // Made anew without new days: its last one, 28 November, counts to its end.
    const renewed = { ...FILE, dibuat: "2026-11-28T20:00:00+07:00" };
    const lastMidnight = Date.UTC(2026, 10, 28, 17);
    expect(ahead(lastMidnight - 1, renewed)).toEqual([]);
    expect(ahead(lastMidnight, renewed)).toBeNull();
  });
});

describe("upstream's status file, the second trigger", () => {
  // 26 November 10.00 WIB; the file made at 05.00 WIB, so its first day is the 26th.
  const MADE = "2026-11-26T05:00:00+07:00";
  const names = new Map([["3201", "Kab. Bogor"]]);
  const status = (kab: unknown, dibuat: unknown = MADE) => ({ dibuat, kab });
  const rises = (json: unknown, sent = new Map<string, number>(), at = NOW) => statusRises(json, names, sent, at);
  const bogor = (hazard: string, date: string, level: Level) => ({
    regencyCode: "32.01",
    regencyName: "Kab. Bogor",
    hazard,
    date,
    level,
  });

  test("each rise by regency, hazard and day from the file's own date, for a regency the outlook names", () => {
    expect(
      rises(status({ "3201": { CEX: { hari: [2, 0, 3] }, BNJ: { hari: [1] } }, "1108": { BNJ: { hari: [3] } } })),
    ).toEqual([bogor("BNJ", "2026-11-26", 1), bogor("CEX", "2026-11-26", 2), bogor("CEX", "2026-11-28", 3)]);
  });

  test("only a rise, never a level that cannot be, a day gone or a hazard not offered", () => {
    const of = (hari: unknown[], sent = new Map<string, number>(), dibuat = MADE) =>
      rises(status({ "3201": { BNJ: { hari }, KHT: { hari: [3] } } }, dibuat), sent).map((one) => [
        one.date,
        one.level,
      ]);
    expect(of([0, 4, "2", 1.5, null, 2])).toEqual([["2026-12-01", 2]]);
    expect(of([2], new Map([["32.01|BNJ|2026-11-26", 2]]))).toEqual([]);
    expect(of([3], new Map([["32.01|BNJ|2026-11-26", 2]]))).toEqual([["2026-11-26", 3]]);
    // A file of yesterday: its first day is gone.
    expect(of([3, 2], new Map(), "2026-11-25T20:00:00+07:00")).toEqual([["2026-11-26", 2]]);
    // Waspada waits out the night; Siaga does not.
    const night = Date.UTC(2026, 10, 26, 16);
    expect(rises(status({ "3201": { BNJ: { hari: [1, 2] } } }), new Map(), night).map((one) => one.level)).toEqual([2]);
  });

  test("a file too old, broken or missing raises nothing", () => {
    expect(rises(status({ "3201": { BNJ: { hari: [3] } } }, "2026-11-24T14:59:59Z"))).toEqual([]);
    expect(rises(status({ "3201": { BNJ: { hari: [0, 0, 3] } } }, "2026-11-24T15:00:00Z"))).toHaveLength(1);
    for (const broken of [
      null,
      status(null),
      status("x"),
      status({ "3201": { BNJ: { hari: [3] } } }, "kemarin"),
      status({ "3201": null }),
      status({ "3201": { BNJ: null } }),
      status({ "3201": { BNJ: { hari: "3" } } }),
    ])
      expect(rises(broken), JSON.stringify(broken)).toEqual([]);
  });

  test("both triggers' rises are one each, the higher level winning", () => {
    expect(
      mergedRises(
        [bogor("BNJ", "2026-11-26", 2), bogor("LSR", "2026-11-26", 1)],
        [bogor("BNJ", "2026-11-26", 3), bogor("LSR", "2026-11-26", 1)],
      ),
    ).toEqual([bogor("BNJ", "2026-11-26", 3), bogor("LSR", "2026-11-26", 1)]);
    expect(mergedRises([bogor("BNJ", "2026-11-26", 3)], [bogor("BNJ", "2026-11-26", 2)])).toEqual([
      bogor("BNJ", "2026-11-26", 3),
    ]);
    // At the same level the outlook's, listed first, stays.
    expect(
      mergedRises([bogor("BNJ", "2026-11-26", 2)], [{ ...bogor("BNJ", "2026-11-26", 2), regencyName: "Lain" }]),
    ).toEqual([bogor("BNJ", "2026-11-26", 2)]);
  });
});
