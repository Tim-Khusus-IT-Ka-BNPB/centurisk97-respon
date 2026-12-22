import { describe, expect, test } from "vitest";
import { placeResultsSchema } from "../../contract/card";
import { LIMITS, windowStart } from "../../domain/limits";
import { addressBucket } from "../../platform/address";
import { hmacKey } from "../../platform/keys";
import { browser, failingDatabase, manualClock, query, testBindings } from "../../testing/api";
import { api } from "../app";
import type { ApiBindings } from "../context";

const clock = manualClock("2026-11-23T03:00:00.000Z");
const { bindings, lines } = testBindings({}, { clock });

const phoneWith = (with_: ApiBindings) => browser((request: Request) => api.app.fetch(request, with_));
const search = (path: string, with_: ApiBindings = bindings) => phoneWith(with_).call("GET", path);
type Results = { items: { level: string; code: string; name: string }[]; total: number; cut: boolean };
const results = (json: unknown) => placeResultsSchema.parse(json) as Results;

describe("place search across the country", () => {
  test("a name shared by many places lists 10, districts before villages, with the total and the cut flag", async () => {
    const answer = await search("/places/search?q=Sukamaju");
    expect(answer.status).toBe(200);
    const body = results(answer.json);
    expect(body.total).toBe(72);
    expect(body.cut).toBe(true);
    expect(body.items).toHaveLength(10);
    expect(body.items.map((item) => item.level)).toEqual(["district", ...Array(9).fill("village")]);
    expect(answer.json).toMatchObject({ dataDate: "2026-10-25" });
  });

  test("every typed word must match, in any order", async () => {
    const body = results((await search("/places/search?q=utara%20aceh")).json);
    expect(body.items[0]).toMatchObject({ level: "regency", code: "11.08", name: "Aceh Utara" });
    const narrowed = results((await search("/places/search?q=sukamaju%20luwu")).json);
    expect(narrowed.total).toBeLessThan(72);
    expect(narrowed.items.every((item) => item.code.startsWith("73.22"))).toBe(true);
  });

  test("a regency whose name starts with the first word is listed before one that only holds it", async () => {
    const body = results((await search("/places/search?q=kota%20tual")).json);
    expect(body.items[0]).toMatchObject({ level: "regency", name: "Kota Tual" });
  });

  test("a regency's or district's name mistyped is asked about, its places listed", async () => {
    for (const [typed, meant] of [
      ["sukamajo", "Sukamaju"],
      ["sukmaju", "Sukamaju"],
      ["sukamaaju", "Sukamaju"],
      // Two letters swapped, and two slips in a long word.
      ["bandnug", "Bandung"],
      ["pekanbaur", "Pekanbaru"],
      ["plaembnag", "Palembang"],
    ]) {
      const body = placeResultsSchema.parse((await search(`/places/search?q=${typed}`)).json);
      expect(body.suggestion, typed).toEqual({ text: meant, listed: true });
      expect(body.similar, typed).toBeUndefined();
      expect(body.items[0]?.name.toLowerCase(), typed).toContain((meant as string).toLowerCase());
    }
    // The rest of the words stay, short names as their full ones.
    expect((await search("/places/search?q=bdg%20sukamajo")).json).toMatchObject({
      suggestion: { text: "Bandung Sukamaju", listed: true },
    });
  });

  test("a word that only begins a name finds it, and asks whether that name was meant", async () => {
    const begun = placeResultsSchema.parse((await search("/places/search?q=palemb")).json);
    expect(begun.items[0]).toMatchObject({ level: "regency", code: "16.71" });
    expect(begun.suggestion).toEqual({ text: "Palembang", listed: false });
    // A whole name is not asked about.
    expect(placeResultsSchema.parse((await search("/places/search?q=palembang")).json).suggestion).toBeNull();
  });

  test("an old spelling or a slip in a village's name still finds the place, said to be a close match", async () => {
    for (const typed of ["soekamadjoe"]) {
      const body = placeResultsSchema.parse((await search(`/places/search?q=${typed}`)).json);
      expect(body.similar, typed).toBe(true);
      expect(body.items[0]?.name.toLowerCase(), typed).toContain("sukamaju");
    }
    // Found as typed, it is not called close.
    expect(placeResultsSchema.parse((await search("/places/search?q=sukamaju")).json).similar).toBeUndefined();
    // A word too short to bend is matched as typed.
    expect((await search("/places/search?q=xqz%20sukamajo")).json).toMatchObject({ total: 0, similar: false });
  });

  test("a short name finds its full name too, and says what it was read as", async () => {
    const bdg = placeResultsSchema.parse((await search("/places/search?q=bdg")).json);
    expect(bdg.items.slice(0, 2).map((item) => [item.level, item.code])).toEqual([
      ["regency", "32.04"],
      ["regency", "32.73"],
    ]);
    expect(bdg).toMatchObject({ readAs: "Bandung" });
    expect(bdg.similar).toBeUndefined();
    const pku = placeResultsSchema.parse((await search("/places/search?q=pku")).json);
    expect(pku.items[0]).toMatchObject({ level: "regency", code: "14.71" });
    expect(placeResultsSchema.parse((await search("/places/search?q=sukamaju")).json).readAs).toBeNull();
  });

  test("a city's nickname, a short name mistyped, or one texted without vowels finds the city", async () => {
    const nickname = placeResultsSchema.parse((await search("/places/search?q=kota%20kembang")).json);
    expect(nickname.readAs).toBe("Bandung");
    expect(nickname.items.slice(0, 2).map((item) => item.code)).toEqual(["32.04", "32.73"]);
    const texted = placeResultsSchema.parse((await search("/places/search?q=plmbng")).json);
    expect(texted.suggestion).toEqual({ text: "Palembang", listed: true });
    expect(texted.items[0]).toMatchObject({ level: "regency", code: "16.71" });
    expect((await search("/places/search?q=bdgg")).json).toMatchObject({
      suggestion: { text: "Bandung", listed: true },
    });
  });

  test("a province of one word keeps the search in it too, alone or beside a place", async () => {
    const alone = placeResultsSchema.parse((await search("/places/search?q=gorontalo")).json);
    expect(alone.items.length).toBeGreaterThan(0);
    expect(alone.items.every((item) => item.provinceName === "Gorontalo")).toBe(true);
    const beside = placeResultsSchema.parse((await search("/places/search?q=pekanbaru%20riau")).json);
    expect(beside.items[0]).toMatchObject({ level: "regency", code: "14.71" });
    expect(beside.items.every((item) => item.provinceName === "Riau")).toBe(true);
  });

  test("a province, short or written out, keeps the search in it", async () => {
    const full = placeResultsSchema.parse((await search("/places/search?q=bandung%20jawa%20barat")).json);
    expect(full.total).toBeGreaterThan(0);
    expect(full.items.every((item) => item.provinceName === "Jawa Barat")).toBe(true);
    expect(full.readAs).toBeNull();
    const short = placeResultsSchema.parse((await search("/places/search?q=bdg%20jabar")).json);
    expect(short).toMatchObject({ total: full.total, readAs: "Bandung, Jawa Barat" });
    // A province alone lists its regencies first.
    const province = placeResultsSchema.parse((await search("/places/search?q=jabar")).json);
    expect(province.items.every((item) => item.level === "regency" && item.provinceName === "Jawa Barat")).toBe(true);
    // No Bandung in Jawa Timur, not even spelled close.
    expect((await search("/places/search?q=bandung%20jatim")).json).toMatchObject({
      total: 0,
      similar: false,
      readAs: "Jawa Timur",
    });
  });

  test("no match answers an empty list, not an error", async () => {
    const answer = await search("/places/search?q=zzqx");
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({ items: [], total: 0, cut: false });
  });

  test("a query of one letter words names no place", async () => {
    expect((await search("/places/search?q=a%20b%20c")).json).toMatchObject({ items: [], total: 0 });
  });

  test("a query under 3 or over 60 characters is refused naming the field", async () => {
    const short = await search("/places/search?q=su");
    expect(short.status).toBe(422);
    expect(short.error.fields).toEqual([{ fieldId: "q", copyKey: "fieldError.query.tooShort", params: {} }]);
    const long = await search(`/places/search?q=${"a".repeat(61)}`);
    expect(long.error.fields[0]?.copyKey).toBe("fieldError.query.tooLong");
    expect((await search(`/places/search?q=${"a".repeat(60)}`)).status).toBe(200);
    expect((await search("/places/search?q=suk")).status).toBe(200);
  });

  test("a missing query is malformed", async () => {
    expect((await search("/places/search")).status).toBe(400);
  });
});

describe("villages inside a regency or district", () => {
  test("the largest regency lists 40 of its villages with the total, and its last village is found by name", async () => {
    const answer = await search("/places/regencies/11.08/villages");
    const body = results(answer.json);
    expect([body.total, body.items.length, body.cut]).toEqual([844, 40, true]);
    expect(body.items.every((item) => item.level === "village")).toBe(true);
    // Its districts come apart, each of its own, to narrow to.
    const districts = placeResultsSchema.parse(answer.json).districts ?? [];
    expect(districts.length).toBeGreaterThan(0);
    expect(districts.every((item) => item.level === "district" && item.code.startsWith("11.08."))).toBe(true);
    const narrowed = placeResultsSchema.parse((await search("/places/regencies/11.08/villages?q=baktiya")).json);
    expect(narrowed.districts?.map((item) => item.name)).toEqual(["Baktiya", "Baktiya Barat"]);
    expect(answer.json).toMatchObject({ area: { level: "regency", code: "11.08", name: "Aceh Utara" } });
    const [last] = await query<{ name: string }>`
      select v.name from place_village v join place_snapshot s on s.id = v.snapshot_id and s.active
      where v.regency_code = '11.08' order by v.name desc limit 1`;
    const name = (last as { name: string }).name;
    const filtered = results((await search(`/places/regencies/11.08/villages?q=${encodeURIComponent(name)}`)).json);
    expect(filtered.items.map((item) => item.name)).toContain(name);
    expect(filtered.cut).toBe(false);
  });

  test("a district lists only its own villages", async () => {
    const answer = await search("/places/districts/11.08.01/villages");
    const body = results(answer.json);
    expect(body.items.length).toBeGreaterThan(0);
    expect(body.items.every((item) => item.level === "village" && item.code.startsWith("11.08.01."))).toBe(true);
    // A district has no districts to narrow to.
    expect(answer.json).not.toHaveProperty("districts");
    expect(answer.json).toMatchObject({ area: { level: "district", code: "11.08.01", regencyName: "Aceh Utara" } });
  });

  test("an area the place data does not hold is not found, and a malformed code is refused", async () => {
    expect((await search("/places/regencies/99.99/villages")).status).toBe(404);
    expect((await search("/places/districts/99.99.99/villages")).status).toBe(404);
    expect((await search("/places/regencies/11.0x/villages")).status).toBe(400);
  });

  test("a filter over 60 characters is refused", async () => {
    expect((await search(`/places/regencies/11.08/villages?q=${"a".repeat(61)}`)).status).toBe(422);
  });
});

describe("when place data cannot be read", () => {
  test("the fault flag answers place.unavailable with 503 on every search route", async () => {
    const { bindings: faulty } = testBindings({ FAULT_PLACE: "on" }, { clock });
    for (const path of ["/places/search?q=sukamaju", "/places/regencies/11.08/villages"]) {
      const answer = await search(path, faulty);
      expect(answer.status).toBe(503);
      expect(answer.error.error).toEqual({ code: "place.unavailable", copyKey: "error.place.unavailable", params: {} });
    }
  });

  test("no active snapshot answers place.unavailable", async () => {
    const [active] = await query<{ id: number }>`select id from place_snapshot where active`;
    await query`update place_snapshot set active = false where active`;
    try {
      const answer = await search("/places/search?q=sukamaju");
      expect(answer.status).toBe(503);
      expect(answer.error.error.code).toBe("place.unavailable");
    } finally {
      await query`update place_snapshot set active = true where id = ${active?.id}`;
    }
  });

  test("a database that fails answers place.unavailable and logs no query text", async () => {
    const broken = failingDatabase("network lost");
    lines.length = 0;
    const answer = await search("/places/search?q=sukamaju", { ...bindings, db: broken });
    expect(answer.status).toBe(503);
    expect(answer.error.error.code).toBe("place.unavailable");
    expect(lines).toContainEqual({ event: "place.failed", errorCode: "place.unavailable" });
    expect(JSON.stringify(lines)).not.toContain("sukamaju");
  });

  test("a driver error is logged by its SQLite code only", async () => {
    const failing = failingDatabase("no such table: place_snapshot near sukamaju", "42P01");
    lines.length = 0;
    const answer = await search("/places/search?q=sukamaju", { ...bindings, db: failing });
    expect(answer.status).toBe(503);
    expect(lines).toContainEqual({ event: "place.failed", errorCode: "place.unavailable", sqlState: "42P01" });
  });
});

describe("the search limit per address", () => {
  test("the last search an hour allows passes and the next is refused with its retry time", async () => {
    const phone = phoneWith(bindings);
    const key = await hmacKey(bindings.settings.keyHmacSecret, "address", addressBucket(phone.address) as string);
    await query`insert into rate_counter (limit_id, subject_key, window_start, count)
      values ('address.searches', ${key}, ${new Date(windowStart("clockHour", clock.now()))}, ${LIMITS["address.searches"].max - 1})`;
    expect((await phone.call("GET", "/places/search?q=sukamaju")).status).toBe(200);
    const refused = await phone.call("GET", "/places/regencies/11.08/villages");
    expect(refused.status).toBe(429);
    expect(refused.error.error.code).toBe("limit.address.searches");
    expect(refused.error.retryAt).toEqual({ utc: "2026-11-23T04:00:00.000Z", zone: "WIB" });
  });
});

describe("a phone's reading as a place", () => {
  // Desa Cot Seumiyong, Aceh Utara, inside its seed outline.
  const HERE = { lat: 5.14705, lon: 97.0482, accuracyM: 12 };
  const at = (body: unknown, with_: ApiBindings = bindings) => phoneWith(with_).call("POST", "/places/at", body);

  test("names the village it falls in and its regency, and keeps nothing", async () => {
    const answer = await at(HERE);
    expect(answer.status).toBe(200);
    expect(answer.json).toEqual({
      regency: { code: "11.08", name: "Aceh Utara", provinceName: "Aceh" },
      village: { name: "Cot Seumiyong", districtName: "Kuta Makmur" },
    });
  });

  test("outside Indonesia is no place, a broken reading is refused, and failing place data says so", async () => {
    expect((await at({ lat: 48.85, lon: 2.35, accuracyM: 20 })).status).toBe(404);
    expect((await at({ lat: 120, lon: 97, accuracyM: 20 })).status).toBe(400);
    const { bindings: faulty } = testBindings({ FAULT_PLACE: "on" }, { clock });
    expect((await at(HERE, faulty)).status).toBe(503);
  });

  test("counts against the address's searches", async () => {
    const phone = phoneWith(bindings);
    const key = await hmacKey(bindings.settings.keyHmacSecret, "address", addressBucket(phone.address) as string);
    await query`insert into rate_counter (limit_id, subject_key, window_start, count)
      values ('address.searches', ${key}, ${new Date(windowStart("clockHour", clock.now()))}, ${LIMITS["address.searches"].max})`;
    const refused = await phone.call("POST", "/places/at", HERE);
    expect(refused.status).toBe(429);
    expect(refused.error.error.code).toBe("limit.address.searches");
  });
});
