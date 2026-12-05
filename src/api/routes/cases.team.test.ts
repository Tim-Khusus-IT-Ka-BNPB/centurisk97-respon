import { beforeAll, describe, expect, test, vi } from "vitest";
import { windowStart } from "../../domain/limits";
import { hmacKey } from "../../platform/keys";
import { browser, freshNumber, fromBrowser, query, testBucket, testDatabase } from "../../testing/api";
import {
  bindings,
  clock,
  DESK,
  evacuee,
  fetchApi,
  fields,
  findVillages,
  HOUSE,
  idOf,
  opened,
  PROVINCE,
  photoForm,
  REGENCY,
  SHELTER,
  save,
  sent,
  staff,
  sumut,
  tick,
  view,
} from "../../testing/cases";
import { exifDateTime } from "../../testing/jpegs";
import { cameraJpeg } from "../../testing/photoBase";
import { api } from "../app";
import type { ApiBindings } from "../context";

vi.setConfig({ testTimeout: 90_000 });

beforeAll(findVillages);

describe("the team", () => {
  test("a member joins by a one-time link, fills records, and never keeps the file", async () => {
    const { fileId } = await opened();
    const added = await staff(REGENCY).call("POST", `/cases/${fileId}/members`, {
      name: " Uji  Anggota ",
      number: "0800 1111 0001",
    });
    expect(added.status, JSON.stringify(added.json)).toBe(200);
    const { memberId, link } = added.json as { memberId: string; link: string };
    expect(link).toMatch(/^http:\/\/localhost:\d+\/cases\/join\/[0-9a-f]{32}$/);
    const token = link.slice(-32);
    const member = browser(fetchApi);
    expect((await member.call("GET", `/cases/${fileId}`)).status).toBe(401);
    const joined = await member.call("POST", `/case-links/${token}`);
    expect([joined.status, joined.json]).toEqual([200, { fileId }]);
    expect(member.cookies.get("case_access")).toMatch(/^[0-9a-f]{64}$/);
    const twice = await browser(fetchApi).call("POST", `/case-links/${token}`);
    expect([twice.status, twice.error.error.code]).toEqual([404, "cases.linkUsed"]);
    const mine = await view(fileId, member);
    expect(mine).toMatchObject({ access: "team", members: [] });
    expect((await save(fileId, HOUSE, member)).status).toBe(200);
    expect((await view(fileId)).records[0]?.by).toBe("Uji Anggota");
    expect((await member.call("POST", `/cases/${fileId}/fields`, { fields: {}, revision: 0 })).status).toBe(401);
    const other = await opened();
    expect((await member.call("GET", `/cases/${other.fileId}`)).status).toBe(404);
    expect((await save("0000000000000000", HOUSE, member)).status).toBe(404);
    expect((await save(other.fileId, HOUSE, member)).status).toBe(404);
    const team = (await view(fileId)).members;
    expect(team).toEqual([
      {
        id: memberId,
        name: "Uji Anggota",
        number: "+6280011110001",
        active: true,
        linkPending: false,
        linkExpired: false,
      },
    ]);
    const renewed = await staff(REGENCY).call("POST", `/cases/${fileId}/members/${memberId}/link`);
    expect((renewed.json as { link: string }).link).not.toBe(link);
    expect((await view(fileId)).members[0]?.linkPending).toBe(true);
    expect((await staff(REGENCY).call("POST", `/cases/${fileId}/members/${memberId}/remove`)).status).toBe(200);
    expect((await member.call("GET", `/cases/${fileId}`)).status).toBe(401);
    expect((await staff(REGENCY).call("POST", `/cases/${fileId}/members/${memberId}/remove`)).status).toBe(404);
    expect((await staff(REGENCY).call("POST", `/cases/${fileId}/members/${memberId}/link`)).status).toBe(404);
    const nameless = await staff(REGENCY).call("POST", `/cases/${fileId}/members`, { name: "U", number: "12" });
    expect(fields(nameless)).toEqual(["name", "number"]);
    expect((await member.call("GET", `/cases/${fileId}`, undefined)).status).toBe(401);
    const forged = browser(fetchApi);
    forged.cookies.set("case_access", "zz");
    expect((await forged.call("GET", `/cases/${fileId}`)).status).toBe(401);
    clock.advance(31 * 24 * 3_600_000);
    const late = await staff(REGENCY).call("POST", `/cases/${fileId}/members`, {
      name: "Uji Telat",
      number: "0800 1111 0002",
    });
    const lateToken = (late.json as { link: string }).link.slice(-32);
    const lateId = (late.json as { memberId: string }).memberId;
    const stateOf = async () => (await view(fileId)).members.find((one) => one.id === lateId);
    expect(await stateOf()).toMatchObject({ linkPending: true, linkExpired: false });
    clock.advance(31 * 24 * 3_600_000);
    expect(await stateOf()).toMatchObject({ linkPending: false, linkExpired: true });
    expect((await browser(fetchApi).call("POST", `/case-links/${lateToken}`)).status).toBe(404);
    // A new link for them works where the old one no longer does.
    const again = await staff(REGENCY).call("POST", `/cases/${fileId}/members/${lateId}/link`);
    expect(await stateOf()).toMatchObject({ linkPending: true, linkExpired: false });
    const fresh = browser(fetchApi);
    expect((await fresh.call("POST", `/case-links/${(again.json as { link: string }).link.slice(-32)}`)).status).toBe(
      200,
    );
    expect((await fresh.call("GET", `/cases/${fileId}`)).status).toBe(200);
  });
});

describe("a member's cookie", () => {
  test("is Secure only where the site is https: WebKit drops a Secure cookie over plain http", async () => {
    const { fileId } = await opened();
    const exchanged = async (origin: string) => {
      const added = await staff(REGENCY).call("POST", `/cases/${fileId}/members`, {
        name: "Uji Kuki",
        number: freshNumber().typed,
      });
      const token = (added.json as { link: string }).link.slice(-32);
      const answer = await api.app.fetch(
        new Request(`http://localhost/api/case-links/${token}`, {
          method: "POST",
          headers: { ...fromBrowser, origin, "x-respon-client": "1" },
        }),
        {
          ...bindings,
          settings: { ...bindings.settings, appOrigin: origin },
          db: testDatabase(),
        } satisfies ApiBindings,
      );
      expect(answer.status).toBe(200);
      return answer.headers.get("set-cookie") ?? "";
    };
    expect(await exchanged("http://localhost:5173")).not.toMatch(/;\s*Secure/i);
    expect(await exchanged("https://respon.example.test")).toMatch(/;\s*Secure/i);
    expect(await exchanged("https://respon.bnpb.go.id")).toMatch(/^__Host-case_access=/);
  });
});

describe("other readers", () => {
  test("BNPB reads personal values masked until it shows one, each showing logged; and may take a member off", async () => {
    const { fileId } = await opened();
    const shelter = idOf(await save(fileId, SHELTER));
    const person = idOf(await save(fileId, evacuee(shelter)));
    const added = await staff(REGENCY).call("POST", `/cases/${fileId}/members`, {
      name: "Uji Anggota",
      number: "0800 1111 0003",
    });
    const bnpb = await view(fileId, staff(DESK));
    expect(bnpb.access).toBe("bnpb");
    expect(bnpb.records.find((one) => one.id === person)?.personal).toEqual({
      name: "U*** D***",
      phone: "**********0001",
      nik: "************0001",
    });
    expect(bnpb.members[0]?.number).toBe("**********0003");
    const shown = await staff(DESK).call("POST", `/cases/${fileId}/records/${person}/reveal`);
    expect(shown.json).toEqual({ personal: { name: "Uji Dua", phone: "+6280000000001", nik: "3201010101010001" } });
    expect((await staff(REGENCY).call("POST", `/cases/${fileId}/records/${person}/reveal`)).status).toBe(403);
    expect((await staff(DESK).call("POST", `/cases/${fileId}/records/0123456789abcdef/reveal`)).status).toBe(404);
    // A record is shown in full only through its own file.
    const other = (await opened()).fileId;
    expect((await staff(DESK).call("POST", `/cases/${other}/records/${person}/reveal`)).status).toBe(404);
    const log = await query<{ action: string; who_id: string }>`
      select action, who_id from case_access where file_id = ${fileId} and action = 'reveal'`;
    expect(log).toEqual([{ action: "reveal", who_id: "staff-desk-1" }]);
    expect((await save(fileId, HOUSE, staff(DESK))).status).toBe(403);
    const memberId = (added.json as { memberId: string }).memberId;
    expect((await staff(DESK).call("POST", `/cases/${fileId}/members/${memberId}/remove`)).status).toBe(200);
    expect((await staff(DESK).call("POST", `/cases/${fileId}/fields`, { fields: {}, revision: 0 })).status).toBe(403);
    expect(
      (await staff(DESK).call("POST", `/cases/${fileId}/nil`, { metric: "dead", nil: true, revision: 0 })).status,
    ).toBe(403);
    expect(
      (await staff(DESK).call("POST", `/cases/${fileId}/members`, { name: "Uji", number: "0800 1111 0004" })).status,
    ).toBe(403);
    expect((await staff(DESK).call("POST", `/cases/${fileId}/members/${memberId}/link`)).status).toBe(403);
    expect(
      (await staff(REGENCY).call("POST", "/cases/0000000000000000/fields", { fields: {}, revision: 0 })).status,
    ).toBe(404);
    expect((await staff(DESK).call("POST", "/cases/0000000000000000/members/0123456789abcdef/remove")).status).toBe(
      404,
    );
    expect((await staff(PROVINCE).call("POST", `/cases/${fileId}/members/${memberId}/remove`)).status).toBe(404);
  });

  test("a province reads its regencies' totals only; another region nothing", async () => {
    const ticket = await sent(sumut);
    await query`insert into case_file (id, ticket_number, regency_code, opened_by, opened_at)
      values ('1200000000000001', ${ticket}, ${sumut.slice(0, 5)}, 'Uji', ${new Date(clock.now())})`;
    await query`insert into case_record (id, file_id, kind, seq, data, personal, by_label, created_at, updated_at)
      values ('1200000000000002', '1200000000000001', 'house', 1, ${JSON.stringify({ damage: "heavy" })}, '{}', 'Uji',
        ${new Date(clock.now())}, ${new Date(clock.now())})`;
    const province = await view("1200000000000001", staff(PROVINCE));
    expect(province).toMatchObject({ access: "province", records: [], members: [], recap: { housesHeavy: 1 } });
    expect((await staff(REGENCY).call("GET", "/cases/1200000000000001")).status).toBe(404);
    expect((await staff(PROVINCE).call("GET", "/cases/0000000000000000")).status).toBe(404);
  });
});

describe("photos", () => {
  test("of a record from a camera, placed by the phone or the photo, a face only where asked", async () => {
    const { fileId } = await opened();
    const house = idOf(await save(fileId, HOUSE));
    const upload = (form: FormData, record = house, phone = staff(REGENCY)) => {
      tick();
      return phone.upload(`/cases/${fileId}/records/${record}/media`, form);
    };
    const fix = { lat: "5.14705", lon: "97.0482", accuracy: "20", readAt: String(clock.now()) };
    expect((await upload(photoForm(fix))).status).toBe(200);
    expect((await upload(photoForm({}, { point: { lat: 5.15, lon: 97.05 } }))).status).toBe(200);
    expect((await upload(photoForm({}, { dateTime: undefined }))).status).toBe(200);
    const file = await view(fileId);
    expect(file.records[0]).toMatchObject({
      media: [{ badge: "gps" }, { badge: "exif" }, { badge: "none" }],
      missingPhotos: { photo: 0, face: 0 },
      shownPoint: { lat: 5.14705, lon: 97.0482 },
      flags: [],
    });
    const refused = await upload(photoForm({ face: "1" }));
    expect([refused.status, refused.error.fields[0]?.copyKey]).toEqual([422, "fieldError.photo.faceNotAsked"]);
    const plain = new FormData();
    plain.set("photo", new File([new Uint8Array(cameraJpeg())], "foto.jpg", { type: "image/jpeg" }));
    expect((await upload(plain)).error.fields[0]?.copyKey).toBe("fieldError.photo.notCamera");
    const tiny = new FormData();
    tiny.set("photo", new File([new Uint8Array([1, 2, 3])], "foto.jpg", { type: "image/jpeg" }));
    expect((await upload(tiny)).error.fields[0]?.copyKey).toBe("fieldError.photo.proofFormat");
    const cut = new FormData();
    const whole = cameraJpeg({ make: "Uji", model: "Kamera", dateTime: exifDateTime(clock.now(), 420) });
    cut.set("photo", new File([new Uint8Array(whole.subarray(0, 1200))], "foto.jpg", { type: "image/jpeg" }));
    expect((await upload(cut)).error.fields[0]?.copyKey).toBe("fieldError.photo.broken");
    expect((await upload(photoForm(), house, staff(DESK))).status).toBe(403);
    for (let n = 3; n < 6; n += 1) expect((await upload(photoForm())).status).toBe(200);
    expect((await upload(photoForm())).error.fields[0]?.copyKey).toBe("fieldError.photo.proofTooMany");
    expect((await upload(photoForm(), "0123456789abcdef")).status).toBe(404);
    const shelter = idOf(await save(fileId, SHELTER));
    const person = idOf(await save(fileId, evacuee(shelter)));
    expect((await upload(photoForm({ face: "1" }), person)).status).toBe(200);
    const face = (await view(fileId)).records.find((one) => one.id === person);
    expect(face).toMatchObject({ media: [{ kind: "face" }], missingPhotos: { face: 0 } });
    const mediaId = file.records[0]?.media[0]?.id as string;
    const read = await staff(REGENCY).file(`/cases/${fileId}/media/${mediaId}`);
    expect([read.status, read.headers.get("content-type")]).toEqual([200, "image/jpeg"]);
    expect((await staff(PROVINCE).file(`/cases/${fileId}/media/${mediaId}`)).status).toBe(404);
    expect((await staff(REGENCY).file(`/cases/${fileId}/media/${crypto.randomUUID()}`)).status).toBe(404);
    expect((await staff(REGENCY).file(`/cases/0000000000000000/media/${mediaId}`)).status).toBe(404);
    await testBucket().delete([`cases/${fileId}/${mediaId}.jpg`]);
    expect((await staff(REGENCY).file(`/cases/${fileId}/media/${mediaId}`)).status).toBe(404);
    const logged = await query<{
      n: number;
    }>`select count(*) as n from case_access where file_id = ${fileId} and action = 'media'`;
    expect(logged[0]?.n).toBe(1);
  });
});

describe("a closed file", () => {
  test("takes no record, value or mark", async () => {
    const { fileId } = await opened();
    const house = idOf(await save(fileId, HOUSE));
    await query`update case_file set status = 'proposed' where id = ${fileId}`;
    const closed = (answer: { status: number; error: { error: { code: string } } }) => [
      answer.status,
      answer.error.error.code,
    ];
    expect(closed(await save(fileId, HOUSE))).toEqual([409, "cases.closed"]);
    expect(closed(await staff(REGENCY).call("POST", `/cases/${fileId}/fields`, { fields: {}, revision: 0 }))).toEqual([
      409,
      "cases.closed",
    ]);
    expect(
      closed(await staff(REGENCY).call("POST", `/cases/${fileId}/nil`, { metric: "dead", nil: true, revision: 0 })),
    ).toEqual([409, "cases.closed"]);
    expect((await view(fileId)).file.status).toBe("proposed");
    void house;
  });
});

describe("limits", () => {
  test("a desk account over its hour is refused on the file too", async () => {
    const { fileId } = await opened();
    const key = await hmacKey(bindings.settings.keyHmacSecret, "subject", "staff:staff-desk-1");
    const window = new Date(windowStart("clockHour", clock.now()));
    await query`insert into rate_counter (limit_id, subject_key, window_start, count)
      values ('desk.write', ${key}, ${window}, 120), ('desk.read', ${key}, ${window}, 1200)
      on conflict (limit_id, subject_key, window_start) do update set count = excluded.count`;
    expect((await staff(DESK).call("GET", "/desk/cases")).status).toBe(429);
    expect((await staff(DESK).call("POST", `/cases/${fileId}/members/0123456789abcdef/remove`)).status).toBe(429);
  });
});
