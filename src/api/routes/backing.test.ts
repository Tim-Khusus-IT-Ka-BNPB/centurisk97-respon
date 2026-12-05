import { beforeEach, describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import { lastSeq, signalByKey } from "../../adapters/postgres/signals";
import { deskSourcesSchema, deskSummarySchema } from "../../contract/desk";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../../domain/time";
import type { FeedSignal, SignalFeed, SignalPort } from "../../ports/signals";
import { syncSignals } from "../../services/signals";
import { browser, manualClock, query, testBindings, testDatabase } from "../../testing/api";
import { fakeDataProcessor } from "../../testing/dataProcessor";
import { healthySources } from "../../testing/signals";
import { api } from "../app";
import type { ApiBindings } from "../context";

vi.setConfig({ testTimeout: 60_000 });

const clock = manualClock(Date.UTC(2073, 0, 1) + Math.floor(Math.random() * 1e10));
const DATA = { DATA_URL: "http://data-processor:3000", DATA_SECRET: "x".repeat(32) };

// What data-processor answers, page after page; null is no answer.
let pages: (SignalFeed | null)[] = [];
const asked: [number, Date][] = [];
const data = fakeDataProcessor();
const signals: SignalPort = {
  ...data.port,
  after: async (seq, since) => {
    asked.push([seq, since]);
    return pages.shift() ?? null;
  },
};
const { bindings } = testBindings(DATA, { clock, signals });
const fetchApi = (request: Request) =>
  api.app.fetch(request, { ...bindings, db: testDatabase() } satisfies ApiBindings);
const signedIn = (index: number) => {
  const phone = browser(fetchApi);
  phone.cookies.set("seeded_session", (SEEDED_SESSIONS[index] as { token: string }).token);
  return phone;
};
const _desk = () => signedIn(2);
const at = (ms: number) => new Date(clock.now() + ms);

beforeEach(async () => {
  clock.advance(5 * DAY_MS);
  pages = [];
  asked.length = 0;
  Object.assign(data.says, { away: false, state: "none", items: [], silent: [], judgements: [null] });
  await healthySources();
});

const feed = (over: Partial<SignalFeed> = {}): SignalFeed => ({
  sources: [
    {
      name: "quakes",
      credit: "BMKG, USGS",
      maxAgeMinutes: 30,
      asOf: at(0).toISOString(),
      okSince: at(-DAY_MS).toISOString(),
    },
  ],
  signals: [],
  more: false,
  last: 99,
  ...over,
});
const fed = (seq: number, over: Partial<FeedSignal> = {}): FeedSignal => ({
  seq,
  source: "quakes",
  key: `q${seq}`,
  kind: "quake",
  startsAt: at(0).toISOString(),
  endsAt: null,
  lat: 5,
  lon: 97,
  areas: [],
  value: { magnitude: 5, depthKm: 10, place: "Laut", felt: null, tsunami: null },
  version: 1,
  ...over,
});

describe("the copy of outside data", () => {
  test("takes every page, from where it left off, and a change in place of what was there", async () => {
    pages = [feed({ signals: [fed(1), fed(2)], more: true }), feed({ signals: [fed(3)] })];
    await syncSignals(bindings);
    expect(asked.map(([seq]) => seq)).toEqual([0, 2]);
    expect(asked[0]?.[1]).toEqual(at(-10 * DAY_MS));
    expect(await lastSeq(testDatabase())).toBe(3);
    pages = [
      feed({ signals: [fed(4, { key: "q1", version: 2, areas: ["11.08"], endsAt: at(HOUR_MS).toISOString() })] }),
    ];
    await syncSignals(bindings);
    expect(asked.at(-1)?.[0]).toBe(3);
    expect(await signalByKey(testDatabase(), "quakes", "q1")).toMatchObject({
      version: 2,
      areas: ["11.08"],
      endsAtMs: at(HOUR_MS).getTime(),
      point: { lat: 5, lon: 97 },
    });
    expect(await query`select 1 from signal`).toHaveLength(3);
    expect(await signalByKey(testDatabase(), "emsc", "q1")).toBeNull();
  });

  test("starts over when the line it copies was made anew", async () => {
    pages = [feed({ signals: [fed(5), fed(6)], last: 6 })];
    await syncSignals(bindings);
    pages = [feed({ last: 2 }), feed({ signals: [fed(1), fed(2)], last: 2 })];
    await syncSignals(bindings);
    expect(asked.map(([seq]) => seq)).toEqual([0, 6, 0]);
    expect(await query`select key from signal order by key`).toEqual([{ key: "q1" }, { key: "q2" }]);
  });

  test("goes on past a kind respon does not know yet", async () => {
    pages = [feed({ signals: [fed(7, { kind: "tideGauge" })] })];
    await syncSignals(bindings);
    expect(await lastSeq(testDatabase())).toBe(7);
  });

  test("with none named nothing is asked, and with no answer what came before stays", async () => {
    await syncSignals(testBindings({}, { clock, signals }).bindings);
    expect(asked).toEqual([]);
    pages = [feed({ signals: [fed(1)] }), null];
    await syncSignals(bindings);
    await syncSignals(bindings);
    expect(await query`select 1 from signal`).toHaveLength(1);
  });

  test("clears what was over long ago", async () => {
    pages = [
      feed({
        signals: [
          fed(1, { startsAt: at(-10 * DAY_MS - 1).toISOString() }),
          fed(2, { startsAt: at(-11 * DAY_MS).toISOString(), endsAt: at(-9 * DAY_MS).toISOString() }),
        ],
      }),
    ];
    await syncSignals(bindings);
    expect(await query`select key from signal`).toEqual([{ key: "q2" }]);
  });

  test("a source that says it is stale is not well, whatever data-processor says of it", async () => {
    const okSince = async () =>
      (await query<{ ok_since: string | null }>`select ok_since from signal_source where name = 'quakes'`)[0]?.ok_since;
    const source = feed().sources[0] as SignalFeed["sources"][number];
    pages = [feed()];
    await syncSignals(bindings);
    expect(await okSince()).toBe(at(-DAY_MS).toISOString());
    for (const asOf of [at(-30 * MINUTE_MS - 1).toISOString(), null]) {
      pages = [feed({ sources: [{ ...source, asOf }] })];
      await syncSignals(bindings);
      expect(await okSince()).toBeNull();
    }
    pages = [feed({ sources: [{ ...source, asOf: at(-30 * MINUTE_MS).toISOString() }] })];
    await syncSignals(bindings);
    expect(await okSince()).toBe(at(-DAY_MS).toISOString());
  });

  test("Pusdalops sees what stopped, and when data-processor itself is away; nobody else does", async () => {
    const asked = async (path: string, index = 2, bindings_ = bindings) => {
      const phone = browser((request) =>
        api.app.fetch(request, { ...bindings_, db: testDatabase() } satisfies ApiBindings),
      );
      phone.cookies.set("seeded_session", (SEEDED_SESSIONS[index] as { token: string }).token);
      return phone.call("GET", path);
    };
    const stopped = async (...as: [index?: number, bindings_?: typeof bindings]) =>
      deskSummarySchema.parse((await asked("/desk/summary", ...as)).json).sourcesStopped;
    const told = async () => {
      const { account, ...rest } = deskSourcesSchema.parse((await asked("/desk/sources")).json);
      expect(account.label).not.toBe("");
      return rest;
    };
    const wib = (ms: number) => ({ utc: at(ms).toISOString(), zone: "WIB" });
    await query`delete from signal_source`;
    expect([await stopped(), await told()]).toEqual([0, { away: null, sources: [] }]);
    const source = feed().sources[0] as SignalFeed["sources"][number];
    const asOf = at(-31 * MINUTE_MS).toISOString();
    pages = [
      feed({ sources: [source, { ...source, name: "rivers", asOf }, { ...source, name: "tides", asOf: null }] }),
    ];
    await syncSignals(bindings);
    const { credit } = source;
    const quakes = { name: "quakes", credit, asOf: wib(Date.parse(String(source.asOf)) - at(0).getTime()) };
    const rivers = { name: "rivers", credit, asOf: wib(-31 * MINUTE_MS), well: false };
    const tides = { name: "tides", credit, asOf: null, well: false };
    expect(await stopped()).toBe(2);
    expect(await told()).toEqual({ away: null, sources: [rivers, tides, { ...quakes, well: true }] });
    // A BPBD's desk, and one with no data-processor at all.
    expect([await stopped(3), (await asked("/desk/sources", 3)).status]).toEqual([null, 403]);
    expect(await stopped(2, testBindings({}, { clock, signals }).bindings)).toBeNull();
    const heard = wib(0);
    clock.advance(10 * MINUTE_MS);
    expect((await told()).away).toBeNull();
    clock.advance(1);
    const last = { ...quakes, well: false };
    expect(await told()).toEqual({ away: heard, sources: [last, rivers, tides] });
    expect(await stopped()).toBe(3);
  });
});
