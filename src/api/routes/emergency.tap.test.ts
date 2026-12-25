import { describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import { deskEmergenciesSchema, deskQueueSchema, deskReportSchema } from "../../contract/desk";
import { trackingSchema } from "../../contract/tracking";
import { localClock } from "../../domain/eventTime";
import { LIMITS, windowStart } from "../../domain/limits";
import { PRIVACY } from "../../domain/privacy";
import { addressBucket } from "../../platform/address";
import { hmacKey } from "../../platform/keys";
import {
  browser,
  freshNumber,
  manualClock,
  overtaken,
  query,
  racing,
  testBindings,
  testDatabase,
} from "../../testing/api";
import { exifDateTime } from "../../testing/jpegs";
import { cameraJpeg } from "../../testing/photoBase";
import { startDraft } from "../../testing/walk";
import { api } from "../app";
import type { ApiBindings } from "../context";

vi.setConfig({ testTimeout: 90_000 });

const clock = manualClock("2026-11-24T03:00:00.000Z");
const { bindings } = testBindings({}, { clock });
const fetchWith =
  (extra: Partial<ApiBindings> = {}) =>
  (request: Request) =>
    api.app.fetch(request, { ...bindings, ...extra, db: testDatabase() } satisfies ApiBindings);
const fetchApi = fetchWith();

const consentBody = (number?: string) => ({
  role: "citizen",
  name: "Uji Satu",
  ...(number === undefined ? {} : { number }),
  privacyVersion: PRIVACY.version,
  agree: true,
});

type Phone = ReturnType<typeof browser>;
const signedIn = (index: number): Phone => {
  const phone = browser(fetchApi);
  phone.cookies.set("seeded_session", (SEEDED_SESSIONS[index] as { token: string }).token);
  return phone;
};
const desk = () => signedIn(2);
// Desa Cot Seumiyong, Aceh Utara, inside its seed outline.
const HERE = { lat: 5.14705, lon: 97.0482, accuracyM: 12 };

const emergencies = async (phone = desk()) =>
  deskEmergenciesSchema.parse((await phone.call("GET", "/desk/emergencies")).json).emergencies;
// A phone whose owner has agreed before, on its own network or on the one given.
const boundPhone = async (address?: string) => {
  const phone = browser(fetchApi, address);
  await startDraft(phone, freshNumber().typed);
  return phone;
};
const tap = (phone: Phone, point: object = HERE) => phone.call("POST", "/emergencies", point);
// The same phone, its requests going to this database: what another request does between its reads and
// writes is the test's.
const sameOn = (phone: Phone, db: ApiBindings["db"]): Phone => {
  const twin = browser((request) => api.app.fetch(request, { ...bindings, db } satisfies ApiBindings), phone.address);
  for (const [name, value] of phone.cookies) twin.cookies.set(name, value);
  return twin;
};
const oneTapCount = async (phone: Phone) => {
  const key = await hmacKey(bindings.settings.keyHmacSecret, "address", addressBucket(phone.address) as string);
  return query`select count from rate_counter where limit_id = 'address.oneTap' and subject_key = ${key}`;
};
const keptPhoto = (index: number, bytes: Uint8Array) => {
  const form = new FormData();
  form.set("photo", new File([new Uint8Array(bytes)], "foto.jpg", { type: "image/jpeg" }));
  form.set("index", String(index));
  return form;
};

describe("one tap", () => {
  test("a number removed from the phone and added again waits for its last tap as before, and the tap is off the phone", async () => {
    const phone = browser(fetchApi);
    const number = freshNumber().typed;
    await startDraft(phone, number);
    expect((await tap(phone)).status).toBe(201);
    const known = (await phone.call("GET", "/me")).json as { knownReporters: { profileId: string }[] };
    await phone.call("DELETE", `/me/profiles/${known.knownReporters[0]?.profileId}`, { confirm: true });
    await startDraft(phone, number);
    expect((await phone.call("GET", "/me")).json).toMatchObject({ reports: [] });
    expect((await phone.call("GET", "/emergencies/start")).json).toMatchObject({ contact: { level: "national" } });
    const again = await tap(phone);
    expect([again.status, again.error.error.code]).toEqual([429, "limit.oneTap.device"]);
  });

  test("a kept report goes under the number it was made with alone, and waits while that is not on the phone", async () => {
    const phone = browser(fetchApi);
    const number = freshNumber().typed;
    await startDraft(phone, number, "Uji Lama");
    const me = async () =>
      (await phone.call("GET", "/me")).json as {
        knownReporters: { profileId: string; sender: string; name: string }[];
      };
    const [own] = (await me()).knownReporters;
    const { sender } = (await phone.call("GET", "/emergencies/start")).json as { sender: string };
    expect(own).toMatchObject({ name: "Uji Lama", sender });
    const kept = { ...HERE, clientId: crypto.randomUUID(), takenAtMs: clock.now(), sentAtMs: clock.now(), sender };
    await phone.call("DELETE", `/me/profiles/${own?.profileId}`, { confirm: true });
    // Nobody known, then somebody else: it goes under neither.
    for (const _known of ["nobody", "another"]) {
      const waits = await tap(phone, kept);
      expect([waits.status, waits.error.error]).toMatchObject([
        404,
        { code: "emergency.noSender", copyKey: "emergency.kept.noSender" },
      ]);
      await startDraft(phone, freshNumber().typed, "Orang Lain");
    }
    // Its number entered again, another one used after it.
    await startDraft(phone, number, "Uji Lama");
    clock.advance(60_000);
    await startDraft(phone, freshNumber().typed, "Orang Lain");
    expect((await me()).knownReporters[0]?.name).toBe("Orang Lain");
    const sent = await tap(phone, kept);
    expect(sent.status, JSON.stringify(sent.json)).toBe(201);
    const { ticketNumber } = sent.json as { ticketNumber: string };
    expect(
      await query`select v.reporter_name from report_version v join report r on r.id = v.report_id
        where r.ticket_number = ${ticketNumber}`,
    ).toEqual([{ reporter_name: "Uji Lama" }]);
    expect((await tap(phone, kept)).json).toMatchObject({ ticketNumber });
  });

  test("sends the phone's point under the reporter known there, with nothing else told", async () => {
    const phone = await boundPhone();
    const start = await phone.call("GET", "/emergencies/start");
    expect(start.json).toMatchObject({ name: "Uji Satu", contact: { level: "national" } });
    const sent = await tap(phone);
    expect(sent.status, JSON.stringify(sent.json)).toBe(201);
    const body = sent.json as { ticketNumber: string; trackingToken: string; contact: { level: string } };
    expect(body.contact.level).not.toBe("national");
    // Laporan saya says it was a one tap emergency.
    const mine = (await phone.call("GET", "/me")).json as { reports: { ticketNumber: string; emergency: unknown }[] };
    expect(mine.reports.find((one) => one.ticketNumber === body.ticketNumber)?.emergency).toBe("oneTap");
    expect((await emergencies())[0]).toMatchObject({
      ticketNumber: body.ticketNumber,
      kind: "oneTap",
      victims: "unknown",
      hazardType: "other",
      villageName: "Cot Seumiyong",
    });
    const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${body.ticketNumber}`)).json);
    expect(report).toMatchObject({
      hazardSubtype: "unknown",
      emergency: { kind: "oneTap" },
      assignment: { area: "11.08" },
      triage: { tier: "darurat", reasons: ["lifeAtRisk", "gps", "modelOff"] },
    });
    const place = report.groups.flatMap((group) => group.rows).find((row) => row.fieldId === "place");
    expect(place).toMatchObject({ origin: "system", value: { precision: "gpsPoint", point: { accuracyM: 12 } } });
    const tracked = await browser(fetchApi).call("POST", "/tracking", { token: body.trackingToken });
    expect(trackingSchema.parse(tracked.json).hazardSubtype).toBeNull();
    // The next time, the place of the last report says who to call before the phone is read.
    expect((await phone.call("GET", "/emergencies/start")).json).toMatchObject({ contact: body.contact });
    // The conversation that was open is still there.
    const me = (await phone.call("GET", "/me")).json as { knownReporters: { openDraft: object | null }[] };
    expect(me.knownReporters[0]?.openDraft).not.toBeNull();
  });

  test("made with no signal: its kind and victims kept, its saved time a note only, and its id sends it once", async () => {
    const phone = await boundPhone();
    const clientId = crypto.randomUUID();
    const takenAtMs = clock.now() - 90 * 60_000;
    const offline = { ...HERE, hazardType: "flood", victims: "yes", takenAtMs, sentAtMs: clock.now(), clientId };
    const sent = await tap(phone, offline);
    expect(sent.status, JSON.stringify(sent.json)).toBe(201);
    const body = sent.json as { ticketNumber: string; trackingToken: string };
    // Within 2 hours it still rings, marked as from offline.
    expect((await emergencies()).find((one) => one.ticketNumber === body.ticketNumber)).toMatchObject({
      kind: "oneTap",
      victims: "yes",
      hazardType: "flood",
    });
    const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${body.ticketNumber}`)).json);
    // The event is placed when it reached the desk; the phone's time is a note (LR-09).
    expect(report.eventTime).toMatchObject({ kind: "dateTime", localTime: localClock(clock.now(), "WIB") });
    expect(report.offline).toEqual({
      savedAt: { utc: new Date(takenAtMs).toISOString(), zone: "WIB" },
      late: false,
    });
    // The answer was lost and it is sent again: the same ticket, no second report.
    const again = await tap(phone, offline);
    expect([again.status, (again.json as { ticketNumber: string }).ticketNumber]).toEqual([201, body.ticketNumber]);
    expect((again.json as { trackingToken: string }).trackingToken).toBe(body.trackingToken);
    expect(await query`select count(*) as n from offline_send where client_id = ${clientId}`).toEqual([{ n: 1 }]);
  });

  test("a kept report sent twice at once is one report, one alarm and one count, and both copies get its ticket", async () => {
    const phone = await boundPhone();
    const takenAtMs = clock.now() - 60_000;
    const kept = { ...HERE, victims: "yes", takenAtMs, sentAtMs: clock.now(), clientId: crypto.randomUUID() };
    // The other copy (the home sending it while the one-tap page does) lands just before this one writes.
    let other: Awaited<ReturnType<typeof tap>> | undefined;
    const raced = racing(async (texts) => {
      if (other === undefined && texts.some((text) => text.includes("insert into offline_send")))
        other = await tap(phone, kept);
      return "pass";
    });
    const sent = await tap(sameOn(phone, raced), kept);
    expect([sent.status, other?.status], JSON.stringify(sent.json)).toEqual([201, 201]);
    expect(sent.json).toEqual(other?.json);
    const { ticketNumber } = sent.json as { ticketNumber: string };
    expect(
      await query`select count(*) as n from report
        where number_key = (select number_key from report where ticket_number = ${ticketNumber})`,
    ).toEqual([{ n: 1 }]);
    expect((await emergencies()).filter((one) => one.ticketNumber === ticketNumber)).toHaveLength(1);
    expect(await oneTapCount(phone)).toEqual([{ count: 1 }]);
    // Another report kept on this phone is a tap of its own, refused within the 30 minutes.
    const another = await tap(phone, { ...kept, clientId: crypto.randomUUID() });
    expect(another.error.error.code).toBe("limit.oneTap.device");
  });

  test("a kept report's id that another reporter's report holds is refused for good before any count, telling nothing of it", async () => {
    const typed = freshNumber().typed;
    const phone = browser(fetchApi);
    await startDraft(phone, typed);
    const kept = { ...HERE, takenAtMs: clock.now() - 60_000, sentAtMs: clock.now(), clientId: crypto.randomUUID() };
    const sent = await tap(phone, kept);
    expect(sent.status).toBe(201);
    const { ticketNumber, trackingToken } = sent.json as { ticketNumber: string; trackingToken: string };
    // Another number, and the same number on another phone.
    const elsewhere = browser(fetchApi);
    await startDraft(elsewhere, typed);
    for (const other of [await boundPhone(), elsewhere]) {
      const answer = await tap(other, kept);
      // A final refusal, which the phone's queue drops instead of sending it again.
      expect([answer.status, answer.error.error?.code]).toEqual([409, "report.notFound"]);
      expect(JSON.stringify(answer.json)).not.toContain(trackingToken);
      expect(JSON.stringify(answer.json)).not.toContain(ticketNumber);
      // Nothing was counted: the address keeps its one taps, and the phone's own tap goes.
      expect(await oneTapCount(other)).toEqual([]);
      expect((await tap(other)).status).toBe(201);
    }
    expect(await query`select count(*) as n from offline_send where client_id = ${kept.clientId}`).toEqual([{ n: 1 }]);
  });

  test("a copy that lands while the other reads the limits gets its ticket, and the report counts once", async () => {
    const phone = await boundPhone();
    const kept = { ...HERE, takenAtMs: clock.now() - 60_000, sentAtMs: clock.now(), clientId: crypto.randomUUID() };
    let other: Awaited<ReturnType<typeof tap>> | undefined;
    const raced = racing(
      async () => "pass",
      async (text) => {
        if (other === undefined && text.includes("select max(sent_at)")) other = await tap(phone, kept);
      },
    );
    const sent = await tap(sameOn(phone, raced), kept);
    expect([sent.status, sent.json]).toEqual([201, other?.json]);
    expect(await oneTapCount(phone)).toEqual([{ count: 1 }]);
  });

  test("a kept photo sent twice at once is kept once, and both copies are told so", async () => {
    const phone = await boundPhone();
    const clientId = crypto.randomUUID();
    const savedAt = clock.now() - 5 * 60_000;
    expect((await tap(phone, { ...HERE, takenAtMs: savedAt, sentAtMs: clock.now(), clientId })).status).toBe(201);
    const jpeg = cameraJpeg({ make: "Uji", model: "Kamera", dateTime: exifDateTime(savedAt - 60_000, 420) });
    const path = `/emergencies/${clientId}/photos`;
    let other: Awaited<ReturnType<Phone["upload"]>> | undefined;
    const raced = racing(
      async () => "pass",
      async (text) => {
        if (other === undefined && text.includes("insert into draft_photo"))
          other = await phone.upload(path, keptPhoto(0, jpeg));
      },
    );
    const sent = await sameOn(phone, raced).upload(path, keptPhoto(0, jpeg));
    expect([sent.status, sent.json, other?.status, other?.json]).toEqual([201, { photos: 1 }, 201, { photos: 1 }]);
    expect(
      await query`select count(*) as n from draft_photo d join report r on r.draft_id = d.draft_id
        join offline_send o on o.ticket_number = r.ticket_number where o.client_id = ${clientId}`,
    ).toEqual([{ n: 1 }]);
  });

  test("its camera photos follow it, checked against when the phone saved it, at most 3, each kept once", async () => {
    clock.advance(31 * 60_000);
    const phone = await boundPhone();
    const clientId = crypto.randomUUID();
    const savedAt = clock.now() - 40 * 60_000;
    const sent = await tap(phone, { ...HERE, victims: "no", takenAtMs: savedAt, sentAtMs: clock.now(), clientId });
    const ticket = (sent.json as { ticketNumber: string }).ticketNumber;
    const jpeg = (takenMs: number) =>
      cameraJpeg({ make: "Uji", model: "Kamera", dateTime: exifDateTime(takenMs, 420) });
    const photo = (
      index: number,
      bytes: Uint8Array,
      extra: Record<string, string> = {},
      from = phone,
      id = clientId,
    ) => {
      const form = new FormData();
      form.set("photo", new File([new Uint8Array(bytes)], "foto.jpg", { type: "image/jpeg" }));
      form.set("index", String(index));
      for (const [name, value] of Object.entries(extra)) form.set(name, value);
      return from.upload(`/emergencies/${id}/photos`, form);
    };
    // Taken a minute before the save, forty minutes ago, with the phone's GPS read then: kept.
    const gps = { lat: "5.14705", lon: "97.0482", accuracy: "15", readAt: String(savedAt - 60_000), offset: "420" };
    const first = await photo(0, jpeg(savedAt - 60_000), gps);
    expect([first.status, first.json]).toEqual([201, { photos: 1 }]);
    // Sent again after a lost answer: kept once.
    expect((await photo(0, jpeg(savedAt - 60_000))).json).toEqual({ photos: 1 });
    // Taken 10 minutes before the save, or cut short: refused, and the report stays as it is.
    expect((await photo(1, jpeg(savedAt - 10 * 60_000))).error.fields[0]?.copyKey).toBe("fieldError.photo.notFresh");
    const whole = jpeg(savedAt);
    expect((await photo(1, whole.subarray(0, whole.length - 4000))).error.fields[0]?.copyKey).toBe(
      "fieldError.photo.broken",
    );
    expect((await photo(1, jpeg(savedAt + 60_000))).json).toEqual({ photos: 2 });
    expect((await photo(2, jpeg(savedAt))).json).toEqual({ photos: 3 });
    expect((await photo(3, jpeg(savedAt))).status).toBe(400);
    const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json);
    expect(report.photos.map((one) => one.badge).sort()).toEqual(["deviceGps", "none", "none"]);
    // A photo the report got some other way still counts toward the 3.
    await query`update draft_photo set id = md5(random()::text)
      where draft_id = (select draft_id from report where ticket_number = ${ticket})`;
    expect((await photo(0, jpeg(savedAt))).error.fields[0]?.copyKey).toBe("fieldError.photo.tooMany");
    // Another phone, a phone nobody agreed on, or an id never sent: no such report.
    expect((await photo(0, jpeg(savedAt), {}, await boundPhone())).status).toBe(404);
    expect((await photo(0, jpeg(savedAt), {}, signedIn(1))).status).toBe(404);
    expect((await photo(0, jpeg(savedAt), {}, phone, crypto.randomUUID())).status).toBe(404);
    // One sent at once has no save time: its photo is checked against now.
    const live = await boundPhone();
    const liveId = crypto.randomUUID();
    expect((await tap(live, { ...HERE, clientId: liveId })).status).toBe(201);
    expect((await photo(0, jpeg(clock.now() - 60_000), {}, live, liveId)).json).toEqual({ photos: 1 });
    const key = await hmacKey(bindings.settings.keyHmacSecret, "address", addressBucket(phone.address) as string);
    const window = new Date(windowStart("clockHour", clock.now())).toISOString();
    const most = LIMITS["address.messages"].max;
    await query`insert into rate_counter (limit_id, subject_key, window_start, count) values ('address.messages', ${key}, ${window}, ${most})
      on conflict (limit_id, subject_key, window_start) do update set count = ${most}`;
    expect((await photo(0, jpeg(savedAt))).error.error.code).toBe("limit.address.messages");
  });

  test("photos of a report whose save time is not believed are checked against that time all the same", async () => {
    const phone = await boundPhone();
    const clientId = crypto.randomUUID();
    const savedAt = clock.now() - 15 * 24 * 3_600_000;
    expect((await tap(phone, { ...HERE, takenAtMs: savedAt, sentAtMs: clock.now(), clientId })).status).toBe(201);
    const photo = async (index: number, takenMs: number, told: Record<string, string> = {}) => {
      const jpeg = cameraJpeg({ make: "Uji", model: "Kamera", dateTime: exifDateTime(takenMs, 420) });
      const form = keptPhoto(index, jpeg);
      for (const [name, value] of Object.entries(told)) form.set(name, value);
      return phone.upload(`/emergencies/${clientId}/photos`, form);
    };
    const saved = { savedAt: String(savedAt) };
    expect((await photo(0, savedAt - 60_000, saved)).json).toEqual({ photos: 1 });
    // Taken long before the save, or by a phone that tells no save time: refused as before.
    for (const refused of [await photo(1, savedAt - 10 * 60_000, saved), await photo(1, savedAt)])
      expect(refused.error.fields[0]?.copyKey).toBe("fieldError.photo.notFresh");
    expect((await photo(1, savedAt, { savedAt: "" })).status).toBe(422);
  });

  test("a kept photo opens on the desk, one stored before under the old kind of id too, and it is never kept twice", async () => {
    const phone = await boundPhone();
    // This id's fingerprint has no version digits of its own, as most have not.
    const clientId = "30cfeefa-90e2-4b24-b180-6115e2236b38";
    const before = "5856a01d-9ace-2198-019e-f98064e4ccae";
    const savedAt = clock.now() - 5 * 60_000;
    const sent = await tap(phone, { ...HERE, takenAtMs: savedAt, sentAtMs: clock.now(), clientId });
    const ticket = (sent.json as { ticketNumber: string }).ticketNumber;
    const jpeg = cameraJpeg({ make: "Uji", model: "Kamera", dateTime: exifDateTime(savedAt, 420) });
    const path = `/emergencies/${clientId}/photos`;
    const shown = async () => {
      const { photos } = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json);
      return photos.map((one) => one.photoId);
    };
    expect((await phone.upload(path, keptPhoto(0, jpeg))).json).toEqual({ photos: 1 });
    expect(await shown()).toEqual(["5856a01d-9ace-8198-819e-f98064e4ccae"]);
    expect((await desk().file("/desk/photos/5856a01d-9ace-8198-819e-f98064e4ccae")).status).toBe(200);
    // Stored before the ids were proper ones: it opens, and the phone sending it once more adds no copy.
    await query`update draft_photo set id = ${before} where id = '5856a01d-9ace-8198-819e-f98064e4ccae'`;
    expect((await desk().file(`/desk/photos/${before}`)).status).toBe(200);
    expect((await phone.upload(path, keptPhoto(0, jpeg))).json).toEqual({ photos: 1 });
    expect(await shown()).toEqual([before]);
    expect((await desk().call("GET", "/desk/photos/nothing")).status).toBe(400);
  });

  test("its photos are messages of its number; one sent again after a lost answer counts nothing", async () => {
    const phone = await boundPhone();
    const clientId = crypto.randomUUID();
    const savedAt = clock.now() - 5 * 60_000;
    const sent = await tap(phone, { ...HERE, takenAtMs: savedAt, sentAtMs: clock.now(), clientId });
    const [owner] = await query<{ number_key: string; owner_slot: string }>`
      select number_key, owner_slot from report where ticket_number = ${(sent.json as { ticketNumber: string }).ticketNumber}`;
    const subject = await hmacKey(
      bindings.settings.keyHmacSecret,
      "subject",
      `${owner?.number_key}:${owner?.owner_slot}`,
    );
    const jpeg = cameraJpeg({ make: "Uji", model: "Kamera", dateTime: exifDateTime(savedAt, 420) });
    const path = `/emergencies/${clientId}/photos`;
    expect((await phone.upload(path, keptPhoto(0, jpeg))).json).toEqual({ photos: 1 });
    const most = LIMITS["message.minute"].max;
    await query`insert into rate_counter (limit_id, subject_key, window_start, count)
      values ('message.minute', ${subject}, ${new Date(windowStart("minute", clock.now()))}, ${most})
      on conflict (limit_id, subject_key, window_start) do update set count = ${most}`;
    // The phone sends a report's kept photos again from the first on each try, so one already kept is no new message.
    expect((await phone.upload(path, keptPhoto(0, jpeg))).json).toEqual({ photos: 1 });
    const refused = await phone.upload(path, keptPhoto(1, jpeg));
    expect([refused.status, refused.error.error.code]).toEqual([429, "limit.message.minute"]);
  });

  test("a photo the store could not take counts as no message, however often the phone tries", async () => {
    const phone = await boundPhone();
    const clientId = crypto.randomUUID();
    const savedAt = clock.now() - 5 * 60_000;
    await tap(phone, { ...HERE, takenAtMs: savedAt, sentAtMs: clock.now(), clientId });
    const jpeg = cameraJpeg({ make: "Uji", model: "Kamera", dateTime: exifDateTime(savedAt, 420) });
    const path = `/emergencies/${clientId}/photos`;
    const counts = async () =>
      (
        await query`select sum(count) as sum from rate_counter where limit_id ~ '^(message|device.message|address.message)'`
      )[0];
    const before = await counts();
    const away = { put: async () => Promise.reject(new Error("S3 503")) } as unknown as ApiBindings["photos"];
    const down = browser(fetchWith({ photos: away }), phone.address);
    for (const [name, value] of phone.cookies) down.cookies.set(name, value);
    for (let one = 0; one < 3; one++) expect((await down.upload(path, keptPhoto(0, jpeg))).status).toBe(503);
    expect(await counts()).toEqual(before);
    expect((await phone.upload(path, keptPhoto(0, jpeg))).json).toEqual({ photos: 1 });
    expect(await counts()).not.toEqual(before);
  });

  test("sent more than 2 hours after it was saved, by the phone's clock: marked late, and it does not ring", async () => {
    clock.advance(31 * 60_000);
    const phone = await boundPhone();
    // The phone's clock runs an hour slow; only the gap between its two times counts.
    const sentAtMs = clock.now() - 60 * 60_000;
    const late = await tap(phone, {
      ...HERE,
      victims: "yes",
      takenAtMs: sentAtMs - 2 * 3_600_000 - 1,
      sentAtMs,
      clientId: crypto.randomUUID(),
    });
    const ticket = (late.json as { ticketNumber: string }).ticketNumber;
    expect((await emergencies()).some((one) => one.ticketNumber === ticket)).toBe(false);
    const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json);
    expect(report.offline).toMatchObject({ late: true });
    expect(report.emergency).toMatchObject({ kind: "oneTap" });
  });

  test("one sent late never keeps an emergency now from going, that hour or that day; another late one waits for it", async () => {
    const phone = await boundPhone();
    const kept = (hours: number) => ({
      ...HERE,
      takenAtMs: clock.now() - hours * 3_600_000,
      sentAtMs: clock.now(),
      clientId: crypto.randomUUID(),
    });
    // As many late ones as a day takes, each waiting for the one before it.
    for (const hours of [3, 4, 5]) {
      clock.advance(31 * 60_000);
      expect((await tap(phone, kept(hours))).status).toBe(201);
      expect((await tap(phone, kept(hours))).error.error.code).toBe("limit.oneTap.device");
    }
    const now = await tap(phone, { ...HERE, clientId: crypto.randomUUID() });
    expect(now.status, JSON.stringify(now.json)).toBe(201);
    const { ticketNumber } = now.json as { ticketNumber: string };
    expect((await emergencies()).some((one) => one.ticketNumber === ticketNumber)).toBe(true);
    // A tap now holds back the next one, as ever.
    expect((await tap(phone)).error.error.code).toBe("limit.oneTap.device");
    clock.advance(31 * 60_000);
    expect((await tap(phone, kept(6))).error.error.code).toBe("limit.oneTap.number");
    expect((await tap(phone)).status).toBe(201);
  });

  test("one kept for days by a clock some minutes ahead does not ring, and holds back no tap now", async () => {
    clock.advance(31 * 60_000);
    const phone = await boundPhone();
    const sentAtMs = clock.now() + 6 * 60_000;
    const kept = { takenAtMs: sentAtMs - 3 * 86_400_000, sentAtMs, clientId: crypto.randomUUID() };
    const sent = await tap(phone, { ...HERE, ...kept });
    const { ticketNumber } = sent.json as { ticketNumber: string };
    expect((await emergencies()).some((one) => one.ticketNumber === ticketNumber)).toBe(false);
    expect((await tap(phone, { ...HERE, clientId: crypto.randomUUID() })).status).toBe(201);
  });

  test("one kept on the phone for over 14 days reaches the desk and does not ring", async () => {
    clock.advance(31 * 60_000);
    const kept = { takenAtMs: clock.now() - 15 * 86_400_000, sentAtMs: clock.now(), clientId: crypto.randomUUID() };
    const sent = await tap(await boundPhone(), { ...HERE, victims: "yes", ...kept });
    const ticket = (sent.json as { ticketNumber: string }).ticketNumber;
    expect((await emergencies()).some((one) => one.ticketNumber === ticket)).toBe(false);
    const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json);
    expect(report.offline).toEqual({ savedAt: null, late: true });
  });

  test("a phone time that cannot be believed is no note and keeps the alarm; one sent at once is no kept report", async () => {
    clock.advance(31 * 60_000);
    const phone = await boundPhone();
    // Its clock runs 15 days behind: the report was kept for a minute.
    const takenAtMs = clock.now() - 15 * 86_400_000;
    const sent = await tap(phone, {
      ...HERE,
      takenAtMs,
      sentAtMs: takenAtMs + 60_000,
      clientId: crypto.randomUUID(),
    });
    const ticket = (sent.json as { ticketNumber: string }).ticketNumber;
    const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json);
    expect(report.eventTime).toMatchObject({ localTime: localClock(clock.now(), "WIB") });
    expect(report.offline).toEqual({ savedAt: null, late: false });
    expect((await emergencies()).some((one) => one.ticketNumber === ticket)).toBe(true);
    clock.advance(31 * 60_000);
    const live = await tap(phone, { ...HERE, clientId: crypto.randomUUID() });
    const liveReport = (
      await desk().call("GET", `/desk/reports/${(live.json as { ticketNumber: string }).ticketNumber}`)
    ).json as { offline: unknown };
    expect(liveReport.offline).toBeNull();
    expect((await tap(phone, { ...HERE, hazardType: "other" })).status).toBe(400);
  });

  test("one made a minute ago by its page's own measure rings, though the phone's clock was put right since", async () => {
    const phone = await boundPhone();
    const takenAtMs = clock.now() - 300 * 86_400_000;
    const kept = { takenAtMs, sentAtMs: clock.now(), ageMs: 60_000, clientId: crypto.randomUUID() };
    const sent = await tap(phone, { ...HERE, ...kept });
    const ticket = (sent.json as { ticketNumber: string }).ticketNumber;
    expect((await emergencies()).some((one) => one.ticketNumber === ticket)).toBe(true);
    const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json);
    expect(report.offline).toEqual({ savedAt: null, late: false });
  });

  test("one a phone kept while its clock was behind has no time saved, and is late by that clock or its page's measure", async () => {
    const HOUR = 3_600_000;
    for (const [behindMs, ageMs, late] of [
      // The clock is as wrong as it was: the report waited 5 hours by it.
      [72 * HOUR, undefined, true],
      // Put right since, only the page that made it can tell.
      [0, undefined, false],
      [0, 2 * HOUR + 1, true],
    ] as const) {
      const sentAtMs = clock.now() - behindMs;
      const kept = { takenAtMs: clock.now() - 77 * HOUR, sentAtMs, clockBehind: true, ageMs };
      const sent = await tap(await boundPhone(), { ...HERE, ...kept, clientId: crypto.randomUUID() });
      const ticket = (sent.json as { ticketNumber: string }).ticketNumber;
      expect((await emergencies()).some((one) => one.ticketNumber === ticket)).toBe(!late);
      const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json);
      expect(report.offline).toEqual({ savedAt: null, late });
    }
  });

  test("one of no known time rings and holds back no tap now, that hour or that day; another such one waits for it", async () => {
    const phone = await boundPhone();
    const kept = () => ({
      ...HERE,
      takenAtMs: clock.now() - 72 * 3_600_000,
      sentAtMs: clock.now(),
      clockBehind: true,
      clientId: crypto.randomUUID(),
    });
    for (let n = 0; n < 3; n += 1) {
      clock.advance(31 * 60_000);
      const sent = await tap(phone, kept());
      const { ticketNumber } = sent.json as { ticketNumber: string };
      expect((await emergencies()).some((one) => one.ticketNumber === ticketNumber)).toBe(true);
      expect((await tap(phone, kept())).error.error.code).toBe("limit.oneTap.device");
    }
    const now = await tap(phone, { ...HERE, clientId: crypto.randomUUID() });
    expect(now.status, JSON.stringify(now.json)).toBe(201);
    // One whose time is known, a tap now or one just kept, holds back the next as ever.
    const known = { ...HERE, takenAtMs: clock.now(), sentAtMs: clock.now(), clientId: crypto.randomUUID() };
    expect((await tap(phone, known)).error.error.code).toBe("limit.oneTap.device");
    clock.advance(31 * 60_000);
    expect((await tap(phone, kept())).error.error.code).toBe("limit.oneTap.number");
    expect((await tap(phone, { ...known, takenAtMs: clock.now(), sentAtMs: clock.now() })).status).toBe(201);
    expect((await tap(phone)).error.error.code).toBe("limit.oneTap.device");
  });

  test("one made minutes ago on a page in view all along rings, though the phone's clock was hours behind", async () => {
    const phone = await boundPhone();
    const kept = { takenAtMs: clock.now() - 3 * 3_600_000, sentAtMs: clock.now(), ageMs: 300_000, wasInView: true };
    const sent = await tap(phone, { ...HERE, ...kept, clientId: crypto.randomUUID() });
    const ticket = (sent.json as { ticketNumber: string }).ticketNumber;
    expect((await emergencies()).some((one) => one.ticketNumber === ticket)).toBe(true);
    const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json);
    expect(report.offline).toEqual({ savedAt: null, late: false });
  });

  test("one kept by a page that slept for hours is late for all that page measured, and holds back no tap now", async () => {
    const phone = await boundPhone();
    const takenAtMs = clock.now() - 5 * 3_600_000;
    const kept = { takenAtMs, sentAtMs: clock.now(), ageMs: 1153, clientId: crypto.randomUUID() };
    const sent = await tap(phone, { ...HERE, ...kept });
    const ticket = (sent.json as { ticketNumber: string }).ticketNumber;
    expect((await emergencies()).some((one) => one.ticketNumber === ticket)).toBe(false);
    const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json);
    expect(report.offline).toMatchObject({ savedAt: { utc: new Date(takenAtMs).toISOString() }, late: true });
    expect((await tap(phone, { ...HERE, clientId: crypto.randomUUID() })).status).toBe(201);
  });

  test("opens again after 30 minutes, named in the refusal; two at once send one", async () => {
    const phone = await boundPhone();
    const both = await Promise.all([tap(phone), tap(phone)]);
    expect(both.map((one) => one.status).sort()).toEqual([201, 429]);
    const at = clock.now();
    clock.advance(10 * 60_000);
    const soon = await tap(phone);
    expect(soon.status).toBe(429);
    expect(soon.error.error.code).toBe("limit.oneTap.device");
    expect(soon.error.retryAt?.utc).toBe(new Date(at + 30 * 60_000).toISOString());
    expect(soon.headers.get("retry-after")).toBe(String(20 * 60));
    clock.advance(20 * 60_000);
    expect((await tap(phone)).status).toBe(201);
  });

  test("is once in 30 minutes for the phone, whatever number is typed on it; two at once send one", async () => {
    const phone = await boundPhone();
    expect((await tap(phone)).status).toBe(201);
    await startDraft(phone, freshNumber().typed);
    expect((await tap(phone)).error.error.code).toBe("limit.oneTap.device");
    clock.advance(31 * 60_000);
    // A third number is typed and taps just before this tap writes.
    let other: Awaited<ReturnType<typeof tap>> | undefined;
    const raced = racing(async (texts) => {
      if (other === undefined && texts.some((text) => text.includes("insert into report ("))) {
        await startDraft(phone, freshNumber().typed);
        other = await tap(phone);
      }
      return "pass";
    });
    const lost = await tap(sameOn(phone, raced));
    expect([other?.status, lost.error.error?.code]).toEqual([201, "limit.oneTap.device"]);
  });

  test("strangers who type a number use up none of its owner's day", async () => {
    const typed = freshNumber().typed;
    const phones = [1, 2, 3, 4].map(() => browser(fetchApi));
    for (const phone of phones) {
      await startDraft(phone, typed);
      expect((await tap(phone)).status).toBe(201);
    }
  });

  test("is 3 a day for a number on its phone; an address holds a carrier's crowd up to its ceiling", async () => {
    const phone = await boundPhone();
    for (let n = 0; n < 3; n += 1) {
      expect((await tap(phone)).status).toBe(201);
      clock.advance(61 * 60_000);
    }
    expect((await tap(phone)).error.error.code).toBe("limit.oneTap.number");
    const shared = await boundPhone();
    const key = await hmacKey(bindings.settings.keyHmacSecret, "address", addressBucket(shared.address) as string);
    const window = new Date(windowStart("clockHour", clock.now())).toISOString();
    // Many phones share one address on a mobile network: a few taps from it this hour stop nobody else.
    await query`insert into rate_counter (limit_id, subject_key, window_start, count) values ('address.oneTap', ${key}, ${window}, 3)`;
    expect((await tap(shared)).status).toBe(201);
    await query`update rate_counter set count = ${LIMITS["address.oneTap"].max}
      where limit_id = 'address.oneTap' and subject_key = ${key}`;
    expect((await tap(await boundPhone(shared.address))).error.error.code).toBe("limit.address.oneTap");
  });

  test("people who tap in the same moment all reach the desk, each with a ticket of its own", async () => {
    const phones = await Promise.all(Array.from({ length: 30 }, () => boundPhone()));
    const sent = await Promise.all(phones.map((phone) => tap(phone)));
    expect(sent.map((one) => one.status)).toEqual(phones.map(() => 201));
    expect(new Set(sent.map((one) => (one.json as { ticketNumber: string }).ticketNumber)).size).toBe(phones.length);
  });

  test("a tap that lost to no other tap of its phone is run again, and never told as already sent", async () => {
    const isTap = (texts: readonly string[]) => texts.some((text) => text.includes("insert into report ("));
    let lost = 0;
    const losing = (times: number) =>
      racing(async (texts) => {
        if (!isTap(texts) || lost === times) return "pass";
        lost += 1;
        return "lose";
      });
    const phone = await boundPhone();
    expect((await tap(sameOn(phone, losing(2)))).status).toBe(201);
    expect(lost).toBe(2);

    // Lost every time, or overtaken by a crowd: the service's failure, so the phone keeps the report. It is no tap
    // of its network either, and sent again under the same id it is taken.
    const crowd = racing(async (texts) => {
      if (isTap(texts)) throw overtaken();
      return "pass";
    });
    for (const db of [losing(99), crowd]) {
      const own = await boundPhone();
      const kept = { ...HERE, clientId: crypto.randomUUID() };
      const failed = await tap(sameOn(own, db), kept);
      expect([failed.status, failed.error.error.code]).toEqual([503, "request.unavailable"]);
      expect(await oneTapCount(own)).toEqual([{ count: 0 }]);
      expect((await tap(own, kept)).status).toBe(201);
      expect(await oneTapCount(own)).toEqual([{ count: 1 }]);
    }
  });

  test("a point outside Indonesia is refused on the place; a failing place service refuses nothing, so the phone keeps it", async () => {
    const phone = await boundPhone();
    const refused = async (point: object) => {
      const answer = await tap(phone, point);
      expect(answer.status).toBe(422);
      return answer.error.fields[0];
    };
    expect(await refused({ lat: 48.8, lon: 2.3, accuracyM: 10 })).toMatchObject({
      fieldId: "place",
      copyKey: "fieldError.emergency.outside",
    });
    expect((await tap(phone, { lat: 500, lon: 2, accuracyM: 1 })).status).toBe(400);
    const faulty = browser(fetchWith({ settings: { ...bindings.settings, faultPlace: true } }), phone.address);
    for (const [name, value] of phone.cookies) faulty.cookies.set(name, value);
    const before = await oneTapCount(phone);
    expect((await tap(faulty)).status).toBe(503);
    expect(await oneTapCount(phone)).toEqual(before);
  });

  test("a phone nobody has agreed on sends nothing and is kept nowhere", async () => {
    const stranger = browser(fetchApi);
    expect((await stranger.call("GET", "/emergencies/start")).status).toBe(401);
    expect((await tap(stranger)).status).toBe(401);
    const session = signedIn(1);
    expect((await session.call("GET", "/emergencies/start")).status).toBe(404);
    expect((await tap(session)).status).toBe(404);
  });

  test("a session's own reporter may, and is not marked as a typed number", async () => {
    const session = signedIn(0);
    await session.call("POST", "/consent", consentBody());
    const sent = await tap(session);
    expect(sent.status, JSON.stringify(sent.json)).toBe(201);
    const { ticketNumber } = sent.json as { ticketNumber: string };
    const queue = deskQueueSchema.parse((await desk().call("GET", `/desk/reports?ticket=${ticketNumber}`)).json);
    expect(queue.items[0]).toMatchObject({ numberUnverified: false, emergency: { kind: "oneTap" } });
    // It waits for its own taps alone, never for those of another signed-in number.
    const other = signedIn(1);
    await other.call("POST", "/consent", consentBody());
    expect((await tap(other)).status).toBe(201);
    expect((await tap(session)).error.error.code).toBe("limit.oneTap.device");
  });

  test("a reporter who agreed to the text before this one is not asked again; the report keeps that version", async () => {
    const phone = await boundPhone();
    const me = (await phone.call("GET", "/me")).json as { knownReporters: { profileId: string }[] };
    const earlier = PRIVACY.version - 1;
    await query`update reporter_consent set privacy_version = ${earlier} where profile_id = ${me.knownReporters[0]?.profileId}`;
    const sent = await tap(phone);
    expect(sent.status, JSON.stringify(sent.json)).toBe(201);
    const { ticketNumber } = sent.json as { ticketNumber: string };
    const versions = await query<{ privacy_version: number }>`select v.privacy_version from report_version v
      join report r on r.id = v.report_id where r.ticket_number = ${ticketNumber}`;
    expect(versions).toEqual([{ privacy_version: earlier }]);
  });
});
