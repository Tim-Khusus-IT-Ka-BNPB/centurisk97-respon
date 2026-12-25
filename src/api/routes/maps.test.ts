import { describe, expect, test } from "vitest";
import { edgeCache } from "../../adapters/cache/edgeCache";
import { nationSchema } from "../../contract/outlook";
import { watchSchema } from "../../contract/publicFeed";
import { MAP_FILL } from "../../domain/nationMap";
import { run, sql } from "../../platform/database";
import type { EdgeCache } from "../../ports/edgeCache";
import { freshAddress, fromBrowser, manualClock, query, racing, testBindings, testDatabase } from "../../testing/api";
import { api } from "../app";
import type { ApiBindings } from "../context";

// The day the seed's outlook was made, in the morning.
const MADE = "2026-11-26T06:00:00+07:00";
const clock = manualClock("2026-11-26T03:00:00Z");
const { bindings } = testBindings({}, { clock });
const open = (path: string, given: ApiBindings = bindings, address: string = fromBrowser["x-client-address"]) =>
  api.app.fetch(new Request(`http://localhost/api${path}`, { headers: { "x-client-address": address } }), given);
const NATION = "/outlook/nation";

// Runs with the forecast file missing, then puts it back.
async function withoutForecast(work: () => Promise<void>) {
  const [kept] = await query<Record<string, string>>`select * from reference_file where name = 'forecast'`;
  await run(testDatabase(), sql`delete from reference_file where name = 'forecast'`);
  try {
    await work();
  } finally {
    await run(
      testDatabase(),
      sql`insert into reference_file (name, data_date, source, body, checksum, imported_at)
        values ('forecast', ${kept?.data_date}, ${kept?.source}, ${kept?.body}, ${kept?.checksum}, ${kept?.imported_at})`,
    );
  }
}

describe("the outlook over the country", () => {
  test("how many regencies stand at each level, when it was made, and the one named at Awas", async () => {
    const response = await open(NATION);
    expect(response.status).toBe(200);
    const nation = nationSchema.parse(await response.json());
    expect(nation).toMatchObject({
      madeAt: MADE,
      counts: { awas: 1, siaga: 1, waspada: 0 },
      marks: [{ code: "32.01", name: "Kab. Bogor", level: 3, threats: ["BNJ"] }],
      // The one at Siaga, which the map does not name.
      also: { level: 2 },
    });
  });

  test("its picture names the outlook it shows, and colours the land at Siaga and at Awas", async () => {
    const response = await open(`${NATION}.svg`);
    expect(response.headers.get("content-type")).toBe("image/svg+xml");
    expect(response.headers.get("x-version")).toBe(`${MADE} 2026-11-26`);
    const svg = await response.text();
    for (const colour of Object.values(MAP_FILL)) expect(svg).toMatch(new RegExp(`fill="${colour}" d="M[^"]+"`));
  });

  test("a day gone colours nothing: the next one has its own counts, under its own picture's name", async () => {
    const next = testBindings({}, { clock: manualClock("2026-11-26T17:00:00Z") }).bindings;
    const nation = nationSchema.parse(await (await open(NATION, next)).json());
    expect(nation).toMatchObject({ madeAt: MADE, counts: { awas: 1, siaga: 0, waspada: 1 } });
    expect(nation.version).not.toBe(nationSchema.parse(await (await open(NATION)).json()).version);
    expect((await open(`${NATION}.svg`, next)).headers.get("x-version")).toBe(nation.version);
  });

  test("the list of the regencies on watch counts the same days, and is not known once they are over", async () => {
    const levels = async (now: string) => {
      const response = await open("/feed/watch", testBindings({}, { clock: manualClock(now) }).bindings);
      return watchSchema.parse(await response.json()).forecast?.regencies.map((one) => one.level);
    };
    expect(await levels("2026-11-26T16:59:00Z")).toEqual([3, 2]);
    expect(await levels("2026-11-26T17:00:00Z")).toEqual([3, 1]);
    // Too old for the map, its last day is still told of.
    expect(await levels("2026-11-28T16:59:00Z")).toEqual([3]);
    expect(await levels("2026-11-28T17:00:00Z")).toBeUndefined();
  });

  test("none to read, or one too old, is null and no picture, never a calm map", async () => {
    const isQuiet = async (given: ApiBindings) => {
      expect(await (await open(NATION, given)).json()).toBeNull();
      expect((await open(`${NATION}.svg`, given)).status).toBe(404);
    };
    await withoutForecast(() => isQuiet(bindings));
    await isQuiet(testBindings({}, { clock: manualClock("2026-11-27T11:00:01Z") }).bindings);
  });

  test("the same for everyone: kept half a minute, and shown to a whole crowd behind one address", async () => {
    const clock = manualClock("2026-11-26T03:00:00Z");
    const kept = testBindings({}, { clock, edge: edgeCache(clock) }).bindings;
    expect(await (await open(NATION, kept)).json()).not.toBeNull();
    await withoutForecast(async () => {
      expect(await (await open(NATION, kept)).json()).not.toBeNull();
      clock.advance(30_000);
      expect(await (await open(NATION, kept)).json()).toBeNull();
    });
    const address = freshAddress();
    for (let time = 0; time < 40; time += 1) expect((await open(NATION, bindings, address)).status).toBe(200);
  });
});

describe("the land of a regency", () => {
  const partsOf = async (response: Response) =>
    [...(await response.text()).matchAll(/<symbol id="(\w+)"[^>]*><path [^>]*d="(M[^"]+)"/g)].map((one) => one[1]);

  test("a regency's land, the borders between its villages and their dots", async () => {
    const response = await open("/places/regencies/11.08/map.svg");
    expect(response.headers.get("content-type")).toBe("image/svg+xml");
    expect(await partsOf(response)).toEqual(["land", "lines", "dots"]);
  });

  test("a code the place data has not is 404, one that is no code 400, and one with no outline 404", async () => {
    expect((await open("/places/regencies/99.99/map.svg")).status).toBe(404);
    expect((await open("/places/regencies/9999/map.svg")).status).toBe(400);
    await run(testDatabase(), sql`delete from place_village_shape where code like '32.73.%'`);
    expect((await open("/places/regencies/32.73/map.svg")).status).toBe(404);
  });

  test("a regency drawn once is kept, a code there is none of never is", async () => {
    const clock = manualClock("2026-12-24T08:00:00Z");
    const lands = edgeCache(clock);
    const keys = new Set<string>();
    let drawn = 0;
    const regencies: EdgeCache = {
      ...lands,
      keep(key, seconds, make) {
        keys.add(key);
        return lands.keep(key, seconds, () => {
          drawn += 1;
          return make();
        });
      },
    };
    const kept = testBindings({}, { clock, regencies }).bindings;
    const first = await (await open("/places/regencies/11.08/map.svg", kept)).text();
    // It stands as long as the place data does, not an hour.
    clock.advance(7 * 24 * 3_600_000);
    expect(await (await open("/places/regencies/11.08/map.svg", kept)).text()).toBe(first);
    expect(drawn).toBe(1);
    await open("/places/regencies/99.99/map.svg", kept);
    expect(keys.size).toBe(1);
  });

  test("many asked for at once are drawn one after another, and one that fails holds up none", async () => {
    const seen: string[] = [];
    const given = (name: string): ApiBindings => ({
      ...bindings,
      regencies: {
        forget: () => undefined,
        keep: (_key, _seconds, make) => make().finally(() => seen.push(`${name} done`)),
      },
      db: racing(
        async () => "pass",
        async (text) => {
          if (!text.includes("join place_village_shape")) return;
          seen.push(`${name} read`);
          if (name === "second") throw Object.assign(new Error("away"), { code: "57P01" });
        },
      ),
    });
    const answers = await Promise.all(
      ["first", "second", "third"].map((name) => open("/places/regencies/11.08/map.svg", given(name))),
    );
    expect(answers.map((one) => one.status).sort()).toEqual([200, 200, 503]);
    const turns = seen.map((one) => one.split(" ")[0]);
    expect(turns).toEqual([turns[0], turns[0], turns[2], turns[2], turns[4], turns[4]]);
    expect(new Set(turns).size).toBe(3);
  });

  test("with no place data at all there is no map", async () => {
    await run(testDatabase(), sql`update place_snapshot set active = false`);
    try {
      expect((await open("/places/regencies/11.08/map.svg")).status).toBe(404);
    } finally {
      await run(testDatabase(), sql`update place_snapshot set active = true`);
    }
  });
});
