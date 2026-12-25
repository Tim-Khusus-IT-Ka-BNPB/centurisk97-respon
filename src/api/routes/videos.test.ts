import { describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import { versionDetail } from "../../adapters/postgres/versions";
import { joinNewsVideos } from "../../adapters/postgres/videos";
import { LIMITS, windowStart } from "../../domain/limits";
import { PRIVACY } from "../../domain/privacy";
import { VIDEO } from "../../domain/video";
import type { Database } from "../../platform/database";
import { hmacKey } from "../../platform/keys";
import { sweepVideoUploads } from "../../services/videos";
import { browser, freshNumber, manualClock, query, TEST_ORIGIN, testBindings, testDatabase } from "../../testing/api";
import { sendDraft, turn, walkTo } from "../../testing/walk";
import { api } from "../app";
import type { ApiBindings } from "../context";
import { rangeOf } from "./videos";

vi.setConfig({ testTimeout: 120_000 });

const clock = manualClock("2026-11-23T03:00:00.000Z");
const { bindings } = testBindings({}, { clock });
// A test may swap the database for one that fails.
let db: Database = testDatabase();
const fetchApi = (request: Request) => api.app.fetch(request, { ...bindings, db } satisfies ApiBindings);
const tick = () => clock.advance(4000);
const VILLAGE = "11.08.03.2031";
const MB = 1_048_576;

type Phone = ReturnType<typeof browser>;
type Progress = { id: string; parts: number; partBytes: number; received: number[] };

async function atPhotos() {
  const phone = browser(fetchApi);
  const started = await phone.call("POST", "/consent", {
    role: "citizen",
    name: "Uji Video",
    number: freshNumber().typed,
    privacyVersion: PRIVACY.version,
    agree: true,
  });
  const { draft } = await walkTo(phone, started.draft, VILLAGE, { tick, stopAt: (one) => one.card.kind === "photos" });
  return { phone, draft };
}

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
const u32 = (value: number) => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
// Seconds from 1904, an MP4's epoch, to 1970.
const MP4_EPOCH_S = 2_082_844_800;
// An MP4 of this size whose movie header says 12.5 seconds, made ten minutes before the clock
// (or when given, or with no time), in Aceh Utara (or with no place).
function movie(bytes: number, madeMs: number | null = clock.now() - 600_000, placed = true) {
  const file = new Uint8Array(bytes);
  file.set([
    ...u32(16),
    ...ascii("ftypisom"),
    ...u32(0),
    ...u32(24),
    ...ascii("mvhd"),
    0,
    0,
    0,
    0,
    ...u32(madeMs === null ? 0 : madeMs / 1000 + MP4_EPOCH_S),
    ...u32(0),
    ...u32(1000),
    ...u32(12_500),
    ...(placed ? ascii("+05.1470+097.0482/") : []),
  ]);
  return file;
}

// A part's raw bytes, as the page sends them.
const putPart = (phone: Phone, path: string, bytes: Uint8Array) => {
  const cookie = [...phone.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  return fetchApi(
    new Request(`http://localhost/api${path}`, {
      method: "PUT",
      headers: { "x-client-address": phone.address, origin: TEST_ORIGIN, "x-respon-client": "1", cookie },
      body: new Uint8Array(bytes),
    }),
  );
};

async function upload(phone: Phone, draftId: string, file: Uint8Array, seconds: number | null = null) {
  const started = await phone.call("POST", `/drafts/${draftId}/videos`, { bytes: file.length, seconds });
  const progress = started.json as Progress;
  for (let n = 0; n < (progress.parts ?? 0); n += 1)
    await putPart(
      phone,
      `/drafts/${draftId}/videos/${progress.id}/parts/${n}`,
      file.slice(n * VIDEO.partBytes, (n + 1) * VIDEO.partBytes),
    );
  return { started, id: progress.id };
}

describe("a video of the scene", () => {
  test("sent in parts in any order, picked up where it stopped, made whole, kept, and played on the desk", async () => {
    const { phone, draft } = await atPhotos();
    const made = clock.now() - 600_000;
    const file = movie(6 * MB, made);
    const started = await phone.call("POST", `/drafts/${draft.draftId}/videos`, { bytes: file.length, seconds: null });
    expect(started.status).toBe(200);
    const { id } = started.json as Progress;
    expect(started.json).toEqual({ id, parts: 2, partBytes: 5 * MB, received: [] });
    const base = `/drafts/${draft.draftId}/videos/${id}`;
    // The second part first; then the line drops and the page asks what has landed.
    expect(await (await putPart(phone, `${base}/parts/1`, file.slice(5 * MB))).json()).toMatchObject({ received: [1] });
    expect((await phone.call("GET", base)).json).toMatchObject({ received: [1] });
    expect((await phone.call("POST", `${base}/complete`)).error.fields).toMatchObject([
      { fieldId: "video", copyKey: "fieldError.video.partsMissing" },
    ]);
    expect((await putPart(phone, `${base}/parts/0`, file.slice(0, 5 * MB - 1))).status).toBe(422);
    expect((await putPart(phone, `${base}/parts/2`, file.slice(0, 10))).status).toBe(404);
    await putPart(phone, `${base}/parts/0`, file.slice(0, 5 * MB));
    const kept = await phone.call("POST", `${base}/complete`);
    expect(kept.status).toBe(200);
    expect(kept.json).toEqual([{ id, seconds: 13, container: "mp4" }]);
    expect((await phone.call("GET", `/drafts/${draft.draftId}/videos`)).json).toEqual(kept.json);
    expect(await query`select 1 from video_upload where id = ${id}`).toEqual([]);
    // One whose file says neither when nor where it was made.
    tick();
    const bare = await upload(phone, draft.draftId, movie(4000, null, false));
    expect((await phone.call("POST", `/drafts/${draft.draftId}/videos/${bare.id}/complete`)).status).toBe(200);

    // Sent with the report, the desk plays it, a range at a time.
    const { draft: summary } = await walkTo(phone, draft, VILLAGE, { tick });
    const sent = await phone.call("POST", `/drafts/${summary.draftId}/send`, {
      revision: summary.revision,
      turnKey: crypto.randomUUID(),
    });
    const ticket = (sent.json as { ticketNumber: string }).ticketNumber;
    const desk = browser(fetchApi);
    desk.cookies.set("seeded_session", (SEEDED_SESSIONS[2] as { token: string }).token);
    const report = (await desk.call("GET", `/desk/reports/${ticket}`)).json as { videos: unknown };
    expect(report.videos).toEqual([
      {
        id,
        seconds: 13,
        container: "mp4",
        madeAt: { utc: new Date(made).toISOString(), zone: "WIB" },
        point: { lat: 5.147, lon: 97.0482 },
      },
      { id: bare.id, seconds: 13, container: "mp4", madeAt: null, point: null },
    ]);
    const play = (range?: string) =>
      fetchApi(
        new Request(`http://localhost/api/desk/reports/${ticket}/videos/${id}`, {
          headers: {
            "x-client-address": desk.address,
            cookie: `seeded_session=${(SEEDED_SESSIONS[2] as { token: string }).token}`,
            ...(range ? { range } : {}),
          },
        }),
      );
    const whole = await play();
    expect([whole.status, whole.headers.get("content-type"), whole.headers.get("accept-ranges")]).toEqual([
      200,
      "video/mp4",
      "bytes",
    ]);
    expect((await whole.arrayBuffer()).byteLength).toBe(6 * MB);
    const part = await play("bytes=0-99");
    expect([part.status, part.headers.get("content-range"), (await part.arrayBuffer()).byteLength]).toEqual([
      206,
      `bytes 0-99/${6 * MB}`,
      100,
    ]);
    expect((await play()).status).toBe(200);
    // Another region's officer finds no such report; past the hourly limit the desk is refused.
    const province = (SEEDED_SESSIONS[4] as { token: string }).token;
    const elsewhere = await fetchApi(
      new Request(`http://localhost/api/desk/reports/${ticket}/videos/${id}`, {
        headers: { "x-client-address": desk.address, cookie: `seeded_session=${province}` },
      }),
    );
    expect(elsewhere.status).toBe(404);
    const key = await hmacKey(bindings.settings.keyHmacSecret, "subject", "staff:staff-desk-1");
    const window = new Date(windowStart("clockHour", clock.now())).toISOString();
    await query`insert into rate_counter (limit_id, subject_key, window_start, count) values ('desk.read', ${key}, ${window}, 1200)
      on conflict (limit_id, subject_key, window_start) do update set count = excluded.count`;
    expect((await play()).status).toBe(429);
    await query`delete from rate_counter where subject_key = ${key}`;
    const other = await fetchApi(
      new Request(`http://localhost/api/desk/reports/${ticket}/videos/${crypto.randomUUID()}`, {
        headers: {
          "x-client-address": desk.address,
          cookie: `seeded_session=${(SEEDED_SESSIONS[2] as { token: string }).token}`,
        },
      }),
    );
    expect(other.status).toBe(404);
  });

  test("refused: too big, too long, not a video, and a fourth; a refused video leaves nothing behind", async () => {
    const { phone, draft } = await atPhotos();
    const start = (body: object) => phone.call("POST", `/drafts/${draft.draftId}/videos`, body);
    expect((await start({ bytes: 30 * MB + 1, seconds: null })).error.fields[0]?.copyKey).toBe(
      "fieldError.video.tooBig",
    );
    expect((await start({ bytes: 999, seconds: null })).status).toBe(422);
    expect((await start({ bytes: 5000, seconds: 62 })).error.fields[0]?.copyKey).toBe("fieldError.video.tooLong");
    const junk = await upload(phone, draft.draftId, new Uint8Array(5000).fill(7));
    const refused = await phone.call("POST", `/drafts/${draft.draftId}/videos/${junk.id}/complete`);
    expect(refused.error.fields[0]?.copyKey).toBe("fieldError.video.notVideo");
    expect(await query`select 1 from video_upload where id = ${junk.id}`).toEqual([]);
    // A time ahead of the clock, or from before phones filmed, is not believed.
    for (const made of [clock.now() + 3_600_000, Date.UTC(2005, 0, 1), undefined]) {
      const one = await upload(phone, draft.draftId, movie(4000, made));
      expect((await phone.call("POST", `/drafts/${draft.draftId}/videos/${one.id}/complete`)).status).toBe(200);
    }
    expect(
      (
        await query<{
          made_at: string | null;
        }>`select made_at from draft_video where draft_id = ${draft.draftId} order by received_at, ctid`
      ).map((one) => one.made_at !== null),
    ).toEqual([false, false, true]);
    expect((await start({ bytes: 5000, seconds: null })).error.fields[0]?.copyKey).toBe("fieldError.video.tooMany");
    const [first] = (await phone.call("GET", `/drafts/${draft.draftId}/videos`)).json as { id: string }[];
    const back = await phone.call("DELETE", `/drafts/${draft.draftId}/videos/${first?.id}`);
    expect(back.json).toHaveLength(2);
    expect((await phone.call("DELETE", `/drafts/${draft.draftId}/videos/${first?.id}`)).status).toBe(404);
  });

  test("one kept, or taken back, is told so whatever fails after it", async () => {
    const { phone, draft } = await atPhotos();
    const base = `/drafts/${draft.draftId}/videos`;
    const real = testDatabase();
    const awayAfter = (text: string): Database => {
      let done = false;
      return {
        ...real,
        query: async (asked, values) => {
          if (done) throw new Error("away");
          const found = await real.query(asked, values);
          done = asked.includes(text);
          return found;
        },
      };
    };
    const one = await upload(phone, draft.draftId, movie(4000));
    tick();
    const two = await upload(phone, draft.draftId, movie(4000));
    expect((await phone.call("POST", `${base}/${one.id}/complete`)).status).toBe(200);
    tick();
    db = awayAfter("insert into draft_video");
    const kept = await phone.call("POST", `${base}/${two.id}/complete`);
    db = real;
    expect([kept.status, (await phone.call("GET", base)).json]).toEqual([200, kept.json]);
    expect(kept.json).toMatchObject([{ id: one.id }, { id: two.id }]);
    expect(await query`select 1 from video_upload where draft_id = ${draft.draftId}`).toEqual([]);
    db = awayAfter("delete from draft_video");
    const back = await phone.call("DELETE", `${base}/${one.id}`);
    db = real;
    expect([back.status, back.json]).toEqual([200, [{ id: two.id, seconds: 13, container: "mp4" }]]);
  });

  test("one given up on its way is gone, its parts dropped, and leaves room for another", async () => {
    const { phone, draft } = await atPhotos();
    const base = `/drafts/${draft.draftId}/videos`;
    const start = () => phone.call("POST", base, { bytes: 5000, seconds: null });
    const [a] = [await start(), await start()];
    const id = (a.json as Progress).id;
    const back = await phone.call("DELETE", `${base}/${id}`);
    expect(back.status).toBe(200);
    expect(back.json).toEqual([]);
    expect(await query`select 1 from video_upload where id = ${id}`).toEqual([]);
    expect((await phone.call("GET", `${base}/${id}`)).status).toBe(404);
    expect((await start()).status).toBe(200);
  });

  test("starts sent all at once leave two open as well, and starts count with the messages", async () => {
    const { phone, draft } = await atPhotos();
    const start = () => phone.call("POST", `/drafts/${draft.draftId}/videos`, { bytes: 5000, seconds: null });
    const answers = await Promise.all(Array.from({ length: 6 }, start));
    expect(answers.map((answer) => answer.status)).toEqual(Array(6).fill(200));
    expect(await query`select 1 from video_upload where draft_id = ${draft.draftId}`).toHaveLength(VIDEO.openUploads);
    const more = [];
    for (let n = 0; n < LIMITS["message.minute"].max; n += 1) more.push((await start()).status);
    expect(more.at(-1)).toBe(429);
    tick();
    clock.advance(60_000);
    expect((await start()).status).toBe(200);
  });

  test("two open at once at most: a third ends the one untouched longest; the sweep ends one idle for a day", async () => {
    const { phone, draft } = await atPhotos();
    const start = () => phone.call("POST", `/drafts/${draft.draftId}/videos`, { bytes: 5000, seconds: null });
    const lost = await start();
    clock.advance(1000);
    const a = await start();
    clock.advance(1000);
    const b = await start();
    expect(b.status).toBe(200);
    const open = await query`select id from video_upload where draft_id = ${draft.draftId}`;
    expect(open.map((one) => one.id).sort()).toEqual([a, b].map((one) => (one.json as Progress).id).sort());
    expect(
      (await putPart(phone, `/drafts/${draft.draftId}/videos/${(lost.json as Progress).id}/parts/0`, movie(5000)))
        .status,
    ).toBe(404);
    clock.advance(24 * 3_600_000 + 1);
    // A store that cannot give the upload up still lets the row go.
    const failing = { ...bindings.photos, abortUpload: () => Promise.reject(new Error("gone")) };
    expect(await sweepVideoUploads({ ...bindings, photos: failing, db: testDatabase() })).toBeGreaterThanOrEqual(2);
    expect((await phone.call("GET", `/drafts/${draft.draftId}/videos`)).status).toBe(410);
    for (const one of [a, b])
      expect(await query`select 1 from video_upload where id = ${(one.json as Progress).id}`).toEqual([]);
  });

  test("a video is asked for only at the photo step, and only by its owner", async () => {
    const { phone, draft } = await atPhotos();
    const stranger = browser(fetchApi);
    expect(
      (await stranger.call("POST", `/drafts/${draft.draftId}/videos`, { bytes: 5000, seconds: null })).status,
    ).toBe(401);
    const { draft: summary } = await walkTo(phone, draft, VILLAGE, { tick });
    expect(summary.card.kind).toBe("summary");
    const late = await phone.call("POST", `/drafts/${draft.draftId}/videos`, { bytes: 5000, seconds: null });
    expect(late.error.fields[0]?.copyKey).toBe("fieldError.video.notNow");
  });
});

describe("whose and when", () => {
  test("another reporter's draft and an unknown upload are not found; a draft moved past photos takes none", async () => {
    const { phone, draft } = await atPhotos();
    const { phone: other } = await atPhotos();
    const base = `/drafts/${draft.draftId}/videos`;
    const open = await phone.call("POST", base, { bytes: 4000, seconds: null });
    const id = (open.json as Progress).id;
    for (const [method, path] of [
      ["POST", base],
      ["GET", base],
      ["GET", `${base}/${id}`],
      ["POST", `${base}/${id}/complete`],
      ["DELETE", `${base}/${id}`],
    ] as const)
      expect(
        (
          await other.call(
            method,
            path,
            method === "POST" && path === base ? { bytes: 4000, seconds: null } : undefined,
          )
        ).status,
        `${method} ${path}`,
      ).toBe(404);
    expect((await putPart(other, `${base}/${id}/parts/0`, movie(4000))).status).toBe(404);
    const unknown = crypto.randomUUID();
    expect((await phone.call("GET", `${base}/${unknown}`)).status).toBe(404);
    expect((await putPart(phone, `${base}/${unknown}/parts/0`, movie(4000))).status).toBe(404);
    expect((await phone.call("POST", `${base}/${unknown}/complete`)).status).toBe(404);

    await putPart(phone, `${base}/${id}/parts/0`, movie(4000));
    const { draft: summary } = await walkTo(phone, draft, VILLAGE, { tick });
    expect(summary.card.kind).toBe("summary");
    expect((await phone.call("POST", `${base}/${id}/complete`)).error.fields[0]?.copyKey).toBe(
      "fieldError.video.notNow",
    );
    expect(await query`select 1 from video_upload where id = ${id}`).toEqual([]);
    expect((await phone.call("DELETE", `${base}/${id}`)).error.fields[0]?.copyKey).toBe("fieldError.video.notNow");
  });

  test("a fourth made whole while three were sent is refused at its end", async () => {
    const { phone, draft } = await atPhotos();
    const base = `/drafts/${draft.draftId}/videos`;
    for (let n = 0; n < 2; n += 1) {
      const one = await upload(phone, draft.draftId, movie(4000));
      await phone.call("POST", `${base}/${one.id}/complete`);
    }
    const [third, fourth] = [
      await upload(phone, draft.draftId, movie(4000)),
      await upload(phone, draft.draftId, movie(4000)),
    ];
    expect((await phone.call("POST", `${base}/${third.id}/complete`)).status).toBe(200);
    expect((await phone.call("POST", `${base}/${fourth.id}/complete`)).error.fields[0]?.copyKey).toBe(
      "fieldError.video.tooMany",
    );
  });
});

describe("a video sent as news", () => {
  test("is news by itself, reaches the officers with the report's own, and three a report stay the most", async () => {
    const { phone, draft } = await atPhotos();
    const film = async (draftId: string) => {
      const one = await upload(phone, draftId, movie(4000));
      return phone.call("POST", `/drafts/${draftId}/videos/${one.id}/complete`);
    };
    const now = async (draftId: string) => (await phone.call("GET", `/drafts/${draftId}`)).draft;
    const news = async () => {
      tick();
      const { draftId } = (await phone.call("POST", `/reports/${ticket}/follow-ups`)).json as { draftId: string };
      tick();
      const body = turn(await now(draftId), { kind: "editGroup", groupId: "photos" });
      return (await phone.call("POST", `/drafts/${draftId}/turns`, body)).draft;
    };
    const told = async () => {
      const own = (await phone.call("GET", `/reports/${ticket}`)).json as { tracking: { videoCount: number } };
      const staff = browser(fetchApi);
      staff.cookies.set("seeded_session", (SEEDED_SESSIONS[2] as { token: string }).token);
      const report = (await staff.call("GET", `/desk/reports/${ticket}`)).json as { videos: unknown[] };
      return [own.tracking.videoCount, report.videos.length];
    };
    expect((draft.card as { options: { id: string }[] }).options.map(({ id }) => id)).toEqual(["cannotSend"]);
    expect((await film(draft.draftId)).status).toBe(200);
    const filmed = await now(draft.draftId);
    expect((filmed.card as { options: { id: string }[] }).options.map(({ id }) => id)).toEqual(["continue"]);
    const ticket = await sendDraft(phone, filmed, VILLAGE, { tick });
    expect(await told()).toEqual([1, 1]);

    const open = await news();
    expect((await film(open.draftId)).status).toBe(200);
    // The button of a card drawn before the video was in: it goes on all the same, and the conversation says "Lanjut".
    tick();
    const on = await phone.call("POST", `/drafts/${open.draftId}/turns`, turn(open, { optionIds: ["cannotSend"] }));
    expect(on.draft.card).toMatchObject({
      kind: "summary",
      videos: 1,
      photos: { count: 0 },
      followUp: { changes: [] },
    });
    expect(on.draft.transcript.filter((line) => line.speaker === "reporter").at(-1)).toMatchObject({
      textMasked: "Lanjut",
    });
    tick();
    const sent = await phone.call("POST", `/drafts/${open.draftId}/send`, {
      revision: on.draft.revision,
      turnKey: crypto.randomUUID(),
    });
    expect(sent.status, JSON.stringify(sent.json)).toBe(201);
    expect(await told()).toEqual([2, 2]);
    // Each version tells the ones it brought, also with an officer's between the news and its video.
    const versions = async () =>
      ((await phone.call("GET", `/reports/${ticket}`)).json as { versions: object[] }).versions.map((one) => ({
        ...one,
        at: undefined,
      }));
    expect(await versions()).toMatchObject([
      { version: 2, photos: 0, videos: 1 },
      { version: 1, photos: 0, videos: 1 },
    ]);

    // The report's file of each version says so as well.
    const said = (version: number) => versionDetail(testDatabase(), ticket, version);
    expect([await said(1), await said(2)]).toMatchObject([
      { videos: 1, newVideos: 1 },
      { videos: 2, newVideos: 1 },
    ]);

    const more = await news();
    expect((await film(more.draftId)).status).toBe(200);
    const fourth = await phone.call("POST", `/drafts/${more.draftId}/videos`, { bytes: 4000, seconds: null });
    expect(fourth.error.fields[0]?.copyKey).toBe("fieldError.video.tooMany");
  });
});

describe("a video that finishes as its news is sent", () => {
  test("is refused once its draft went on, and one the version before left there goes to the report by the sweep", async () => {
    const { phone, draft } = await atPhotos();
    const { id } = await upload(phone, draft.draftId, movie(4000));
    const state = (to: string) => query`update report_draft set state = ${to} where id = ${draft.draftId}`;
    // The file is read; meanwhile the draft goes on.
    const late: ApiBindings = {
      ...bindings,
      photos: {
        ...bindings.photos,
        range: async (key, offset, length) => {
          await state("summary");
          return bindings.photos.range(key, offset, length);
        },
      },
    };
    const cookie = [...phone.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    const answer = await api.app.fetch(
      new Request(`http://localhost/api/drafts/${draft.draftId}/videos/${id}/complete`, {
        method: "POST",
        headers: { "x-client-address": phone.address, origin: TEST_ORIGIN, "x-respon-client": "1", cookie },
      }),
      late,
    );
    expect([answer.status, await answer.json()]).toMatchObject([
      422,
      { fields: [{ copyKey: "fieldError.video.notNow" }] },
    ]);
    expect(await query`select 1 from draft_video where draft_id = ${draft.draftId}`).toEqual([]);
    expect(await query`select 1 from video_upload where id = ${id}`).toEqual([]);

    await state("photos");
    await phone.call(
      "POST",
      `/drafts/${draft.draftId}/videos/${(await upload(phone, draft.draftId, movie(4000))).id}/complete`,
    );
    const ticket = await sendDraft(phone, (await phone.call("GET", `/drafts/${draft.draftId}`)).draft, VILLAGE, {
      tick,
    });
    tick();
    const { draftId } = (await phone.call("POST", `/reports/${ticket}/follow-ups`)).json as { draftId: string };
    await query`update draft_video set draft_id = ${draftId} where draft_id = ${draft.draftId}`;
    const held = async () =>
      (await query`select draft_id from draft_video where draft_id in (${draftId}, ${draft.draftId})`)[0];
    // News still being told keeps its own.
    await joinNewsVideos(testDatabase());
    expect(await held()).toEqual({ draft_id: draftId });
    await query`update report_draft set state = 'sent', fields = null, back_stack = null, ended_at = now(),
      end_reason = 'sent' where id = ${draftId}`;
    await joinNewsVideos(testDatabase());
    expect(await held()).toEqual({ draft_id: draft.draftId });
  });
});

describe("the store's ranges", () => {
  test("a key with no file has no range", async () => {
    expect(await bindings.photos.range(`videos/none/${crypto.randomUUID()}`, 0, 10)).toBeNull();
  });
});

describe("a range a player asks for", () => {
  test("a start and an end, a start alone, the last bytes, or none", () => {
    expect(rangeOf("bytes=0-99", 1000)).toEqual({ start: 0, end: 99 });
    expect(rangeOf("bytes=900-", 1000)).toEqual({ start: 900, end: 999 });
    expect(rangeOf("bytes=-100", 1000)).toEqual({ start: 900, end: 999 });
    expect(rangeOf("bytes=990-2000", 1000)).toEqual({ start: 990, end: 999 });
    expect(rangeOf("bytes=-2000", 1000)).toEqual({ start: 0, end: 999 });
    expect([
      rangeOf(undefined, 1000),
      rangeOf("bytes=-", 1000),
      rangeOf("bytes=5-1", 1000),
      rangeOf("items=0-1", 1000),
    ]).toEqual([null, null, null, null]);
  });
});
