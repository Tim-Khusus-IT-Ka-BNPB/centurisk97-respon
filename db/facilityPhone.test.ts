import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import type { Facility, FacilityFile } from "../src/domain/facilities.ts";
import { type Database, row, rows, run, sql } from "../src/platform/database.ts";
import { CHECKED, facilityPhone } from "../tools/reference-import/facilityPhone.ts";
import SEED from "./reference/facility-numbers.json" with { type: "json" };

const db = (globalThis as { testDb?: Database }).testDb as Database;

const DENPASAR = [-8.64945, 115.22535] as const;
const MEDAN = [3.5853, 98.65147] as const;

test("the country's code written twice goes, with the 0 behind it, but not where 062 is the area's own", () => {
  const phone = (at: readonly [number, number], given: string) => facilityPhone("RS Uji", ...at, given);
  expect(phone(DENPASAR, "+6262361227174")).toBe("+62361227174");
  expect(phone(DENPASAR, "+6262036691073")).toBe("+6236691073");
  expect(phone(DENPASAR, "+626251921528")).toBe("+6251921528");
  // Samosir's own 0626 and Tebing Tinggi's 0621 stay; Medan's 061 behind a second 62 is one digit too long for them.
  expect(phone([2.59627, 98.70694], "+6262620106")).toBe("+6262620106");
  expect(phone([3.34873, 99.16858], "+626213950222")).toBe("+626213950222");
  expect(phone(MEDAN, "+6262614553918")).toBe("+62614553918");
  // Each side of the area of 062: south, north, west and east of it a second 62 is the country's.
  for (const at of [
    [-0.62782, 100.13603],
    [5.55422, 95.32534],
    [3, 96.9],
    [1.11801, 104.02028],
  ] as const)
    expect(phone(at, "+626265124712"), String(at)).toBe("+6265124712");
  // Everything else stays as it is.
  for (const kept of ["+62361227174", "+6285381066912", "1500799", "+62211500911"])
    expect(phone(DENPASAR, kept)).toBe(kept);
});

test("a number checked by hand is put right or left out, at that place alone", () => {
  expect(facilityPhone("RS EMC Alam Sutera", -6.24495, 106.65112, "+6229779999")).toBe("+622129779999");
  expect(facilityPhone("RSUD Larantuka", -8.31573, 123.01521, "+62370631280")).toBeNull();
  expect(facilityPhone("Rumah Sakit RSAD Wirabakti", -8.58084, 116.10879, "+62370631280")).toBe("+62370631280");
});

test("every number of the list in the repository is one a phone can reach", () => {
  // An area's code and a number of its own of five to eight digits, which begins with no 0 and, but for a call centre's
  // 1500 number, no 1; a mobile number of nine to twelve; a toll-free one; or a short service number.
  const LANDLINE =
    /^\+62(?:(?:2[124]|[36]1)(?:[2-9]\d{6,7}|1500\d{3})|(?!2[124]|[36]1|0|1|8|20|60)\d{3}(?:[2-9]\d{4,6}|1500\d{3}))$/;
  const OTHER = /^(?:\+628[1-9]\d{7,10}|\+62800\d{7}|\d{7})$/;
  for (const [, lat, lon, name, phone] of SEED.fasilitas as unknown as Facility[]) {
    expect(LANDLINE.test(phone) || OTHER.test(phone), `${name} ${phone}`).toBe(true);
    expect(facilityPhone(name, lat, lon, phone), name).toBe(phone);
  }
});

test("the migration gives the list in use the same numbers, keeps what the desk changed, and is logged once", async () => {
  const migration = await readFile("db/migrations/0035_facility_numbers.sql", "utf8");
  const stored = () =>
    row<{ body: FacilityFile; checksum: string; source: string }>(
      db,
      sql`select body, checksum, source from reference_file where name = 'facilityNumbers'`,
    );
  const logged = async () =>
    (await row<{ n: number }>(db, sql`select count(*)::int as n from reference_change where name = 'facilityNumbers'`))
      ?.n;
  const given: Facility[] = [
    ...Object.keys(CHECKED).map((one): Facility => {
      const cut = one.lastIndexOf(" ");
      return ["rs", ...DENPASAR, one.slice(0, cut), one.slice(cut + 1)];
    }),
    ["polisi", ...DENPASAR, "Polda Bali", "+6262361227174"],
    ["rs", ...DENPASAR, "Rumah Sakit Jiwa Provinsi Bali", "+6262036691073"],
    ["rs", ...MEDAN, "Rumah Sakit Umum Bunda Thamrin", "+6262614553918"],
    ["polisi", 2.60736, 98.69679, "Polres Samosir", "+6262620431"],
    // The desk had put this one right already, and added another under a name the source has too.
    ["rs", ...DENPASAR, "RSUD Wangaya", "+62361222487"],
    ["rs", ...DENPASAR, "Rumah Sakit RSAD Wirabakti", "+62370631280"],
    ["rs", ...DENPASAR, "", "1500799"],
  ];
  const right = given.flatMap(([kind, lat, lon, name, phone]): Facility[] => {
    const mended = facilityPhone(name, lat, lon, phone);
    return mended === null ? [] : [[kind, lat, lon, name, mended]];
  });
  const file = { dibuat: "2026-12-20", sumber: "uji", fasilitas: given };
  await run(
    db,
    sql`update reference_file set body = ${JSON.stringify(file)}, checksum = 'desk', source = 'desk'
      where name = 'facilityNumbers'`,
  );
  const before = (await logged()) as number;
  await rows(db, { text: migration, values: [] });
  const mended = await stored();
  expect(mended?.body).toEqual({ ...file, fasilitas: right });
  expect(mended?.source).toBe("desk");
  expect(mended?.checksum).toMatch(/^[0-9a-f]{64}$/);
  expect(await logged()).toBe(before + 1);
  // Run on a list that is right it changes nothing, nor does it where there is no list.
  await rows(db, { text: migration, values: [] });
  expect(await stored()).toEqual(mended);
  await run(db, sql`delete from reference_file where name = 'facilityNumbers'`);
  await rows(db, { text: migration, values: [] });
  expect(await stored()).toBeNull();
  expect(await logged()).toBe(before + 1);
});
