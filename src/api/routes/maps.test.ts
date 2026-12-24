import { describe, expect, test } from "vitest";
import { edgeCache } from "../../adapters/cache/edgeCache";
import { nationSchema } from "../../contract/outlook";
import { watchSchema } from "../../contract/publicFeed";
import { MAP_FILL } from "../../domain/nationMap";
import { run, sql } from "../../platform/database";
import type { EdgeCache } from "../../ports/edgeCache";
import { freshAddress, fromBrowser, manualClock, query, testBindings, testDatabase } from "../../testing/api";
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

  test("the list of the regencies on watch counts the same days, and is whole once the outlook is too old", async () => {
    const levels = async (now: string) => {
      const response = await open("/feed/watch", testBindings({}, { clock: manualClock(now) }).bindings);
      return watchSchema.parse(await response.json()).forecast?.regencies.map((one) => one.level);
    };
    expect(await levels("2026-11-26T16:59:00Z")).toEqual([3, 2]);
    expect(await levels("2026-11-26T17:00:00Z")).toEqual([3, 1]);
    expect(await levels("2026-12-24T08:00:00Z")).toEqual([3, 2]);
  });

  test("none to read, or one too old, is null and no picture, never a calm map", async () => {
    const isQuiet = async (given: ApiBindings) => {
      expect(await (await open(NATION, given)).json()).toBeNull();
      expect((await open(`${NATION}.svg`, given)).status).toBe(404);
    };
    await withoutForecast(() => isQuiet(bindings));
    await isQuiet(testBindings({}, { clock: manualClock("2026-11-27T11:00:01Z") }).bindings);
  });

  test("the same for everyone: kept half a minute, and counted against no visitor", async () => {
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

describe("the land of a place", () => {
  const partsOf = async (response: Response) =>
    [...(await response.text()).matchAll(/<symbol id="(\w+)"[^>]*><path [^>]*d="(M[^"]+)"/g)].map((one) => one[1]);

  test("a regency's land, the borders between its villages and their dots", async () => {
    const response = await open("/places/regencies/11.08/map.svg");
    expect(response.headers.get("content-type")).toBe("image/svg+xml");
    expect(await partsOf(response)).toEqual(["land", "lines", "dots"]);
  });

  test("the land around a village, neighbours of its own, its district and itself", async () => {
    const response = await open("/places/villages/11.08.01.2002/map.svg");
    expect(await partsOf(response)).toEqual(["land", "lines", "district", "village"]);
  });

  test("a code the place data has not is 404, one that is no code 400, and one with no outline 404", async () => {
    for (const path of ["regencies/99.99", "villages/99.99.99.9999"])
      expect((await open(`/places/${path}/map.svg`)).status, path).toBe(404);
    for (const path of ["regencies/9999", "villages/11.08"])
      expect((await open(`/places/${path}/map.svg`)).status, path).toBe(400);
    await run(testDatabase(), sql`delete from place_village_shape where code like '32.73.%'`);
    expect((await open("/places/regencies/32.73/map.svg")).status).toBe(404);
  });

  test("a regency drawn once is kept, a code there is none of never is", async () => {
    const clock = manualClock("2026-12-24T08:00:00Z");
    const edge = edgeCache(clock);
    const keys = new Set<string>();
    const noting: EdgeCache = {
      ...edge,
      keep(key, seconds, make) {
        keys.add(key);
        return edge.keep(key, seconds, make);
      },
    };
    const kept = testBindings({}, { clock, edge: noting }).bindings;
    const first = await (await open("/places/regencies/11.08/map.svg", kept)).text();
    expect(await (await open("/places/regencies/11.08/map.svg", kept)).text()).toBe(first);
    await open("/places/regencies/99.99/map.svg", kept);
    expect(keys.size).toBe(1);
  });

  test("with no place data at all there is no map", async () => {
    await run(testDatabase(), sql`update place_snapshot set active = false`);
    try {
      for (const path of ["regencies/11.08", "villages/11.08.01.2002"])
        expect((await open(`/places/${path}/map.svg`)).status, path).toBe(404);
    } finally {
      await run(testDatabase(), sql`update place_snapshot set active = true`);
    }
  });
});
