import { describe, expect, test } from "vitest";
import { outlookSchema } from "../../contract/outlook";
import { contactSchema } from "../../contract/tracking";
import { type Database, run, sql } from "../../platform/database";
import { browser, failingDatabase, manualClock, query, testBindings, testDatabase } from "../../testing/api";
import { api } from "../app";
import type { ApiBindings } from "../context";

// The day the seed's outlook was made, in the morning.
const MADE = "2026-11-26T03:00:00Z";
const clock = manualClock(MADE);
const { bindings } = testBindings({}, { clock });
let db: Database = testDatabase();
const fetchApi = (request: Request) => api.app.fetch(request, { ...bindings, db } satisfies ApiBindings);
const open = (query: string) => browser(fetchApi).call("GET", `/outlook${query}`);

describe("a regency's outlook", () => {
  test("three days with their levels, the advice and the regency's BPBD", async () => {
    const read = await open("?regency=11.08");
    expect(read.status).toBe(200);
    const outlook = outlookSchema.parse(read.json);
    expect(outlook).toMatchObject({
      regencyName: "Kab. Aceh Utara",
      provinceName: "Aceh",
      madeAt: "2026-11-26T06:00:00+07:00",
      mapRatio: 1.381,
      advice: [{ date: "2026-11-26", text: "Siapkan tas siaga dan pantau ketinggian air sungai" }],
      contact: { level: "regency", name: "Kab. Aceh Utara", phone: "0800-1108-0001" },
    });
    expect(outlook.days[0]).toEqual({
      date: "2026-11-26",
      rainMm: 62,
      rainLevel: 2,
      threats: [
        { code: "BNJ", label: "Banjir", level: 2 },
        { code: "LSR", label: "Longsor", level: 1 },
      ],
    });
  });

  test("a day that is over is not shown, nor its advice; with none left it is cannot know", async () => {
    const at = async (time: string) => {
      clock.set(Date.parse(time));
      const read = await open("?regency=11.08");
      const { days, advice } = read.status === 200 ? outlookSchema.parse(read.json) : { days: [], advice: [] };
      return [read.status, days.map((day) => day.date), advice.length];
    };
    // The day turns at midnight in Jakarta.
    expect(await at("2026-11-26T16:59:00Z")).toEqual([200, ["2026-11-26", "2026-11-27", "2026-11-28"], 1]);
    expect(await at("2026-11-26T17:00:00Z")).toEqual([200, ["2026-11-27", "2026-11-28"], 0]);
    expect(await at("2026-11-28T17:00:00Z")).toEqual([503, [], 0]);
    clock.set(Date.parse(MADE));
  });

  test("with no BPBD of its own, the national line", async () => {
    const read = await open("?regency=32.01");
    expect(read.status).toBe(200);
    expect(outlookSchema.parse(read.json).contact).toEqual({ level: "national" });
  });

  test("a regency the file has not: 404; not a regency's code: 400", async () => {
    const missing = await open("?regency=99.99");
    expect(missing.status).toBe(404);
    expect(missing.json).toMatchObject({ error: { code: "outlook.regencyNotFound" } });
    for (const bad of ["", "?regency=1108", "?regency=11.08&x=1"]) expect((await open(bad)).status).toBe(400);
  });

  test("its BPBD to call is told with no outlook to tell it by, and the national line where none is recorded", async () => {
    const contact = async (regency: string) => {
      const read = await browser(fetchApi).call("GET", `/outlook/contact?regency=${regency}`);
      return read.status === 200 ? contactSchema.parse(read.json) : [read.status, read.error.error.code];
    };
    expect(await contact("11.08")).toEqual({ level: "regency", name: "Aceh Utara", phone: "0800-1108-0001" });
    expect(await contact("32.01")).toEqual({ level: "national" });
    expect(await contact("99.99")).toEqual([404, "outlook.regencyNotFound"]);
    expect((await browser(fetchApi).call("GET", "/outlook/contact?regency=1108")).status).toBe(400);
  });

  test("no file, a file that breaks its contract, or no database: 503, never a calm answer", async () => {
    const [kept] = await query<Record<string, string>>`select * from reference_file where name = 'forecast'`;
    const put = (body: string) =>
      run(
        testDatabase(),
        sql`insert into reference_file (name, data_date, source, body, checksum, imported_at)
          values ('forecast', ${kept?.data_date}, ${kept?.source}, ${body}, ${kept?.checksum}, ${kept?.imported_at})
          on conflict (name) do update set body = excluded.body`,
      );
    try {
      await put(JSON.stringify({ dibuat: "kemarin" }));
      expect((await open("?regency=11.08")).status).toBe(503);
      await run(testDatabase(), sql`delete from reference_file where name = 'forecast'`);
      expect((await open("?regency=11.08")).status).toBe(503);
    } finally {
      await put(kept?.body as string);
    }
    db = failingDatabase("no such table", "42P01");
    try {
      expect((await open("?regency=11.08")).status).toBe(503);
    } finally {
      db = testDatabase();
    }
  });
});
