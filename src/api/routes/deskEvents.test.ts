import { type AddressInfo, createServer } from "node:net";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import { onServer, urlOf } from "../../../db/testServer";
import { edgeCache } from "../../adapters/cache/edgeCache";
import { deskHub } from "../../platform/deskHub";
import { listen } from "../../platform/postgres";
import type { Principal, StaffPrincipal } from "../../ports/identity";
import { browser, freshNumber, manualClock, query, testBindings, testDatabase } from "../../testing/api";
import { sendDraft, startDraft } from "../../testing/walk";
import { api } from "../app";
import type { ApiBindings } from "../context";

// Pusdalops, and a BPBD's own desk.
const NATIONAL = 2;
const REGIONAL = 3;
const VILLAGE = "11.08.03.2031";

let hub = deskHub();
const open: ReadableStreamDefaultReader<Uint8Array>[] = [];
beforeEach(() => {
  hub = deskHub();
});
afterEach(async () => {
  for (const reader of open.splice(0)) await reader.cancel();
  vi.useRealTimers();
});

const fetchApi = (request: Request) =>
  api.app.fetch(request, {
    ...testBindings({}, { deskEvents: hub.events }).bindings,
    db: testDatabase(),
  } satisfies ApiBindings);

const ask = async (session: number | null) => {
  const headers: Record<string, string> = { "x-client-address": "198.51.100.2" };
  if (session !== null) headers.cookie = `seeded_session=${(SEEDED_SESSIONS[session] as { token: string }).token}`;
  return fetchApi(new Request("http://localhost/api/desk/events", { headers }));
};

// What the desk hears, one message after the other.
async function desk(session: number) {
  const response = await ask(session);
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  open.push(reader);
  const next = async () => {
    const { value, done } = await reader.read();
    return done ? null : new TextDecoder().decode(value);
  };
  return { response, reader, next };
}

const change = (areas: readonly string[], ticket: string | null = "LA-241126-01", revision: number | null = 4) =>
  hub.hear(JSON.stringify({ ticket, revision, areas }));

describe("what an open desk hears", () => {
  test("which ticket changed and the revision it is at, and that it may have missed something", async () => {
    const { response, next } = await desk(NATIONAL);
    expect(response.status).toBe(200);
    expect(
      ["content-type", "cache-control", "x-accel-buffering", "x-robots-tag"].map((name) => response.headers.get(name)),
    ).toEqual(["text/event-stream; charset=utf-8", "private, no-store, no-transform", "no", "noindex"]);
    expect(await next()).toBe("retry: 3000\n\n");
    change(["11.08"]);
    expect(await next()).toBe('event: changed\ndata: {"ticket":"LA-241126-01","revision":4}\n\n');
    change(["31"], null, null);
    expect(await next()).toBe('event: changed\ndata: {"ticket":null,"revision":null}\n\n');
    hub.missed();
    expect(await next()).toBe("event: missed\ndata: {}\n\n");
  });

  test("a BPBD hears of its own region alone, and of a ticket given to another or to it", async () => {
    const { next } = await desk(REGIONAL);
    await next();
    change(["99.99"]);
    change(["99.99", "11.08"], "LA-241126-02");
    expect(await next()).toContain("LA-241126-02");
  });

  test("the line is kept alive, and ends after five minutes for the browser to open anew", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    const { next } = await desk(NATIONAL);
    await next();
    vi.advanceTimersByTime(25_000);
    expect(await next()).toBe(": still here\n\n");
    for (let n = 2; n < 12; n += 1) {
      vi.advanceTimersByTime(25_000);
      expect(await next()).toBe(": still here\n\n");
    }
    vi.advanceTimersByTime(25_000 - 1);
    const last = next();
    vi.advanceTimersByTime(1);
    expect(await last).toBeNull();
    change(["11.08"]);
  });

  test("the line ends at the next beat for whoever signed out or works elsewhere, and for no other reason", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    const { bindings } = testBindings({}, { deskEvents: hub.events });
    const headers = {
      "x-client-address": "198.51.100.2",
      cookie: `seeded_session=${(SEEDED_SESSIONS[REGIONAL] as { token: string }).token}`,
    };
    const officer = (await bindings.identity.resolve(new Headers(headers))) as StaffPrincipal;
    let now: () => Promise<Principal> = async () => officer;
    const line = async () => {
      now = async () => officer;
      const identity = { ...bindings.identity, resolve: () => now() };
      const response = await api.app.fetch(new Request("http://localhost/api/desk/events", { headers }), {
        ...bindings,
        identity,
      });
      const reader = (response.body as ReadableStream<Uint8Array>).getReader();
      open.push(reader);
      await reader.read();
      return async () => {
        vi.advanceTimersByTime(25_000);
        return (await reader.read()).done;
      };
    };
    const beat = await line();
    now = () => Promise.reject(new Error("the database is away"));
    expect(await beat()).toBe(false);
    now = async () => ({ ...officer, scope: { level: "regency", code: "93.05" } });
    expect(await beat()).toBe(true);
    const next = await line();
    now = async () => ({ kind: "anonymous" });
    expect(await next()).toBe(true);
  });

  test("a check still under way when the desk closes says nothing more", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    const { reader, next } = await desk(NATIONAL);
    await next();
    vi.advanceTimersByTime(25_000);
    await reader.cancel();
    vi.useRealTimers();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await next()).toBeNull();
  });

  test("a desk that closes, and a server that stops, leave nothing behind", async () => {
    const [gone, stays] = [await desk(NATIONAL), await desk(NATIONAL)];
    await gone.reader.cancel();
    change(["11.08"]);
    await stays.next();
    expect(await stays.next()).toContain("changed");
    hub.close();
    expect(await stays.next()).toBeNull();
    change(["11.08"]);
  });

  test("no one else is let in, nor an account with too many open", async () => {
    expect((await ask(null)).status).toBe(401);
    const full = { subscribe: () => null };
    const response = await api.app.fetch(
      new Request("http://localhost/api/desk/events", {
        headers: {
          "x-client-address": "198.51.100.2",
          cookie: `seeded_session=${(SEEDED_SESSIONS[NATIONAL] as { token: string }).token}`,
        },
      }),
      testBindings({}, { deskEvents: full }).bindings,
    );
    expect(response.status).toBe(503);
  });

  test("over its hourly reads the account is refused as on any other read", async () => {
    await query`delete from rate_counter`;
    const statuses = new Set<number>();
    for (let n = 0; n < 1201; n += 1) {
      const response = await ask(NATIONAL);
      statuses.add(response.status);
      await response.body?.cancel();
    }
    expect([...statuses]).toEqual([200, 429]);
    await query`delete from rate_counter`;
  });
});

describe("what the database tells", () => {
  const here = async () => {
    const [{ name }] = (await query<{ name: string }>`select current_database() as name`) as [{ name: string }];
    return name;
  };
  const listenersNow = async () =>
    Number(
      (
        await query<{ n: number }>`select count(*)::int as n from pg_stat_activity
          where datname = ${await here()} and query = 'listen desk'`
      )[0]?.n,
    );
  const listening = async () => {
    for (let n = 0; n < 200 && (await listenersNow()) === 0; n += 1)
      await new Promise((resolve) => setTimeout(resolve, 25));
  };
  const until = async (done: () => boolean) => {
    for (let n = 0; n < 200 && !done(); n += 1) await new Promise((resolve) => setTimeout(resolve, 25));
  };

  test("a report sent, a ticket moved from one area to another, and nothing for a write that changes nothing", async () => {
    const heard: unknown[] = [];
    let missed = 0;
    const changes = listen(
      urlOf(await here()),
      "desk",
      (payload) => heard.push(JSON.parse(payload)),
      () => {
        missed += 1;
      },
    );
    try {
      await listening();
      const phone = browser(fetchApi);
      const ticket = await sendDraft(phone, await startDraft(phone, freshNumber().typed), VILLAGE, {
        tick: () => undefined,
      });
      await until(() => heard.length >= 1);
      expect(heard[0]).toEqual({ ticket, revision: 0, areas: ["11.08"] });
      heard.length = 0;
      await query`update ticket set revision = revision where ticket_number = ${ticket}`;
      await query`update ticket set assigned_area = '31', revision = revision + 1 where ticket_number = ${ticket}`;
      await until(() => heard.length >= 1);
      expect(heard).toEqual([{ ticket, revision: 1, areas: ["11.08", "31"] }]);
      expect(missed).toBe(0);
    } finally {
      await changes.close();
    }
  }, 60_000);

  test("an officer's change: the feed and their region's clusters forgotten here at once, and told to the others", async () => {
    const heard: string[] = [];
    const changes = listen(
      urlOf(await here()),
      "desk",
      (payload) => heard.push(payload),
      () => undefined,
    );
    try {
      await listening();
      // A process that keeps what it reads.
      const clock = manualClock(Date.now());
      const keeping = testBindings({}, { clock, edge: edgeCache(clock) }).bindings;
      const keepingApi = (request: Request) =>
        api.app.fetch(request, { ...keeping, db: testDatabase() } satisfies ApiBindings);
      const officer = (session: number) => {
        const phone = browser(keepingApi);
        phone.cookies.set("seeded_session", (SEEDED_SESSIONS[session] as { token: string }).token);
        return phone;
      };
      // Two reports of one event in one village, from two numbers.
      const report = async () => {
        const phone = browser(keepingApi);
        return sendDraft(phone, await startDraft(phone, freshNumber().typed), "11.08.03.2032", {
          tick: () => undefined,
        });
      };
      const [first, other] = [await report(), await report()];
      // The second report's walk read the clusters before it was sent.
      clock.advance(10_000);
      const cluster = async (session: number, ticket: string) =>
        (
          (await officer(session).call("GET", `/desk/reports/${ticket}`)).json as {
            cluster: { tickets: string[] } | null;
          }
        ).cluster?.tickets ?? null;
      expect([await cluster(NATIONAL, first), await cluster(REGIONAL, first)]).toEqual([
        [first, other],
        [first, other],
      ]);
      const bpbd = officer(REGIONAL);
      await bpbd.call("POST", `/desk/reports/${other}/view`);
      const { revision } = (await bpbd.call("GET", `/desk/reports/${other}`)).json as { revision: number };
      const moved = await bpbd.call("POST", `/desk/reports/${other}/status`, {
        to: "invalid",
        revision,
        note: "Laporan uji coba saja",
      });
      expect(moved.status).toBe(200);
      // The BPBD's own desk at once; Pusdalops' within the seconds its clusters are kept.
      expect([await cluster(REGIONAL, first), await cluster(NATIONAL, first)]).toEqual([null, [first, other]]);
      await until(() => heard.some((one) => one.includes("forget")));
      expect(heard.filter((one) => one.includes("forget")).map((one) => JSON.parse(one))).toEqual([
        { forget: ["feed", "clusters regency 11.08"] },
      ]);
    } finally {
      await changes.close();
    }
  }, 60_000);

  test("a connection lost is opened again and says that something may have passed; closed, it stays closed", async () => {
    let missed = 0;
    const heard: string[] = [];
    const changes = listen(
      urlOf(await here()),
      "desk",
      (payload) => heard.push(payload),
      () => {
        missed += 1;
      },
    );
    const name = await here();
    const kill = () =>
      onServer((client) =>
        client.query(
          "select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and query = 'listen desk'",
          [name],
        ),
      );
    await listening();
    await kill();
    await until(() => missed === 1);
    expect(missed).toBe(1);
    await query`select pg_notify('desk', 'again')`;
    await until(() => heard.length > 0);
    expect(heard).toEqual(["again"]);
    await changes.close();
    expect(await listenersNow()).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect([await listenersNow(), missed]).toEqual([0, 1]);
  }, 60_000);

  test("a database that cannot be reached is tried again, until it is closed", async () => {
    let tried = 0;
    const server = createServer((socket) => {
      tried += 1;
      socket.destroy();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const pace = { firstMs: 5, longestMs: 20, checkMs: 1000 };
    const nothing = () => undefined;
    const changes = listen(`postgres://127.0.0.1:${port}/none`, "desk", nothing, nothing, pace);
    await until(() => tried >= 4);
    expect(tried).toBeGreaterThanOrEqual(4);
    await changes.close();
    const then = tried;
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(tried - then).toBeLessThanOrEqual(1);
    server.close();
  });

  test("a connection that says nothing is asked now and then whether it is still there", async () => {
    const pace = { firstMs: 5, longestMs: 20, checkMs: 20 };
    const nothing = () => undefined;
    const changes = listen(urlOf(await here()), "desk", nothing, nothing, pace);
    let asked = 0;
    for (let n = 0; n < 100 && asked === 0; n += 1) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      asked = Number(
        (
          await query<{ n: number }>`select count(*)::int as n from pg_stat_activity
            where datname = ${await here()} and query = 'select 1' and pid <> pg_backend_pid()`
        )[0]?.n,
      );
    }
    expect(asked).toBe(1);
    await changes.close();
  });
});
