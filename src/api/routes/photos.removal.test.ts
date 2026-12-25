import { describe, expect, test, vi } from "vitest";
import type { DraftBody } from "../../contract/draft";
import { LIMITS } from "../../domain/limits";
import { PRIVACY } from "../../domain/privacy";
import type { Database } from "../../platform/database";
import { runSweep } from "../../services/sweep";
import {
  browser,
  freshAddress,
  freshNumber,
  losesOnce,
  manualClock,
  query,
  testBindings,
  testBucket,
  testDatabase,
} from "../../testing/api";
import { type ExifValues, exifDateTime } from "../../testing/jpegs";
import { cameraJpeg } from "../../testing/photoBase";
import { turn, walkTo } from "../../testing/walk";
import { api } from "../app";
import type { ApiBindings } from "../context";

const clock = manualClock("2026-11-23T03:00:00.000Z");
const { bindings } = testBindings({}, { clock });
// A test may swap the database for one that loses a race; atPhotos puts the real one back.
let db: Database = testDatabase();
const fetchApi = (request: Request) => api.app.fetch(request, { ...bindings, db } satisfies ApiBindings);

// Desa Cot Seumiyong, Aceh Utara (WIB). Its outline's centre is the report's place.
const VILLAGE = "11.08.03.2031";
const HERE = { lat: 5.14705, lon: 97.0482 };
const WIB = 420;
const camera = { make: "Uji", model: "Kamera" };

const tick = () => clock.advance(4000);
const justNow = () => exifDateTime(clock.now() - 20_000, WIB);

async function atPhotos(number = freshNumber().typed, phone = browser(fetchApi), village = VILLAGE) {
  db = testDatabase();
  const started = await phone.call("POST", "/consent", {
    role: "citizen",
    name: "Uji Satu",
    number,
    privacyVersion: PRIVACY.version,
    agree: true,
  });
  const { draft } = await walkTo(phone, started.draft, village, {
    tick,
    stopAt: (current) => current.card.kind === "photos",
  });
  return { phone, draft, number };
}

type Device = { lat: number; lon: number; accuracy: number; readAt: number };

function photoForm(draft: DraftBody, bytes: Uint8Array, device: Device | null = null, turnKey = crypto.randomUUID()) {
  const form = new FormData();
  form.set("photo", new File([new Uint8Array(bytes)], "foto.jpg", { type: "image/jpeg" }));
  form.set("revision", String(draft.revision));
  form.set("turnKey", turnKey);
  if (device) for (const [name, value] of Object.entries(device)) form.set(name, String(value));
  else for (const name of ["lat", "lon", "accuracy", "readAt"]) form.set(name, "");
  return form;
}

const fix = (point = HERE, accuracy = 30, ageMs = 60_000): Device => ({
  ...point,
  accuracy,
  readAt: clock.now() - ageMs,
});
const photosOf = (draft: DraftBody) => (draft.card.kind === "photos" ? draft.card.photos : []);
const send = (
  phone: Awaited<ReturnType<typeof atPhotos>>["phone"],
  draft: DraftBody,
  values: ExifValues,
  device: Device | null = null,
) => phone.upload(`/drafts/${draft.draftId}/photos`, photoForm(draft, cameraJpeg(values), device));

describe("photos", () => {
  const takeBack = (
    phone: Awaited<ReturnType<typeof atPhotos>>["phone"],
    draft: DraftBody,
    photoId: string,
    turnKey = crypto.randomUUID(),
  ) => phone.call("DELETE", `/drafts/${draft.draftId}/photos/${photoId}`, { revision: draft.revision, turnKey });

  test("a photo sent by mistake is taken back with its file, and only by the one who sent it", async () => {
    const { phone, draft } = await atPhotos();
    const first = (await send(phone, draft, camera)).draft;
    const kept = (await send(phone, first, camera, fix())).draft;
    const [wrong, right] = photosOf(kept).map((photo) => photo.photoId) as [string, string];
    const stranger = browser(fetchApi);
    await stranger.call("POST", "/consent", {
      role: "citizen",
      name: "Uji Dua",
      number: freshNumber().typed,
      privacyVersion: PRIVACY.version,
      agree: true,
    });
    expect((await takeBack(stranger, kept, wrong)).status).toBe(404);
    expect((await takeBack(phone, kept, crypto.randomUUID())).status).toBe(404);
    expect((await takeBack(phone, first, wrong)).status).toBe(409);
    const key = crypto.randomUUID();
    const gone = await takeBack(phone, kept, wrong, key);
    expect(gone.status).toBe(200);
    expect(photosOf(gone.draft).map((photo) => photo.photoId)).toEqual([right]);
    expect(gone.draft.card).toMatchObject({ params: { count: 1, max: 10 } });
    // A retry replays; the key for another photo is refused.
    expect((await takeBack(phone, kept, wrong, key)).json).toEqual(gone.json);
    expect((await takeBack(phone, kept, right, key)).status).toBe(409);
    expect((await phone.file(`/drafts/${draft.draftId}/photos/${wrong}`)).status).toBe(404);
    await runSweep(bindings.db, bindings.photos, clock, bindings.log);
    expect(await testBucket().get(`photos/${draft.draftId}/${wrong}.jpg`)).toBeNull();
    expect(await testBucket().get(`photos/${draft.draftId}/${right}.jpg`)).not.toBeNull();
    const on = await phone.call(
      "POST",
      `/drafts/${draft.draftId}/turns`,
      turn(gone.draft, { kind: "answer", optionIds: ["continue"] }),
    );
    const late = await takeBack(phone, on.draft, right);
    expect([late.status, late.error.fields[0]?.copyKey]).toEqual([422, "fieldError.photo.notNow"]);
  });

  test("a photo is taken back once, and not past a limit", async () => {
    const { phone, draft } = await atPhotos();
    const kept = (await send(phone, draft, camera)).draft;
    const [only] = photosOf(kept).map((photo) => photo.photoId) as [string];
    db = losesOnce("delete from draft_photo");
    expect((await takeBack(phone, kept, only)).status).toBe(409);
    const key = crypto.randomUUID();
    db = losesOnce("delete from draft_photo", async (write) => void (await write()));
    const replayed = await takeBack(phone, kept, only, key);
    expect([replayed.status, photosOf(replayed.draft)]).toEqual([200, []]);
    await query`update rate_counter set count = 20 where limit_id = 'message.minute'`;
    expect((await takeBack(phone, replayed.draft, only)).status).toBe(429);
  });

  test("a cancelled draft takes its photos along, and the sweep deletes their files", async () => {
    const { phone, draft } = await atPhotos();
    const kept = await send(phone, draft, camera);
    const [photo] = await query<{
      store_key: string;
    }>`select store_key from draft_photo where draft_id = ${draft.draftId}`;
    const key = (photo as { store_key: string }).store_key;
    expect(await testBucket().get(key)).not.toBeNull();
    const asked = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(kept.draft, { kind: "cancel" }));
    await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(asked.draft, { kind: "confirm" }));
    expect(await query`select 1 from draft_photo where draft_id = ${draft.draftId}`).toHaveLength(0);
    expect(await query`select 1 from photo_removal where store_key = ${key}`).toHaveLength(1);
    const counts = await runSweep(bindings.db, bindings.photos, clock, bindings.log);
    expect(counts.photoFilesRemoved).toBeGreaterThanOrEqual(1);
    expect(await testBucket().get(key)).toBeNull();
    expect(await query`select 1 from photo_removal where store_key = ${key}`).toHaveLength(0);
  });

  test("a row that loses its race takes its file with it; a retry that won meanwhile replays", async () => {
    const { phone, draft } = await atPhotos();
    db = losesOnce("insert into draft_photo");
    const lost = await phone.upload(`/drafts/${draft.draftId}/photos`, photoForm(draft, cameraJpeg(camera)));
    expect(lost.status).toBe(409);
    expect(await query`select 1 from draft_photo where draft_id = ${draft.draftId}`).toHaveLength(0);
    expect(await query`select 1 from photo_removal where store_key like ${`photos/${draft.draftId}/%`}`).toHaveLength(
      0,
    );

    const key = crypto.randomUUID();
    // The same photo with the same key landed first: its own write runs, then this one loses. Its file cannot be dropped
    // either, which is not the reporter's to hear.
    vi.spyOn(bindings.photos, "delete").mockRejectedValueOnce(new Error("S3 503"));
    db = losesOnce("insert into draft_photo", async (write) => void (await write()));
    const fresh = (await phone.call("GET", `/drafts/${draft.draftId}`)).draft;
    const replayed = await phone.upload(
      `/drafts/${draft.draftId}/photos`,
      photoForm(fresh, cameraJpeg(camera), null, key),
    );
    expect(replayed.status).toBe(200);
    expect(photosOf(replayed.draft)).toHaveLength(1);
  });

  test("a photo for a draft not the caller's, past a limit, broken, or with its file gone is refused", async () => {
    const { phone, draft } = await atPhotos();
    const stranger = browser(fetchApi);
    await stranger.call("POST", "/consent", {
      role: "citizen",
      name: "Uji Dua",
      number: freshNumber().typed,
      privacyVersion: PRIVACY.version,
      agree: true,
    });
    expect(
      (await stranger.upload(`/drafts/${draft.draftId}/photos`, photoForm(draft, cameraJpeg(camera)))).status,
    ).toBe(404);

    // A file whose picture stops before its scan ends passes the checks and cannot be stripped.
    const whole = cameraJpeg({ ...camera, dateTime: justNow() });
    const cut = whole.subarray(0, whole.length - 4000);
    const broken = await phone.upload(`/drafts/${draft.draftId}/photos`, photoForm(draft, cut));
    expect(broken.error.fields[0]?.copyKey).toBe("fieldError.photo.broken");

    const kept = await send(phone, draft, camera);
    const photoId = photosOf(kept.draft)[0]?.photoId as string;
    const [row] = await query<{ store_key: string }>`select store_key from draft_photo where id = ${photoId}`;
    await testBucket().delete([(row as { store_key: string }).store_key]);
    expect((await phone.file(`/drafts/${draft.draftId}/photos/${photoId}`)).status).toBe(404);

    // The hourly limit of one address, reached by photos.
    const crowded = browser(fetchApi, freshAddress());
    const { draft: other } = await atPhotos(freshNumber().typed, crowded);
    const most = LIMITS["address.messages"].max;
    await query`insert into rate_counter (limit_id, subject_key, window_start, count)
      select limit_id, subject_key, window_start, ${most}::int from rate_counter
      where limit_id = 'address.messages' and window_start = (select max(window_start) from rate_counter where limit_id = 'address.messages')
      on conflict (limit_id, subject_key, window_start) do update set count = ${most}`;
    const limited = await crowded.upload(`/drafts/${other.draftId}/photos`, photoForm(other, cameraJpeg(camera)));
    expect(limited.status).toBe(429);
  });

  test("a camera time with no offset is read in the page's own zone when it sends one", async () => {
    const { phone, draft } = await atPhotos();
    const form = photoForm(draft, cameraJpeg({ ...camera, dateTime: exifDateTime(clock.now() - 20_000, 480) }));
    form.set("offset", "480");
    const kept = await phone.upload(`/drafts/${draft.draftId}/photos`, form);
    expect(photosOf(kept.draft)[0]).toMatchObject({
      timeSource: "photoData",
      takenAt: { utc: new Date(clock.now() - 20_000).toISOString() },
    });
  });

  test("a village picked by search with no outline gives photos no far badge", async () => {
    const [plain] = await query<{ code: string }>`
      select v.code from place_village v join place_snapshot s on s.id = v.snapshot_id and s.active
      where v.code <> ${VILLAGE} and v.regency_code = '11.08' order by v.code desc limit 1`;
    const code = (plain as { code: string }).code;
    await query`delete from place_village_shape where code = ${code}`;
    const { phone, draft } = await atPhotos(freshNumber().typed, browser(fetchApi), code);
    const kept = await send(phone, draft, camera, fix({ lat: 0.5, lon: 100 }));
    expect(photosOf(kept.draft)[0]).toMatchObject({ badge: "deviceGps", far: false });
  });

  test("the sweep removes the files of several photos in one batch", async () => {
    const { phone, draft } = await atPhotos();
    const one = await send(phone, draft, camera);
    await send(phone, one.draft, camera);
    const keys = (
      await query<{ store_key: string }>`select store_key from draft_photo where draft_id = ${draft.draftId}`
    ).map((photo) => photo.store_key);
    await query`delete from draft_photo where draft_id = ${draft.draftId}`;
    await runSweep(bindings.db, bindings.photos, clock, bindings.log);
    for (const key of keys) expect(await testBucket().get(key)).toBeNull();
  });
});
