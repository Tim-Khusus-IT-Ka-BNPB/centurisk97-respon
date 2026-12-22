import { describe, expect, test } from "vitest";
import type { Database } from "../../platform/database";
import { testDatabase } from "../../testing/api";
import { activeSnapshot, searchArea, searchCountry } from "./places";

const db = testDatabase();
const snapshot = (await activeSnapshot(db))?.id as number;
const country = (words: readonly (readonly string[])[]) => searchCountry(db, snapshot, { words, province: null }, 10);

describe("the words a place is searched by", () => {
  test("a typed %, _ or backslash means itself; a near reading's _ is any one letter", async () => {
    expect((await country([["sukamaju"]])).total).toBeGreaterThan(0);
    for (const typed of ["sukam%", "suk_maju", "suka\\maju"]) expect((await country([[typed]])).total, typed).toBe(0);
    expect((await country([["suk_maju", "zzqx"]])).total).toBeGreaterThan(0);
    expect((await country([["sukam%", "zzqx"]])).total).toBe(0);
    expect((await searchArea(db, snapshot, { level: "regency", code: "73.22" }, ["sukam%"], 40)).total).toBe(0);
  });

  test("among a country's villages, the ones holding a word are found through the trigram index", async () => {
    // 30,000 more villages of made-up words beside the seed's few hundred.
    await db.query(
      `insert into place_village (snapshot_id, code, name, district_name, regency_code, regency_name, province_code,
          province_name, search_text)
        select $1, '11.08.' || (50 + i / 9000) || '.' || (1000 + i % 9000), 'Uji', 'Uji', '11.08', 'Aceh Utara', '11',
          'Aceh', 'uji ' || md5(i::text)
        from generate_series(0, 29999) i`,
      [snapshot],
    );
    await db.query("vacuum analyze place_village", []);
    let asked = { text: "", values: [] as readonly unknown[] };
    const watching: Database = {
      ...db,
      query: (text, values) => {
        asked = { text, values };
        return db.query(text, values);
      },
    };
    await searchCountry(watching, snapshot, { words: [["sukamaju"], ["luwu"]], province: null }, 10);
    const plan = await db.query(`explain ${asked.text}`, asked.values);
    expect(plan.rows.map((one) => one["QUERY PLAN"]).join("\n")).toMatch(/Bitmap Index Scan on place_village_search/);
  });
});
