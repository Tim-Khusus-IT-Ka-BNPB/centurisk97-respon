import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../db/synthetic/reporters";
import { api } from "../api/app";
import type { ApiBindings } from "../api/context";
import { warningControlSchema } from "../contract/warnings";
import { run, sql } from "../platform/database";
import { browser, manualClock, query, testBindings, testDatabase } from "../testing/api";
import { phone, vapidKeys } from "../testing/push";
import { deliverWarnings, messageOf, type PushSend, queueWarnings, type StatusRead } from "./warningSend";

vi.setConfig({ testTimeout: 60_000 });

// 26 November, 10.00 WIB: the seeded outlook, made at 06.00, is fresh.
const clock = manualClock("2026-11-26T03:00:00.000Z");
let bindings: ApiBindings;
let target = { p256dh: "", auth: "" };
beforeAll(async () => {
  const keys = await vapidKeys();
  bindings = testBindings(
    { PUSH_PUBLIC_KEY: keys.publicKey, PUSH_PRIVATE_KEY: keys.privateKey, PUSH_SUBJECT: keys.subject },
    { clock },
  ).bindings;
  const own = await phone();
  target = { p256dh: own.target.p256dh, auth: own.target.auth };
});

// Phones of Kab. Bogor alone: the warnings route test keeps its phones in Aceh Utara.
const PREFIX = "https://fcm.googleapis.com/fcm/send/kirim-";
const addPhone = (name: string, hazards: number, threshold: number, district = "32.01.01") =>
  run(
    testDatabase(),
    sql`insert into warning_subscription (endpoint, p256dh, auth, district_code, regency_code, district_name, hazards,
        threshold, created_at)
      values (${PREFIX + name}, ${target.p256dh}, ${target.auth}, ${district}, '32.01', 'Uji', ${hazards}, ${threshold},
        '2026-11-26T00:00:00.000Z')`,
  );

// A push service that answers each phone by its name's status, and keeps what it was handed.
const handed: Request[] = [];
const service = async (request: Request) => {
  handed.push(request);
  const status = Number(/-(\d{3})$/.exec(request.url)?.[1] ?? 201);
  if (status === 599) throw new TypeError("network lost");
  return new Response(null, { status });
};
// A scheduled run, then the telling of what it queued: how many phones were told.
const sendWarnings = async (from: ApiBindings, send: PushSend, status?: StatusRead) => {
  await queueWarnings(from, status);
  return deliverWarnings(from, send);
};
const mine = () => handed.map((request) => request.url).filter((url) => url.startsWith(PREFIX));

// The iOS app's phones, at Apple's address, with no keys of their own.
const APPLE = "https://api.push.apple.com/3/device/b0b0";
const addApplePhone = (token: string) =>
  run(
    testDatabase(),
    sql`insert into warning_subscription (endpoint, p256dh, auth, district_code, regency_code, district_name, hazards,
        threshold, created_at)
      values (${APPLE + token}, '', '', '32.01.01', '32.01', 'Uji', 15, 1, '2026-11-26T00:00:00.000Z')`,
  );

const reset = async () => {
  handed.length = 0;
  const db = testDatabase();
  await run(db, sql`delete from warning_sent`);
  await run(db, sql`delete from warning_daily`);
  await run(db, sql`delete from warning_queue`);
  await run(
    db,
    sql`delete from warning_subscription where endpoint like ${`${PREFIX}%`} or endpoint like ${`${APPLE}%`}`,
  );
};
afterEach(reset);

const desk = () => {
  const officer = browser((request) => api.app.fetch(request, { ...bindings, db: testDatabase() }));
  officer.cookies.set("seeded_session", (SEEDED_SESSIONS[2] as { token: string }).token);
  return officer;
};
const regional = () => {
  const officer = browser((request) => api.app.fetch(request, { ...bindings, db: testDatabase() }));
  officer.cookies.set("seeded_session", (SEEDED_SESSIONS[3] as { token: string }).token);
  return officer;
};

describe("sending the warnings", () => {
  test("each phone hears once of its own rise; gone phones are dropped; the same rise is not sent again", async () => {
    await reset();
    await addPhone("all", 15, 1);
    await addPhone("all", 15, 1, "32.01.02");
    await addPhone("floodAwas", 1, 3);
    await addPhone("slideSiaga", 2, 3);
    await addPhone("gone-410", 15, 1);
    await addPhone("lost-404", 15, 1);
    await addPhone("broken-500", 15, 1);
    await addPhone("cut-599", 15, 1);
    await sendWarnings(bindings, service);
    expect(mine().sort()).toEqual(
      ["all", "broken-500", "cut-599", "floodAwas", "gone-410", "lost-404"].map((name) => PREFIX + name),
    );
    expect(
      await query`select 1 from warning_subscription where endpoint in (${`${PREFIX}gone-410`}, ${`${PREFIX}lost-404`})`,
    ).toEqual([]);
    expect(
      await query`select hazard, date, level from warning_sent where regency_code = '32.01' order by hazard, date`,
    ).toEqual([
      { hazard: "BNJ", date: "2026-11-28", level: 3 },
      { hazard: "LSR", date: "2026-11-27", level: 1 },
      { hazard: "LSR", date: "2026-11-28", level: 2 },
    ]);
    const request = handed.find((one) => one.url === `${PREFIX}all`) as Request;
    expect(request.headers.get("content-encoding")).toBe("aes128gcm");
    handed.length = 0;
    await sendWarnings(bindings, service);
    expect(mine()).toEqual([]);
  });

  test("the iOS app's phones go to Apple as an alert that opens Info daerah, and only while its key is set", async () => {
    await reset();
    await addApplePhone("a".repeat(60));
    await sendWarnings(bindings, service);
    expect(handed).toEqual([]);
    await run(testDatabase(), sql`delete from warning_sent`);
    const withApple = { ...bindings, settings: { ...bindings.settings, apns: { key: "k", keyId: "K", teamId: "T" } } };
    await sendWarnings(withApple, service);
    expect(handed.map((request) => request.url)).toEqual([`${APPLE}${"a".repeat(60)}`]);
    const request = handed[0] as Request;
    expect(request.headers.get("apns-push-type")).toBe("alert");
    expect(await request.json()).toEqual({
      aps: { alert: { title: "Prakiraan Awas banjir di Kab. Bogor", body: expect.any(String) }, sound: "default" },
      url: "/info?regency=32.01",
    });
  });

  test("Apple's unknown token is dropped; its other refusals, and the same words from a browser's service, are not", async () => {
    await reset();
    const withApple = { ...bindings, settings: { ...bindings.settings, apns: { key: "k", keyId: "K", teamId: "T" } } };
    const answers: Record<string, () => Response> = {
      ["1".repeat(64)]: () => Response.json({ reason: "BadDeviceToken" }, { status: 400 }),
      ["2".repeat(64)]: () => Response.json({ reason: "BadExpirationDate" }, { status: 400 }),
      ["3".repeat(64)]: () => new Response("not json", { status: 400 }),
      ["4".repeat(64)]: () => Response.json({ reason: "BadDeviceToken" }, { status: 403 }),
    };
    for (const token of Object.keys(answers)) await addApplePhone(token);
    await addPhone("browser-400", 15, 1);
    const apple = async (request: Request) => {
      handed.push(request);
      const answer = answers[request.url.slice(APPLE.length)];
      return answer ? answer() : Response.json({ reason: "BadDeviceToken" }, { status: 400 });
    };
    await sendWarnings(withApple, apple);
    const left = await query<{ endpoint: string }>`select endpoint from warning_subscription
      where endpoint like ${`${APPLE}%`} or endpoint = ${`${PREFIX}browser-400`} order by endpoint`;
    expect(left.map((row) => row.endpoint)).toEqual([
      `${APPLE}${"2".repeat(64)}`,
      `${APPLE}${"3".repeat(64)}`,
      `${APPLE}${"4".repeat(64)}`,
      `${PREFIX}browser-400`,
    ]);
  });

  test("upstream's status file raises what the outlook did not; a phone hears of a hazard once a day", async () => {
    await reset();
    await addPhone("twice", 15, 1);
    const wind =
      (...hari: number[]) =>
      async () => ({
        dibuat: "2026-11-26T05:00:00+07:00",
        kab: { "3201": { CEX: { hari } } },
      });
    // Of both triggers the phone hears the highest: the outlook's Awas flood.
    await sendWarnings(bindings, service, wind(2));
    expect(handed.map((request) => request.url)).toEqual([`${PREFIX}twice`]);
    expect(await query`select level from warning_sent where regency_code = '32.01' and hazard = 'CEX'`).toEqual([
      { level: 2 },
    ]);
    // The wind rises to Awas: a hazard it has not heard of today.
    handed.length = 0;
    await sendWarnings(bindings, service, wind(3));
    expect(mine()).toEqual([`${PREFIX}twice`]);
    // Wind again, for tomorrow: already told of wind today, so not again.
    handed.length = 0;
    await sendWarnings(bindings, service, wind(3, 3));
    expect(mine()).toEqual([]);
    expect(await query`select count(*) as n from warning_daily where regency_code = '32.01'`).toEqual([{ n: 2 }]);
    // A file that cannot be read is no trigger.
    await sendWarnings(bindings, service, async () => {
      throw new Error("bucket down");
    });
    expect(mine()).toEqual([]);
  });

  test("the message names the level, the hazard and the regency, says it is not BMKG's, and opens Info daerah", () => {
    expect(
      messageOf({ regencyCode: "32.01", regencyName: "Kab. Bogor", hazard: "BNJ", date: "2026-11-28", level: 3 }),
    ).toEqual({
      title: "Prakiraan Awas banjir di Kab. Bogor",
      body: "Sabtu, 28 November. Prakiraan Respon Bencana, bukan peringatan resmi BMKG. Buka untuk melihat yang perlu disiapkan dan nomor darurat.",
      url: "/info?regency=32.01",
    });
    // Landslide, wind and smoke have not passed their back-test: labelled as a hypothesis (KI-01).
    const slide = messageOf({
      regencyCode: "32.01",
      regencyName: "Kab. Bogor",
      hazard: "LSR",
      date: "2026-11-28",
      level: 2,
    });
    expect(slide.title).toBe("Hipotesis: Prakiraan Siaga tanah longsor di Kab. Bogor");
    expect(slide.body).toMatch(/^Sabtu, 28 November\. Hipotesis: model prakiraan ini belum lolos uji balik\./);
    for (const hazard of ["CEX", "ASP"])
      expect(messageOf({ regencyCode: "32.01", regencyName: "B", hazard, date: "2026-11-28", level: 1 }).title).toMatch(
        /^Hipotesis: /,
      );
  });

  test("nothing goes with no push keys, or with no outlook to read", async () => {
    await reset();
    await addPhone("all", 15, 1);
    const shut = testBindings({}, { clock }).bindings;
    expect(await sendWarnings(shut, service)).toBe(0);
    const db = testDatabase();
    const [kept] = await query<Record<string, string>>`select * from reference_file where name = 'forecast'`;
    await run(db, sql`delete from reference_file where name = 'forecast'`);
    try {
      expect(await sendWarnings(bindings, service)).toBe(0);
    } finally {
      await run(
        db,
        sql`insert into reference_file (name, data_date, source, body, checksum, imported_at)
          values ('forecast', ${kept?.data_date}, ${kept?.source}, ${kept?.body}, ${kept?.checksum}, ${kept?.imported_at})`,
      );
    }
    expect(mine()).toEqual([]);
  });
});

// The queue itself, of Kab. Bogor's phones alone.
const queued = () =>
  query<{ endpoint: string; tries: number; due_at: string }>`select endpoint, tries, due_at from warning_queue
    where regency_code = '32.01' order by endpoint`;
const names = async () => (await queued()).map((one) => one.endpoint.slice(PREFIX.length));
const at = (iso: string) => ({ ...bindings, clock: { now: () => Date.parse(iso) } });
const minutes = (count: number) => at(new Date(clock.now() + count * 60_000).toISOString());

describe("many phones", () => {
  const addMany = (count: number) =>
    run(
      testDatabase(),
      sql`insert into warning_subscription (endpoint, p256dh, auth, district_code, regency_code, district_name, hazards,
          threshold, created_at)
        select ${PREFIX} || 'ramai-' || lpad(i::text, 5, '0') || '-201', ${target.p256dh}, ${target.auth}, '32.01.01', '32.01',
          'Uji', 15, 1, '2026-11-26T00:00:00.000Z' from generate_series(1, ${count}) i`,
    );

  test("all are told in one go, however many processes tell them, and none twice", async () => {
    await reset();
    await addMany(1200);
    await queueWarnings(bindings);
    // Each process's push service answers a hundred together, or after a while those there are.
    const together = () => {
      const most: number[] = [];
      let waiting: (() => void)[] = [];
      const answerAll = () => {
        most.push(waiting.length);
        for (const go of waiting) go();
        waiting = [];
      };
      const send = async (request: Request) => {
        await new Promise<void>((go) => {
          waiting.push(go);
          if (waiting.length === 100) answerAll();
          else if (waiting.length === 1) setTimeout(() => waiting[0] === go && answerAll(), 1000);
        });
        return service(request);
      };
      return { most, send };
    };
    const [one, other] = [together(), together()];
    const told = await Promise.all([deliverWarnings(bindings, one.send), deliverWarnings(bindings, other.send)]);
    expect(told.reduce((sum, count) => sum + count)).toBeGreaterThanOrEqual(1200);
    expect(mine()).toHaveLength(1200);
    expect(new Set(mine()).size).toBe(1200);
    expect([Math.max(...one.most), Math.max(...other.most)]).toEqual([100, 100]);
    expect(await names()).toEqual([]);
  });

  test("a process that ends while telling leaves its phones to another, five minutes on", async () => {
    await reset();
    await addPhone("tertinggal", 15, 1);
    await queueWarnings(bindings);
    const gone = deliverWarnings(bindings, () => new Promise(() => {}));
    await vi.waitFor(async () => expect((await queued())[0]?.tries).toBe(1));
    await deliverWarnings(minutes(4.9), service);
    expect(mine()).toEqual([]);
    await deliverWarnings(minutes(5), service);
    expect(mine()).toEqual([`${PREFIX}tertinggal`]);
    void gone;
  });

  test("a process told to stop writes down who was told, and leaves the rest to another at once", async () => {
    await reset();
    await addMany(600);
    await queueWarnings(bindings);
    const stopping = new AbortController();
    await deliverWarnings(
      bindings,
      async (request) => {
        stopping.abort();
        return service(request);
      },
      stopping.signal,
    );
    const first = mine().length;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThanOrEqual(100);
    expect(await names()).toHaveLength(600 - first);
    await deliverWarnings(bindings, service, stopping.signal);
    expect(mine()).toHaveLength(first);
    await deliverWarnings(bindings, service);
    expect(mine()).toHaveLength(600);
    expect(new Set(mine()).size).toBe(600);
  });

  test("the gravest are told first", async () => {
    await reset();
    await addPhone("siaga", 2, 1);
    await addPhone("awas", 1, 1);
    await sendWarnings(bindings, service);
    expect(mine()).toEqual([`${PREFIX}awas`, `${PREFIX}siaga`]);
  });
});

describe("while many are being told", () => {
  const APNS = { key: "k", keyId: "K", teamId: "T" };

  test("a graver one queued meanwhile goes before the milder ones left", async () => {
    await reset();
    await run(
      testDatabase(),
      sql`insert into warning_subscription (endpoint, p256dh, auth, district_code, regency_code, district_name, hazards,
          threshold, created_at)
        select ${PREFIX} || 'ringan-' || n || '-201', ${target.p256dh}, ${target.auth}, '32.01.01', '32.01', 'Uji', 2, 1,
          '2026-11-26T00:00:00.000Z' from generate_series(1, 600) n`,
    );
    await addPhone("berat", 1, 1);
    await queueWarnings(bindings);
    const later = new Date(clock.now() + 3_600_000);
    await run(testDatabase(), sql`update warning_queue set due_at = ${later} where endpoint = ${`${PREFIX}berat`}`);
    let queuedNow = false;
    await deliverWarnings(bindings, async (request) => {
      if (!queuedNow) {
        queuedNow = true;
        await run(
          testDatabase(),
          sql`update warning_queue set due_at = ${new Date(clock.now())} where endpoint = ${`${PREFIX}berat`}`,
        );
      }
      return service(request);
    });
    expect(mine()).toHaveLength(601);
    expect(mine().indexOf(`${PREFIX}berat`)).toBe(500);
  });

  test("a server key that cannot sign drops nobody: Apple's phones are told, the rest wait, and it is said", async () => {
    await reset();
    await addPhone("tunggu", 15, 1);
    await addApplePhone("0c".repeat(30));
    await queueWarnings({ ...bindings, settings: { ...bindings.settings, apns: APNS } });
    const other = await vapidKeys();
    const push = {
      ...(bindings.settings.push as NonNullable<typeof bindings.settings.push>),
      publicKey: other.publicKey,
    };
    const wrong = { ...bindings, settings: { ...bindings.settings, apns: APNS, push } };
    await expect(deliverWarnings(wrong, service)).rejects.toThrow();
    expect(handed.map((request) => request.url)).toEqual([APPLE + "0c".repeat(30)]);
    expect((await queued()).map((one) => one.due_at)).toEqual([new Date(clock.now() + 300_000).toISOString()]);
  });
});

describe("a phone not told at once", () => {
  test("a passing failure is tried again, later each time, and given up after the sixth", async () => {
    await reset();
    await addPhone("sibuk-429", 15, 1);
    await addPhone("rusak-503", 15, 1);
    await addPhone("putus-599", 15, 1);
    await addPhone("salah-400", 15, 1);
    await queueWarnings(bindings);
    let at = 0;
    for (const wait of [0, 1, 5, 15, 60, 120]) {
      if (wait > 0) {
        await deliverWarnings(minutes(at + wait - 0.1), service);
        expect(mine(), `before ${wait}`).toEqual([]);
      }
      at += wait;
      await deliverWarnings(minutes(at), service);
      // What the push service says is wrong with the message itself is never sent again.
      expect(mine().sort(), `after ${wait}`).toEqual(
        ["putus-599", "rusak-503", ...(wait === 0 ? ["salah-400"] : []), "sibuk-429"].map((name) => PREFIX + name),
      );
      handed.length = 0;
    }
    expect(await names()).toEqual([]);
    expect(await query`select 1 from warning_daily where regency_code = '32.01'`).toEqual([]);
    expect(await query`select count(*) as n from warning_subscription where endpoint like ${`${PREFIX}%`}`).toEqual([
      { n: 4 },
    ]);
  });

  test("a push service that does not answer is given up in five seconds", async () => {
    await reset();
    await addPhone("diam", 15, 1);
    await queueWarnings(bindings);
    const timeout = vi.spyOn(AbortSignal, "timeout");
    try {
      await deliverWarnings(bindings, async (request) => {
        expect(request.signal.aborted).toBe(false);
        throw request.signal;
      });
      expect(timeout.mock.calls).toContainEqual([5000]);
    } finally {
      timeout.mockRestore();
    }
    expect((await queued()).map((one) => one.due_at)).toEqual([new Date(clock.now() + 60_000).toISOString()]);
  });

  test("a phone that stopped its warnings meanwhile, or whose keys are none, is passed over", async () => {
    await reset();
    await addPhone("berhenti", 15, 1);
    await addPhone("kunci", 15, 1);
    await addPhone("tetap", 15, 1);
    await run(
      testDatabase(),
      sql`update warning_subscription set p256dh = ${"A".repeat(87)} where endpoint = ${`${PREFIX}kunci`}`,
    );
    await queueWarnings(bindings);
    await run(testDatabase(), sql`delete from warning_subscription where endpoint = ${`${PREFIX}berhenti`}`);
    await deliverWarnings(bindings, service);
    expect(mine()).toEqual([`${PREFIX}tetap`]);
    expect(await names()).toEqual([]);
  });

  test("Waspada still waiting at 22.00 is told at 05.00; the higher levels at any hour", async () => {
    await reset();
    await addPhone("waspada", 2, 1);
    await addPhone("awas", 1, 1);
    await queueWarnings(bindings);
    await run(testDatabase(), sql`update warning_queue set level = 1 where endpoint = ${`${PREFIX}waspada`}`);
    await deliverWarnings(at("2026-11-26T15:00:00.000Z"), service);
    expect(mine()).toEqual([`${PREFIX}awas`]);
    await deliverWarnings(at("2026-11-26T22:00:00.000Z"), service);
    expect(mine()).toEqual([`${PREFIX}awas`, `${PREFIX}waspada`]);
  });

  test("a day that has passed is never told of, and its waiting warnings go", async () => {
    await reset();
    await addPhone("lewat", 15, 1);
    await queueWarnings(bindings);
    await deliverWarnings(at("2026-11-28T17:00:00.000Z"), service);
    expect(mine()).toEqual([]);
    expect(await names()).toEqual(["lewat"]);
    await queueWarnings(at("2026-11-28T17:00:00.000Z"));
    expect(await names()).toEqual([]);
  });

  test("waiting six hours, it is decided anew from the outlook of then, and who was told is not told again", async () => {
    await reset();
    await addPhone("sudah", 1, 1);
    await sendWarnings(bindings, service);
    await run(testDatabase(), sql`delete from warning_sent where regency_code = '32.01'`);
    await addPhone("belum", 1, 1);
    await queueWarnings(bindings);
    expect(await names()).toEqual(["belum"]);
    const [first] = await query<{
      queued_at: string;
    }>`select queued_at from warning_queue where regency_code = '32.01'`;
    await queueWarnings(minutes(359));
    expect(await query`select queued_at from warning_queue where regency_code = '32.01'`).toEqual([first]);
    await queueWarnings(minutes(360));
    expect(await query`select queued_at from warning_queue where regency_code = '32.01'`).toEqual([
      { queued_at: new Date(clock.now() + 360 * 60_000).toISOString() },
    ]);
    expect(await names()).toEqual(["belum"]);
    // The next day too, the same rise is not told twice.
    handed.length = 0;
    await run(testDatabase(), sql`delete from warning_queue`);
    await run(testDatabase(), sql`delete from warning_sent where regency_code = '32.01'`);
    await sendWarnings(at("2026-11-27T03:00:00.000Z"), service);
    const again = mine().filter((url) => url.endsWith("sudah"));
    const told = await query<{ hazard: string; date: string }>`select hazard, date from warning_daily
      where device = left(encode(sha256(convert_to(${`${PREFIX}sudah`}, 'UTF8')), 'hex'), 16) order by wib_date`;
    expect(again).toHaveLength(told.length - 1);
    expect(new Set(told.map((one) => `${one.hazard} ${one.date}`)).size).toBe(told.length);
  });

  test("a rise that goes higher while it waits is told at its new level, once", async () => {
    await reset();
    await addPhone("angin", 8, 1);
    const wind = (level: number) => async () => ({
      dibuat: "2026-11-26T05:00:00+07:00",
      kab: { "3201": { CEX: { hari: [level] } } },
    });
    await queueWarnings(bindings, wind(2));
    await queueWarnings(bindings, wind(3));
    await queueWarnings(bindings, wind(1));
    expect(await query`select level from warning_queue where regency_code = '32.01'`).toEqual([{ level: 3 }]);
    await deliverWarnings(bindings, service);
    expect(mine()).toEqual([`${PREFIX}angin`]);
    expect(await query`select level from warning_daily where regency_code = '32.01'`).toEqual([{ level: 3 }]);
  });

  test("another day of a hazard it already waits to hear of is one warning still, of the higher of the two", async () => {
    await reset();
    await addPhone("angin", 8, 1);
    const wind =
      (...hari: number[]) =>
      async () => ({ dibuat: "2026-11-26T05:00:00+07:00", kab: { "3201": { CEX: { hari } } } });
    const waiting = () => query`select date, level from warning_queue where regency_code = '32.01'`;
    await queueWarnings(bindings, wind(2));
    await queueWarnings(bindings, wind(2, 2));
    expect(await waiting()).toEqual([{ date: "2026-11-26", level: 2 }]);
    await queueWarnings(bindings, wind(2, 3));
    expect(await waiting()).toEqual([{ date: "2026-11-27", level: 3 }]);
    await deliverWarnings(bindings, service);
    await deliverWarnings(minutes(5), service);
    expect(mine()).toEqual([`${PREFIX}angin`]);
    expect(await names()).toEqual([]);
  });
});

describe("the desk's pause", () => {
  test("an officer pauses: the next run sends nothing; resumed, it sends", async () => {
    await reset();
    await addPhone("all", 15, 1);
    const before = await desk().call("GET", "/desk/warnings");
    expect(warningControlSchema.parse(before.json)).toMatchObject({ open: true, phones: expect.any(Number) });
    const paused = await desk().call("POST", "/desk/warnings", { paused: true });
    expect(paused.status).toBe(200);
    expect(paused.json).toMatchObject({
      paused: true,
      by: "Pusdalops BNPB, Petugas Uji",
      at: "2026-11-26T03:00:00.000Z",
    });
    try {
      expect(await sendWarnings(bindings, service)).toBe(0);
      expect((await desk().call("GET", "/desk/warnings")).json).toMatchObject({ paused: true });
    } finally {
      expect((await desk().call("POST", "/desk/warnings", { paused: false })).json).toMatchObject({ paused: false });
    }
    await sendWarnings(bindings, service);
    expect(mine()).toEqual([`${PREFIX}all`]);
  });

  test("what is still waiting stops at once, and goes at the next run while the pause lasts", async () => {
    await reset();
    await run(
      testDatabase(),
      sql`insert into warning_subscription (endpoint, p256dh, auth, district_code, regency_code, district_name, hazards,
          threshold, created_at)
        select ${PREFIX} || 'jeda-' || i || '-201', ${target.p256dh}, ${target.auth}, '32.01.01', '32.01', 'Uji', 15, 1,
          '2026-11-26T00:00:00.000Z' from generate_series(1, 600) i`,
    );
    await queueWarnings(bindings);
    let asked: Promise<unknown> | null = null;
    try {
      await deliverWarnings(bindings, async (request) => {
        asked ??= desk().call("POST", "/desk/warnings", { paused: true });
        await asked;
        return service(request);
      });
      // The batch in hand is told; the rest is not.
      expect(mine()).toHaveLength(500);
      expect(await names()).toHaveLength(100);
      await deliverWarnings(bindings, service);
      expect(mine()).toHaveLength(500);
      await queueWarnings(bindings);
      expect(await names()).toEqual([]);
    } finally {
      await desk().call("POST", "/desk/warnings", { paused: false });
    }
    // Resumed, the outlook decides anew: only the phones not told yet hear of it.
    await sendWarnings(bindings, service);
    expect(new Set(mine()).size).toBe(600);
    expect(mine()).toHaveLength(600);
  });

  test("a regional officer may not, and with no push keys the desk says warnings are shut", async () => {
    expect((await regional().call("GET", "/desk/warnings")).status).toBe(403);
    expect((await regional().call("POST", "/desk/warnings", { paused: true })).status).toBe(403);
    const shut = browser((request) =>
      api.app.fetch(request, { ...testBindings({}, { clock }).bindings, db: testDatabase() }),
    );
    shut.cookies.set("seeded_session", (SEEDED_SESSIONS[2] as { token: string }).token);
    expect((await shut.call("GET", "/desk/warnings")).json).toMatchObject({ open: false });
  });
});
