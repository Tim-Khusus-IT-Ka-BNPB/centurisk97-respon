import { describe, expect, test } from "vitest";
import type { DraftBody } from "../../contract/draft";
import { readExif } from "../../domain/jpeg";
import { PRIVACY } from "../../domain/privacy";
import type { Database } from "../../platform/database";
import { browser, freshNumber, manualClock, query, TEST_ORIGIN, testBindings, testDatabase } from "../../testing/api";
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
const SIX_KM_NORTH = { lat: 5.20105, lon: 97.0482 };
const TWELVE_KM_NORTH = { lat: 5.25505, lon: 97.0482 };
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
  test("a camera photo with good device GPS shows that badge, its time with the zone, and the camera as time source", async () => {
    const { phone, draft } = await atPhotos();
    expect(draft.card).toMatchObject({ kind: "photos", photos: [], max: 10, options: [{ id: "cannotSend" }] });
    const kept = await send(phone, draft, { ...camera, dateTime: justNow() }, fix());
    expect(kept.status).toBe(200);
    expect(photosOf(kept.draft)).toEqual([
      {
        photoId: expect.any(String),
        badge: "deviceGps",
        far: false,
        takenAt: { utc: new Date(clock.now() - 20_000).toISOString(), zone: "WIB" },
        timeSource: "photoData",
        point: { lat: HERE.lat, lon: HERE.lon },
        accuracyM: 30,
      },
    ]);
    expect(kept.draft.card).toMatchObject({ params: { count: 1, max: 10 }, options: [{ id: "continue" }] });
    // With no camera time, the device reading's time is used.
    const second = await send(phone, kept.draft, camera, fix());
    expect(photosOf(second.draft)[1]).toMatchObject({ timeSource: "deviceGps" });
  });

  test("each refused photo gives its own message and the count does not change; two failures show the earlier row", async () => {
    const { phone, draft } = await atPhotos();
    const cases: [ExifValues, Device | null, string][] = [
      [{ dateTime: justNow() }, null, "notCamera"],
      [{ ...camera, dateTime: exifDateTime(clock.now() - 6 * 60_000, WIB) }, null, "notFresh"],
      [{ ...camera, dateTime: justNow(), point: SIX_KM_NORTH }, fix(), "farFromDevice"],
      [{ dateTime: exifDateTime(clock.now() - 6 * 60_000, WIB) }, null, "notCamera"],
    ];
    for (const [values, device, rule] of cases) {
      const refused = await send(phone, draft, values, device);
      expect(refused.status, rule).toBe(422);
      expect(refused.error.fields).toEqual([{ fieldId: "photo", copyKey: `fieldError.photo.${rule}`, params: {} }]);
    }
    const png = new FormData();
    png.set("photo", new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "x.png", { type: "image/png" }));
    png.set("revision", String(draft.revision));
    png.set("turnKey", crypto.randomUUID());
    expect((await phone.upload(`/drafts/${draft.draftId}/photos`, png)).error.fields[0]?.copyKey).toBe(
      "fieldError.photo.notCamera",
    );
    expect(await query`select 1 from draft_photo where draft_id = ${draft.draftId}`).toHaveLength(0);
  });

  test("weak GPS and no place in the photo keeps it without a place; the summary counts what the database holds", async () => {
    const { phone, draft } = await atPhotos();
    const first = await send(phone, draft, camera, fix(HERE, 1500));
    expect(photosOf(first.draft)[0]).toMatchObject({
      badge: "none",
      point: null,
      accuracyM: null,
      timeSource: "upload",
    });
    const second = await send(phone, first.draft, { ...camera, point: HERE });
    expect(photosOf(second.draft)[1]).toMatchObject({
      badge: "photoData",
      point: { lat: expect.closeTo(HERE.lat, 4) },
    });
    const summary = await phone.call(
      "POST",
      `/drafts/${draft.draftId}/turns`,
      turn(second.draft, { optionIds: ["continue"] }),
    );
    expect(summary.draft.card.kind).toBe("summary");
    const [counted] = await query<{ count: number; with_place: number }>`
      select count(*) as count, count(lat) as with_place from draft_photo where draft_id = ${draft.draftId}`;
    expect(summary.draft.card.kind === "summary" && summary.draft.card.photos).toEqual({
      count: counted?.count,
      withPlace: counted?.with_place,
    });
    expect(counted).toEqual({ count: 2, with_place: 1 });
  });

  test("a photo 12 km from the report's place is kept with the far badge", async () => {
    const { phone, draft } = await atPhotos();
    const far = await send(phone, draft, camera, fix(TWELVE_KM_NORTH));
    expect(photosOf(far.draft)[0]).toMatchObject({ badge: "deviceGps", far: true });
  });

  test("a phone clock in another zone, a network abroad, or a jump is marked on the photo, never refused (D11)", async () => {
    const { phone, draft } = await atPhotos();
    const first = photoForm(draft, cameraJpeg(camera), fix());
    first.set("zone", "Asia/Makassar");
    const kept = await phone.upload(`/drafts/${draft.draftId}/photos`, first);
    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    tick();
    // About 111 km north a minute later, from a network the edge reads as Singapore.
    const second = photoForm(kept.draft, cameraJpeg(camera), fix({ lat: HERE.lat + 1, lon: HERE.lon }, 30, 0));
    second.set("zone", "Asia/Jakarta");
    const headers = {
      "x-client-address": phone.address,
      origin: TEST_ORIGIN,
      "x-respon-client": "1",
      "x-client-country": "SG",
      cookie: [...phone.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
    };
    const jumped = await fetchApi(
      new Request(`http://localhost/api/drafts/${draft.draftId}/photos`, {
        method: "POST",
        headers,
        body: second,
      }),
    );
    expect(jumped.status).toBe(200);
    tick();
    // A photo with a phone in the place's own zone, near the last one, raises no doubt.
    const calm = photoForm(
      (await jumped.json()) as DraftBody,
      cameraJpeg(camera),
      fix({ lat: HERE.lat + 1, lon: HERE.lon }),
    );
    calm.set("zone", "Asia/Jakarta");
    expect((await phone.upload(`/drafts/${draft.draftId}/photos`, calm)).status).toBe(200);
    expect(
      await query`select gps_doubts from draft_photo where draft_id = (select id from report_draft where id = ${draft.draftId})
        order by received_at, id`,
    ).toEqual([{ gps_doubts: ["zone"] }, { gps_doubts: ["abroad", "jump"] }, { gps_doubts: null }]);
  });

  test("the 10th photo is kept, an 11th is refused, and the two step endings need photos or none", async () => {
    const { phone, draft } = await atPhotos();
    // The walk to the photo step spent most of this minute's messages.
    clock.advance(60_000);
    expect(
      (await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, { optionIds: ["continue"] }))).status,
    ).toBe(409);
    let current = draft;
    for (let n = 1; n <= 10; n++) {
      const kept = await send(phone, current, camera);
      expect(kept.status, `photo ${n}`).toBe(200);
      current = kept.draft;
    }
    expect(photosOf(current)).toHaveLength(10);
    const eleventh = await send(phone, current, camera);
    expect(eleventh.error.fields[0]?.copyKey).toBe("fieldError.photo.tooMany");
    expect(
      (await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(current, { optionIds: ["cannotSend"] }))).status,
    ).toBe(409);
    const done = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(current, { optionIds: ["continue"] }));
    expect(done.draft.card.kind).toBe("summary");
    expect((await send(phone, done.draft, camera)).error.fields[0]?.copyKey).toBe("fieldError.photo.notNow");
  });

  test("a photo wish typed at the review opens the photos again; typed anywhere else it is read as the story", async () => {
    const { phone, draft } = await atPhotos();
    const typed = (current: typeof draft, text: string) =>
      phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(current, { kind: "freeText", text }));
    const elsewhere = await typed(draft, "mau kirim foto");
    expect(elsewhere.status).toBe(200);
    expect(elsewhere.draft.card.kind).toBe("photos");
    const skipped = await phone.call(
      "POST",
      `/drafts/${draft.draftId}/turns`,
      turn(elsewhere.draft, { optionIds: ["cannotSend"] }),
    );
    expect(skipped.draft.card.kind).toBe("summary");
    const reopened = await typed(skipped.draft, "Saya mau foto kok gabisa?");
    expect(reopened.status).toBe(200);
    expect(reopened.draft.card.kind).toBe("photos");
    expect(reopened.draft.transcript.at(-2)).toMatchObject({
      speaker: "reporter",
      textMasked: "Saya mau foto kok gabisa?",
    });
    // A line that tells more is read first: the figure is in the report when the photos open.
    clock.advance(60_000);
    const skip = { optionIds: ["cannotSend"] };
    const again = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(reopened.draft, skip));
    let told = await typed(again.draft, "Ada 2 orang luka, saya mau kirim foto");
    expect(told.draft.transcript).toContainEqual(expect.objectContaining({ copyKey: "reply.noted" }));
    // Someone hurt is asked about first.
    while (told.draft.card.kind === "choice")
      told = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(told.draft, { optionIds: ["unknown"] }));
    expect(told.draft.card.kind).toBe("photos");
    const review = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(told.draft, skip));
    expect(JSON.stringify(review.draft.card)).toMatch(
      /"fieldId":"injured","state":"value","value":{"kind":"count","count":2}/,
    );
  });

  test("a stored file opens for its own device only, and carries none of the photo's metadata", async () => {
    const { phone, draft, number } = await atPhotos();
    const kept = await send(phone, draft, { ...camera, point: HERE, dateTime: justNow() });
    const photoId = photosOf(kept.draft)[0]?.photoId as string;
    const path = `/drafts/${draft.draftId}/photos/${photoId}`;
    const own = await phone.file(path);
    expect(own.status).toBe(200);
    expect(own.headers.get("content-type")).toBe("image/jpeg");
    expect(own.headers.get("cache-control")).toBe("private, no-store");
    expect(own.headers.get("x-content-type-options")).toBe("nosniff");
    expect(readExif(own.bytes)).toBeNull();
    expect((await browser(fetchApi).file(path)).status).toBe(404);
    const other = browser(fetchApi);
    await other.call("POST", "/consent", {
      role: "citizen",
      name: "Uji Satu",
      number,
      privacyVersion: PRIVACY.version,
      agree: true,
    });
    expect((await other.file(path)).status).toBe(404);
    expect((await phone.file(`/drafts/${draft.draftId}/photos/${crypto.randomUUID()}`)).status).toBe(404);
    expect((await phone.file(`/drafts/${draft.draftId}/photos/not-an-id`)).status).toBe(400);
  });

  test("a retry with the same key replays, the key with another photo is refused, and an old revision is told it changed", async () => {
    const { phone, draft } = await atPhotos();
    const key = crypto.randomUUID();
    const bytes = cameraJpeg(camera);
    const first = await phone.upload(`/drafts/${draft.draftId}/photos`, photoForm(draft, bytes, null, key));
    const again = await phone.upload(`/drafts/${draft.draftId}/photos`, photoForm(draft, bytes, null, key));
    expect(again.json).toEqual(first.json);
    const other = await phone.upload(
      `/drafts/${draft.draftId}/photos`,
      photoForm(draft, cameraJpeg({ make: "Lain" }), null, key),
    );
    // The first photo stands; the page is handed the draft as it is now.
    expect([other.status, other.error.error.code]).toEqual([409, "turn.keyReused"]);
    const stale = await phone.upload(`/drafts/${draft.draftId}/photos`, photoForm(draft, bytes));
    expect(stale.status).toBe(409);
    expect(await query`select 1 from draft_photo where draft_id = ${draft.draftId}`).toHaveLength(1);
  });
});
