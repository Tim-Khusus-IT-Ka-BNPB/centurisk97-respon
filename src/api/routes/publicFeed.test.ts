import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import { edgeCache } from "../../adapters/cache/edgeCache";
import { deskReportSchema } from "../../contract/desk";
import { type Feed, feedSchema, newestSchema, watchSchema } from "../../contract/publicFeed";
import { LIMITS, windowStart } from "../../domain/limits";
import { addressBucket } from "../../platform/address";
import { hmacKey } from "../../platform/keys";
import type { EdgeCache } from "../../ports/edgeCache";
import { browser, freshAddress, freshNumber, manualClock, query, testBindings, testDatabase } from "../../testing/api";
import { exifDateTime } from "../../testing/jpegs";
import { cameraJpeg } from "../../testing/photoBase";
import { sendDraft, startDraft, turn } from "../../testing/walk";
import { api } from "../app";
import type { ApiBindings } from "../context";

vi.setConfig({ testTimeout: 120_000 });

const clock = manualClock("2026-11-24T03:00:00.000Z");
const { bindings } = testBindings({}, { clock });
const fetchApi = (request: Request) =>
  api.app.fetch(request, { ...bindings, db: testDatabase() } satisfies ApiBindings);
const tick = () => clock.advance(4000);

const signedIn = (index: number) => {
  const phone = browser(fetchApi);
  phone.cookies.set("seeded_session", (SEEDED_SESSIONS[index] as { token: string }).token);
  return phone;
};
const desk = () => signedIn(2);
const otherProvince = () => signedIn(4);

let village = "";
let otherVillage = "";
beforeAll(async () => {
  const found = await query<{ code: string }>`
    select v.code from place_village v join place_snapshot s on s.id = v.snapshot_id and s.active
    where v.regency_code = '11.08' order by v.code limit 2`;
  village = found[0]?.code as string;
  otherVillage = found[1]?.code as string;
});

// A flood report from a number of its own that says three died.
const sentReport = async (place = village, name = "Uji Satu") => {
  const phone = browser(fetchApi);
  const number = freshNumber();
  const started = await startDraft(phone, number.typed, name);
  const told = await phone.call(
    "POST",
    `/drafts/${started.draftId}/turns`,
    turn(started, { kind: "freeText", text: "banjir, tiga orang meninggal" }),
  );
  return { ticket: await sendDraft(phone, told.draft, place, { tick }), number: number.stored };
};
const revision = async (ticket: string) =>
  deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json).revision;
const move = async (ticket: string, to: string, extra: object = {}) => {
  tick();
  const moved = await desk().call("POST", `/desk/reports/${ticket}/status`, {
    to,
    revision: await revision(ticket),
    ...extra,
  });
  expect(moved.status, JSON.stringify(moved.json)).toBe(200);
};
const handled = async (ticket: string) => {
  await desk().call("POST", `/desk/reports/${ticket}/view`);
  await move(ticket, "under_review");
  await move(ticket, "in_handling", { actions: ["evakuasi"] });
};
const feed = async (query = "", phone = browser(fetchApi)) => {
  const answer = await phone.call("GET", `/feed${query}`);
  return { ...answer, feed: answer.status === 200 ? feedSchema.parse(answer.json) : (null as unknown as Feed) };
};
const proof = async (ticket: string, forwarded = false) => {
  const form = new FormData();
  const photo = cameraJpeg({ make: "Uji", model: "Kamera", dateTime: exifDateTime(clock.now() - 3_600_000, 420) });
  form.set("photo", new File([new Uint8Array(photo)], "foto.jpg", { type: "image/jpeg" }));
  if (forwarded) form.set("forwarded", "1");
  for (const [name, value] of Object.entries({
    lat: "5.14705",
    lon: "97.0482",
    accuracy: "20",
    readAt: String(clock.now() - 60_000),
  }))
    form.set(name, value);
  tick();
  const kept = deskReportSchema.parse((await desk().upload(`/desk/reports/${ticket}/proofs`, form)).json);
  return kept.proofs.at(-1)?.proofId as string;
};
const mark = (ticket: string, proofId: string, shown: boolean, phone = desk()) =>
  phone.call("POST", `/desk/reports/${ticket}/proofs/${proofId}/public`, { public: shown });

describe("the public feed", () => {
  test("shows a report only while it is handled or closed, never set aside, and nothing of its reporter", async () => {
    const { ticket, number } = await sentReport(village, "Uji Rahasia");
    const before = await feed();
    expect(before.status).toBe(200);
    expect(JSON.stringify(before.json)).not.toContain("Uji Rahasia");
    const count = before.feed.entries.length;
    await handled(ticket);
    const shown = await feed();
    expect(shown.feed.entries).toHaveLength(count + 1);
    const entry = shown.feed.entries[0];
    expect(entry).toMatchObject({
      hazardType: "flood",
      status: "in_handling",
      impact: { dead: 3 },
      reporters: null,
      proofs: [],
    });
    expect(entry?.place.regencyName).toBe("Aceh Utara");
    expect(entry?.centre).not.toBeNull();
    const text = JSON.stringify(shown.json);
    for (const hidden of ["Uji Rahasia", number, number.slice(3), ticket, "neighbourhood", "point"])
      expect(text).not.toContain(hidden);
    await move(ticket, "closed", { note: "Air sudah surut sepenuhnya" });
    expect((await feed()).feed.entries[0]).toMatchObject({ id: entry?.id, status: "closed" });

    const setAside = await sentReport();
    await desk().call("POST", `/desk/reports/${setAside.ticket}/view`);
    await move(setAside.ticket, "invalid", { note: "Laporan uji coba" });
    expect((await feed()).feed.entries.map((one) => one.id)).not.toContain(undefined);
    expect((await feed()).feed.entries).toHaveLength(count + 1);
  });

  test("reports of one event from two numbers are one entry, told by the newest handled", async () => {
    const first = await sentReport(otherVillage);
    const second = await sentReport(otherVillage);
    await handled(first.ticket);
    const alone = (await feed()).feed.entries[0];
    expect(alone?.reporters).toBe(2);
    await handled(second.ticket);
    const together = (await feed()).feed;
    expect(together.entries.filter((one) => one.id === alone?.id)).toHaveLength(1);
    expect(together.entries[0]).toMatchObject({ id: alone?.id, reporters: 2 });
    // The desk sees the cluster on each of its reports; another region's account sees none of it.
    const queued = (await desk().call("GET", `/desk/reports/${second.ticket}`)).json as { cluster: unknown };
    expect(queued.cluster).toEqual({
      tickets: [first.ticket, second.ticket],
      reporters: 2,
      strong: false,
      sameVillage: false,
    });
    const list = (await desk().call("GET", `/desk/reports?ticket=${first.ticket}`)).json as {
      items: { cluster: unknown }[];
    };
    expect(list.items[0]?.cluster).toEqual(queued.cluster);
    const elsewhere = (await otherProvince().call("GET", "/desk/reports")).json as { items: { cluster: unknown }[] };
    expect(elsewhere.items.every((item) => item.cluster === null)).toBe(true);
  });

  test("filters by hazard and province, and refuses any other query", async () => {
    const { ticket } = await sentReport();
    await handled(ticket);
    expect((await feed("?hazard=flood&province=11")).feed.entries.length).toBeGreaterThan(0);
    expect((await feed("?hazard=landslide")).feed.entries).toEqual([]);
    expect((await feed("?province=31")).feed.entries).toEqual([]);
    for (const refused of ["?hazard=other", "?province=1", "?name=x", "?hazard=flood&ticket=LA-1"])
      expect((await feed(refused)).status, refused).toBe(400);
  });

  test("a period shows the latest day with a report, or the last 3 or 7 days, or everything", async () => {
    const { ticket } = await sentReport();
    await handled(ticket);
    const all = (await feed()).feed.entries.length;
    expect(all).toBeGreaterThan(0);
    expect((await feed("?period=all")).feed.entries).toHaveLength(all);
    expect((await feed("?period=7")).feed.entries).toHaveLength(all);
    const now = clock.now();
    clock.set(now + 10 * 86_400_000);
    expect((await feed("?period=3")).feed.entries).toEqual([]);
    expect((await feed("?period=7")).feed.entries).toEqual([]);
    expect((await feed("?period=latest")).feed.entries.length).toBeGreaterThan(0);
    expect((await feed("?period=2")).status).toBe(400);
    clock.set(now);
  });

  test("a photo of the work shows only once an officer marks it, and goes when unmarked", async () => {
    const { ticket } = await sentReport();
    await handled(ticket);
    const proofId = await proof(ticket);
    const photo = (path = `/feed/proofs/${proofId}`) => browser(fetchApi).file(path);
    expect((await photo()).status).toBe(404);
    expect((await feed()).feed.entries[0]?.proofs).toEqual([]);

    expect((await mark(ticket, proofId, true, otherProvince())).status).toBe(404);
    expect((await mark("LA-010101-01", proofId, true)).status).toBe(404);
    const other = await sentReport();
    expect((await mark(other.ticket, proofId, true)).status).toBe(404);
    const marked = await mark(ticket, proofId, true);
    expect(marked.status).toBe(200);
    expect(deskReportSchema.parse(marked.json).proofs.at(-1)?.public).toBe(true);
    expect((await feed()).feed.entries[0]?.proofs).toEqual([proofId]);
    const shown = await photo();
    expect(shown.status).toBe(200);
    expect(shown.headers.get("content-type")).toBe("image/jpeg");

    expect((await mark(ticket, proofId, false)).status).toBe(200);
    expect((await photo()).status).toBe(404);
    expect((await feed()).feed.entries[0]?.proofs).toEqual([]);
    expect(
      await query`select p.public, p.staff_label from proof_publication p join handling_proof h on h.id = p.proof_id
        where h.ticket_number = ${ticket} order by p.id`,
    ).toEqual([
      { public: true, staff_label: "Pusdalops BNPB, Petugas Uji" },
      { public: false, staff_label: "Pusdalops BNPB, Petugas Uji" },
    ]);
    expect((await photo(`/feed/proofs/${crypto.randomUUID()}`)).status).toBe(404);
  });

  test("a forwarded photo of the work is never marked public, so never on the feed", async () => {
    const { ticket } = await sentReport();
    await handled(ticket);
    const proofId = await proof(ticket, true);
    expect((await mark(ticket, proofId, true)).status).toBe(404);
    expect((await feed()).feed.entries[0]?.proofs).toEqual([]);
    expect((await browser(fetchApi).file(`/feed/proofs/${proofId}`)).status).toBe(404);
    expect(await query`select 1 from proof_publication where proof_id = ${proofId}`).toEqual([]);
  });

  test("the last open an hour allows from one address passes, the next is refused", async () => {
    const phone = browser(fetchApi, freshAddress());
    const key = await hmacKey(bindings.settings.keyHmacSecret, "address", addressBucket(phone.address) as string);
    await query`insert into rate_counter (limit_id, subject_key, window_start, count)
      values ('address.feed', ${key}, ${new Date(windowStart("clockHour", clock.now()))}, ${LIMITS["address.feed"].max - 1})`;
    expect((await feed("", phone)).status).toBe(200);
    const refused = await feed("", phone);
    expect(refused.status).toBe(429);
    expect(refused.error.error.code).toBe("limit.address.feed");
    expect((await phone.file(`/feed/proofs/${crypto.randomUUID()}`)).status).toBe(429);
    const card = await phone.call("GET", "/feed/cards/0123456789abcdef");
    expect([card.status, card.error.error.code]).toEqual([429, "limit.address.feed"]);
  });
});

describe("the public feed kept in the process", () => {
  // A process of its own, with its own clock, as the walks move the test's by minutes.
  // Each key whose answer it had to work out is told in made.
  const keeping = () => {
    const kept = manualClock(clock.now());
    const store = edgeCache(kept);
    const made: string[] = [];
    const edge: EdgeCache = {
      keep: (key, seconds, make) =>
        store.keep(key, seconds, () => {
          made.push(key);
          return make();
        }),
      forget: store.forget,
    };
    const cached = testBindings({}, { clock: kept, edge }).bindings;
    const cachedApi = (request: Request) =>
      api.app.fetch(request, { ...cached, db: testDatabase() } satisfies ApiBindings);
    return { kept, cachedApi, made };
  };

  test("is made once a minute for each filter, and an officer's change through it shows at once", async () => {
    const { kept, cachedApi } = keeping();
    const read = async (query = "") => feedSchema.parse((await browser(cachedApi).call("GET", `/feed${query}`)).json);
    const first = await read();
    const flood = await read("?hazard=flood&period=7");
    const [far] = await query<{ code: string }>`
      select v.code from place_village v join place_snapshot s on s.id = v.snapshot_id and s.active
      where v.regency_code = '11.08' order by v.code limit 1 offset 9`;
    const { ticket } = await sentReport(far?.code);
    // Handled through another process: this one still hands out what it keeps.
    await handled(ticket);
    expect(await read()).toEqual(first);
    expect(await read("?hazard=flood&period=7")).toEqual(flood);
    expect((await read("?hazard=flood")).entries[0]?.status).toBe("in_handling");
    kept.advance(59_999);
    expect(await read()).toEqual(first);
    kept.advance(1);
    expect((await read()).entries).toHaveLength(first.entries.length + 1);

    const officer = browser(cachedApi);
    officer.cookies.set("seeded_session", (SEEDED_SESSIONS[2] as { token: string }).token);
    const { revision } = deskReportSchema.parse((await officer.call("GET", `/desk/reports/${ticket}`)).json);
    const moved = await officer.call("POST", `/desk/reports/${ticket}/status`, {
      to: "closed",
      revision,
      note: "Air sudah surut sepenuhnya",
    });
    expect(moved.status).toBe(200);
    expect((await read("?hazard=flood")).entries[0]?.status).toBe("closed");
    expect((await read()).entries[0]?.status).toBe("closed");
  });

  test("the newest events are the first three of the same kept feed, in short, and counted against no visitor", async () => {
    const { kept, cachedApi, made } = keeping();
    const phone = browser(cachedApi);
    const { entries } = feedSchema.parse((await phone.call("GET", "/feed")).json);
    expect(entries.length).toBeGreaterThanOrEqual(3);
    const answer = await phone.call("GET", "/feed/newest");
    expect(answer.status).toBe(200);
    expect(newestSchema.parse(answer.json).entries).toEqual(
      entries.slice(0, 3).map(({ id, hazardType, status, place, centre, eventTime, sentAt }) => ({
        id,
        hazardType,
        status,
        place,
        centre,
        eventTime,
        sentAt,
      })),
    );
    // Read from what the feed keeps: nothing was made for it, until the minute is over.
    const before = made.length;
    await phone.call("GET", "/feed/newest");
    expect(made).toHaveLength(before);
    kept.advance(60_000);
    await phone.call("GET", "/feed/newest");
    expect(made.length).toBeGreaterThan(before);
    const key = await hmacKey(bindings.settings.keyHmacSecret, "address", addressBucket(phone.address) as string);
    const counted = await query<{ count: number }>`
      select count from rate_counter where limit_id = 'address.feed' and subject_key = ${key}`;
    // Its one open of the feed itself.
    expect(counted.map((one) => Number(one.count))).toEqual([1]);
  });

  test("a card opened by its id is looked for among the cards kept as long as the feed", async () => {
    const { kept, cachedApi, made } = keeping();
    const card = async (id: string) => (await browser(cachedApi).call("GET", `/feed/cards/${id}`)).status;
    const [alone] = await query<{ code: string }>`
      select v.code from place_village v join place_snapshot s on s.id = v.snapshot_id and s.active
      where v.regency_code = '11.08' order by v.code limit 1 offset 11`;
    const { ticket } = await sentReport(alone?.code);
    // Shown and taken off by writes no officer made.
    const shown = (status: string) => query`update ticket set status = ${status} where ticket_number = ${ticket}`;
    await shown("in_handling");
    const id = (await feed()).feed.entries[0]?.id as string;
    expect(await card(id)).toBe(200);
    // Every card's id made once, and the cards a desk reads with a report kept with them.
    expect(await card(id)).toBe(200);
    const officer = browser(cachedApi);
    officer.cookies.set("seeded_session", (SEEDED_SESSIONS[2] as { token: string }).token);
    expect((await officer.call("GET", `/desk/reports/${ticket}`)).status).toBe(200);
    expect(made.filter((key) => key.startsWith("feed card"))).toEqual(["feed card ids", "feed cards"]);
    await shown("under_review");
    expect(await card(id)).toBe(404);
    kept.advance(60_000);
    expect(await card(id)).toBe(404);
    await shown("in_handling");
    expect(await card(id)).toBe(404);
    kept.advance(60_000);
    expect(await card(id)).toBe(200);
  });
});

describe("the public feed in a large disaster", () => {
  const DAY = 86_400_000;
  let start = 0;
  beforeEach(() => {
    start = clock.now();
  });
  afterEach(() => clock.set(start));
  // Handled reports written by the hundred, each with a number of its own, at the place of a report that was sent, one
  // after another back in time from a moment, none with a time of its event but when it was sent.
  const many = (count: number, of: { hazard: string; like: string; at: number; apartMs: number }) => {
    const day = String(Math.floor(Math.random() * 1e6)).padStart(6, "0");
    return query`with made as (
        select 'uji-' || ${day} || '-' || n as id, 'LA-' || ${day} || '-' || (100 + n) as ticket, r.id as like_id,
          r.village_code, r.district_code, r.regency_code, r.province_code,
          ${new Date(of.at)}::timestamptz - n * interval '1 second' * ${of.apartMs / 1000} as sent
        from generate_series(0, ${count - 1}) n, report r where r.ticket_number = ${of.like}
      ), drafts as (
        insert into report_draft (id, owner_slot, state, created_at, last_acted_at, ended_at, end_reason)
        select id, id, 'sent', sent, sent, sent, 'sent' from made
      ), reports as (
        insert into report (id, ticket_number, draft_id, number_key, owner_slot, number_unverified, hazard_type,
          village_code, district_code, regency_code, province_code, sent_at)
        select id, ticket, id, id, id, true, ${of.hazard}, village_code, district_code, regency_code, province_code, sent
        from made
      ), versions as (
        insert into report_version (report_id, version, fields, reporter_name, reporter_number, reporter_role,
          privacy_version, consent_agreed_at, complete_percent, created_at)
        select m.id, 1, v.fields - 'eventTime', v.reporter_name, v.reporter_number, v.reporter_role, v.privacy_version, m.sent, 50, m.sent
        from made m join report_version v on v.report_id = m.like_id
      )
      insert into ticket (ticket_number, report_id, status, updated_at, assigned_area, level, level_reasons, level_order)
      select ticket, id, 'in_handling', sent, regency_code, 'terkonfirmasi', '[]', 50 from made`;
  };

  test("the hundreds of reports of one event are one entry with its photos, and the events before it stay", async () => {
    clock.set(start + 100 * DAY);
    const { ticket } = await sentReport();
    await handled(ticket);
    const proofId = await proof(ticket);
    await mark(ticket, proofId, true);
    await many(3, { hazard: "drought", like: ticket, at: clock.now() - DAY, apartMs: 1000 });
    clock.advance(8 * 3_600_000);
    await many(420, { hazard: "flood", like: ticket, at: clock.now(), apartMs: 60_000 });
    const { entries } = (await feed("?period=3")).feed;
    expect(entries.map((one) => [one.hazardType, one.reporters, one.proofs])).toEqual([
      ["flood", 421, [proofId]],
      ["drought", null, []],
      ["drought", null, []],
      ["drought", null, []],
    ]);
    const card = await browser(fetchApi).call("GET", `/feed/cards/${entries[0]?.id}`);
    expect(card.json).toEqual(entries[0]);
  });

  test("a disaster of any age is one entry, with the card it had from the start", async () => {
    clock.set(start + 400 * DAY);
    const { ticket } = await sentReport();
    const at = clock.now();
    // One lies across the 30 days the desk's clusters look back, one long before them.
    await many(60, { hazard: "flood", like: ticket, at: at - 30 * DAY + 1_800_000, apartMs: 60_000 });
    await many(150, { hazard: "landslide", like: ticket, at: at - 35 * DAY, apartMs: 60_000 });
    await many(3, { hazard: "drought", like: ticket, at: at - 37 * DAY, apartMs: DAY });
    const recent = async () => (await feed()).feed.entries.filter((one) => Date.parse(one.sentAt.utc) > at - 50 * DAY);
    const entries = await recent();
    expect(entries.map((one) => [one.hazardType, one.reporters])).toEqual([
      ["flood", 60],
      ["landslide", 150],
      ["drought", null],
      ["drought", null],
      ["drought", null],
    ]);
    const card = await browser(fetchApi).call("GET", `/feed/cards/${entries[0]?.id}`);
    expect(card.json).toEqual(entries[0]);
    clock.set(at + 60 * DAY);
    expect(await recent()).toEqual(entries);
  });

  test("of more events than it shows, the feed holds the newest hundred, old ones too", async () => {
    clock.set(start + 200 * DAY);
    // Abrasions are never joined, so each report is an event: some of this month, the rest long before it.
    const { ticket } = await sentReport();
    const newest = clock.now() - 2 * DAY;
    await many(130, { hazard: "tidalWaveAbrasion", like: ticket, at: newest, apartMs: DAY });
    const all = (await feed("?hazard=tidalWaveAbrasion")).feed.entries;
    expect(all).toHaveLength(100);
    const sent = all.map((one) => Date.parse(one.sentAt.utc));
    expect(sent).toEqual([...Array(100).keys()].map((n) => newest - n * DAY));
    expect((await feed("?hazard=tidalWaveAbrasion&period=7")).feed.entries).toHaveLength(5);
    // The latest day with a report, however long ago; none where there is none.
    clock.set(clock.now() + 90 * DAY);
    expect((await feed("?hazard=tidalWaveAbrasion&period=latest")).feed.entries.map((one) => one.sentAt.utc)).toEqual([
      new Date(sent[0] as number).toISOString(),
    ]);
    expect((await feed("?hazard=tsunami&period=latest")).feed.entries).toEqual([]);
  });
});

describe("what is on watch", () => {
  test("the outlook's regencies at Waspada or above and the volcanoes at Siaga or Awas, each from its file", async () => {
    const phone = browser(fetchApi);
    const watch = watchSchema.parse((await phone.call("GET", "/feed/watch")).json);
    expect(watch.forecast?.regencies.map((one) => [one.regencyName, one.level])).toEqual([
      ["Kab. Bogor", 3],
      ["Kab. Aceh Utara", 2],
    ]);
    expect(watch.volcanoes?.counts).toEqual([42, 24, 3, 0]);
    expect(watch.volcanoes?.raised.map((one) => one.name)).toEqual(["Anak Krakatau", "Merapi", "Semeru"]);
    expect(watch.volcanoes?.source).toMatch(/^MAGMA Indonesia/);
    const key = await hmacKey(bindings.settings.keyHmacSecret, "address", addressBucket(phone.address) as string);
    const window = new Date(windowStart("clockHour", clock.now())).toISOString();
    const most = LIMITS["address.feed"].max;
    await query`insert into rate_counter (limit_id, subject_key, window_start, count) values ('address.feed', ${key}, ${window}, ${most})
      on conflict (limit_id, subject_key, window_start) do update set count = ${most}`;
    expect((await phone.call("GET", "/feed/watch")).status).toBe(429);
  });

  test("an outlook whose last day is over is cannot know, never calm", async () => {
    const now = clock.now();
    clock.set(Date.parse("2026-11-28T17:00:00Z"));
    expect((await browser(fetchApi).call("GET", "/feed/watch")).json).toMatchObject({ forecast: null });
    clock.set(now);
  });

  test("a file missing is cannot know, never calm", async () => {
    await query`delete from reference_file where name in ('forecast', 'volcanoes')`;
    expect((await browser(fetchApi).call("GET", "/feed/watch")).json).toEqual({ forecast: null, volcanoes: null });
  });
});
