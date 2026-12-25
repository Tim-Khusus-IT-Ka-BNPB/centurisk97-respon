import { describe, expect, test, vi } from "vitest";
import { edgeCache } from "../adapters/cache/edgeCache";
import { MEMORY_S3, memoryBucket } from "../adapters/s3/memoryBucket";
import { s3PhotoStore } from "../adapters/s3/store";
import type { EdgeCache } from "../ports/edgeCache";
import type { PhotoStore } from "../ports/photoStore";
import { failingDatabase, query, testDatabase } from "../testing/api";
import { phone, vapidKeys } from "../testing/push";
import { pagePolicy } from "./answerHeaders";
import { createApp, readSettings } from "./app";
import type { Database } from "./database";
import type { LogLine } from "./log";
import type { AppEnv, Settings } from "./settings";

const ORIGIN = "http://localhost:5173";
const SETTINGS = {
  APP_ENV: "test",
  APP_ORIGIN: ORIGIN,
  KEY_HMAC_SECRET: "test-sample-hmac-key-at-least-32-bytes",
  IDENTITY_ADAPTER: "seeded",
  DATABASE_URL: "postgres://localhost:5432/respon_test",
  MODEL_MODE: "off",
  // A clock before every row any test file writes, the sweep test's own past day included, so a
  // scheduled run never expires another file's drafts while that file is still using them.
  CLOCK_FIXED: "2000-01-01T00:00:00.000Z",
};

// Where the server runs and which of its addresses is the main one, for what a search engine may list.
type Place = {
  readonly appEnv?: AppEnv;
  readonly mainOrigin?: string;
  readonly auth?: Settings["auth"];
  readonly development?: boolean;
  readonly pagesKept?: EdgeCache;
  readonly photos?: PhotoStore;
};

function app(source: Record<string, string> = SETTINGS, db: Database = testDatabase(), place: Place = {}) {
  const lines: LogLine[] = [];
  const started = readSettings(source, (_level, line) => lines.push(line));
  if (started === null) throw new Error("settings refused");
  const running = createApp({
    ...started,
    settings: { ...started.settings, appEnv: place.appEnv ?? started.settings.appEnv, auth: place.auth ?? null },
    db,
    photos: place.photos ?? s3PhotoStore(MEMORY_S3, memoryBucket().fetcher),
    pages: async (pageRequest, context) => {
      const { pathname } = new URL(pageRequest.url);
      if (pathname === "/nonce" || pathname === "/numbers") return new Response(context.nonce);
      if (pathname === "/read") return context.api("GET", "/health");
      if (pathname === "/help") return new Response(`asked by ${pageRequest.headers.get("x-client-address")}`);
      if (pathname === "/own")
        return new Response("own", {
          headers: { "cache-control": "private, no-store", "referrer-policy": "strict-origin" },
        });
      if (pathname === "/context")
        return Response.json({ origin: context.origin, mainOrigin: context.mainOrigin, indexable: context.indexable });
      return new Response(`page ${context.runtime}`, { headers: { "x-page": "1" } });
    },
    runtime: "test-runtime",
    ...(place.mainOrigin === undefined ? {} : { mainOrigin: place.mainOrigin }),
    ...(place.development === undefined ? {} : { development: place.development }),
    ...(place.pagesKept === undefined ? {} : { pagesKept: place.pagesKept }),
  });
  return { running, lines };
}

describe("one fetch for every request", () => {
  test("api addresses go to the api", async () => {
    const response = await app().running.fetch(
      new Request("http://localhost/api/health", { headers: { "x-client-address": "::1" } }),
    );
    expect([response.status, await response.text()]).toEqual([200, "ok"]);
  });

  test("other addresses go to the pages, with the referrer kept inside the site", async () => {
    const response = await app().running.fetch(new Request("http://localhost/"));
    expect(await response.text()).toBe("page test-runtime");
    expect(response.headers.get("referrer-policy")).toBe("same-origin");
    // The phone's model and system version are asked for, for the desk's misuse list.
    expect(response.headers.get("accept-ch")).toBe("Sec-CH-UA-Model, Sec-CH-UA-Platform-Version");
    expect(response.headers.get("x-page")).toBe("1");
  });

  test("a page read reaches the api through the bridge", async () => {
    const response = await app().running.fetch(
      new Request("http://localhost/read", { headers: { "x-client-address": "::1" } }),
    );
    expect(await response.text()).toBe("ok");
  });
});

describe("where a page may load from", () => {
  const drawn = async (place: Place = {}) => {
    const response = await app(SETTINGS, testDatabase(), place).running.fetch(new Request("http://localhost/nonce"));
    return { nonce: await response.text(), policy: response.headers.get("content-security-policy") };
  };

  test("each page is drawn with a nonce of its own, the one its policy names", async () => {
    const [first, second] = [await drawn(), await drawn()];
    expect(first.nonce).not.toBe("");
    expect(first.policy).toBe(pagePolicy(first.nonce, null));
    expect(second.nonce).not.toBe(first.nonce);
  });

  test("a form may lead on to the auth of the address opened", async () => {
    const issuer = "https://auth.example.test";
    const { nonce, policy } = await drawn({ auth: { issuer, clientId: "respon", clientSecret: "uji" } });
    expect(policy).toBe(pagePolicy(nonce, issuer));
  });

  test("in development, with Vite's own scripts, a page has neither", async () => {
    expect(await drawn({ development: true })).toEqual({ nonce: "", policy: null });
  });
});

describe("a public page many ask for", () => {
  const asked = async (place: Place) => {
    const { running } = app(SETTINGS, testDatabase(), place);
    const answers = [];
    for (const name of ["203.0.113.1", "203.0.113.2"])
      answers.push(
        await running.fetch(new Request("http://localhost/help", { headers: { "x-client-address": name } })),
      );
    return Promise.all(answers.map(async (one) => [one.headers.get("cache-control"), await one.text()]));
  };

  test("is drawn once where pages are kept, with what a browser is told unchanged, and anew where none are", async () => {
    const drawn = ["private, no-cache", "asked by 203.0.113.1"];
    expect(await asked({ pagesKept: edgeCache({ now: () => 0 }) })).toEqual([drawn, drawn]);
    expect(await asked({})).toEqual([drawn, ["private, no-cache", "asked by 203.0.113.2"]]);
  });

  test("carries a nonce of its own for each who asks, the one its policy names", async () => {
    const { running } = app(SETTINGS, testDatabase(), { pagesKept: edgeCache({ now: () => 0 }) });
    const nonces = [];
    for (let asked = 0; asked < 3; asked++) {
      const response = await running.fetch(new Request("http://localhost/numbers"));
      const nonce = await response.text();
      expect(response.headers.get("content-security-policy")).toBe(pagePolicy(nonce, null));
      nonces.push(nonce);
    }
    expect(new Set(nonces).size).toBe(3);
  });
});

describe("what a search engine and a shared cache may do with a page", () => {
  const seen = async (place: Place, path = "/context") => {
    const response = await app(SETTINGS, testDatabase(), place).running.fetch(new Request(`http://localhost${path}`));
    return {
      robots: response.headers.get("x-robots-tag"),
      cache: response.headers.get("cache-control"),
      context: path === "/context" ? await response.json() : null,
    };
  };

  test("outside production no page is listed, and the page is told so", async () => {
    expect(await seen({})).toEqual({
      robots: "noindex",
      cache: "private, no-cache",
      context: { origin: ORIGIN, mainOrigin: ORIGIN, indexable: false },
    });
    expect((await seen({ appEnv: "staging" })).context).toMatchObject({ indexable: false });
  });

  test("production may be listed at its main address only, which every address names", async () => {
    expect(await seen({ appEnv: "production" })).toEqual({
      robots: null,
      cache: "private, no-cache",
      context: { origin: ORIGIN, mainOrigin: ORIGIN, indexable: true },
    });
    const main = "https://respon.example.test";
    expect(await seen({ appEnv: "production", mainOrigin: main })).toEqual({
      robots: "noindex",
      cache: "private, no-cache",
      context: { origin: ORIGIN, mainOrigin: main, indexable: false },
    });
  });

  test("a page that set a stricter cache rule of its own keeps it", async () => {
    expect((await seen({ appEnv: "production" }, "/own")).cache).toBe("private, no-store");
  });

  test("a page that set a stricter referrer rule of its own keeps it", async () => {
    const response = await app().running.fetch(new Request("http://localhost/own"));
    expect(response.headers.get("referrer-policy")).toBe("strict-origin");
  });
});

describe("settings at start", () => {
  test("a bad setting refuses the start and is named, never its value", () => {
    const lines: LogLine[] = [];
    const started = readSettings(
      { ...SETTINGS, MODEL_API_KEY: "sk-live-should-not-print", APP_ORIGIN: "https://example.test" },
      (_level, line) => lines.push(line),
    );
    expect(started).toBeNull();
    expect(lines).toEqual([{ event: "settings.refused", settings: ["APP_ORIGIN", "MODEL_API_KEY"] }]);
    expect(JSON.stringify(lines)).not.toContain("sk-live");
  });

  test("an unexpected failure while reading them is not swallowed", () => {
    const broken = new Proxy(SETTINGS, {
      get() {
        throw new TypeError("environment broke");
      },
    });
    expect(() => readSettings(broken)).toThrow("environment broke");
  });
});

describe("what is read as the server starts", () => {
  // How often the words of every village's name were gone through.
  const counted = () => {
    const real = testDatabase();
    let reads = 0;
    const db: Database = {
      query: (text, values) => {
        if (text.includes("unnest(string_to_array")) reads += 1;
        return real.query(text, values);
      },
      batch: (queries) => real.batch(queries),
    };
    return { db, reads: () => reads };
  };
  const search = (running: ReturnType<typeof app>["running"]) =>
    running.fetch(new Request(`${ORIGIN}/api/places/search?q=aceh`, { headers: { "x-client-address": "10.3.1.1" } }));

  test("the words of the places' names, once, however many search meanwhile", async () => {
    const { db, reads } = counted();
    const { running, lines } = app(SETTINGS, db);
    const [, ...answers] = await Promise.all([running.ready(), search(running), search(running)]);
    expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
    expect(reads()).toBe(1);
    expect(lines.filter((line) => line.event !== "request")).toEqual([]);
  });

  test("with no place data yet there is nothing to read", async () => {
    const { db, reads } = counted();
    const none: Database = {
      query: async (text, values) =>
        text.includes("from place_snapshot") ? { rows: [], rowCount: 0 } : db.query(text, values),
      batch: db.batch,
    };
    const { running, lines } = app(SETTINGS, none);
    await running.ready();
    expect([reads(), lines]).toEqual([0, []]);
  });

  test("a database away is logged, and the first search reads them itself", async () => {
    const { running, lines } = app(SETTINGS, failingDatabase("no words near a sukamaju row", "42P01"));
    await running.ready();
    expect(lines).toEqual([{ event: "ready.failed", errorCode: "ready.failed", sqlState: "42P01" }]);
  });

  test("read again by the next search when the first read failed", async () => {
    const { db, reads } = counted();
    let away = true;
    const once: Database = {
      query: async (text, values) => {
        // A snapshot of its own, whose words nothing has read yet.
        if (text.includes("from place_snapshot"))
          return { rows: [{ id: 990_001, data_date: "2026-01-01" }], rowCount: 1 };
        if (away && text.includes("unnest(string_to_array")) throw new Error("away");
        return db.query(text, values);
      },
      batch: db.batch,
    };
    const { running, lines } = app(SETTINGS, once);
    await running.ready();
    expect(lines).toEqual([{ event: "ready.failed", errorCode: "ready.failed" }]);
    away = false;
    expect([(await search(running)).status, (await search(running)).status, reads()]).toEqual([200, 200, 1]);
  });
});

describe("the run every 15 minutes", () => {
  test("queues the warnings, then runs the sweep, and logs both", async () => {
    const { running, lines } = app();
    await expect(running.scheduled()).resolves.toBeUndefined();
    expect(lines.map((line) => line.event)).toEqual(["warnings.done", "sweep.done"]);
  });

  test("each minute outside data is copied and reports are looked up; with data-processor away it goes on", async () => {
    const data = { DATA_URL: "http://localhost:1", DATA_SECRET: "test-sample-data-secret-at-least-32-bytes" };
    const { running, lines } = app({ ...SETTINGS, ...data });
    await running.minutely();
    expect(lines).toEqual([{ event: "signals.failed", errorCode: "signals.unreachable" }]);
  });

  test("a failed minute is logged by its SQL state when it has one, and the next one tries again", async () => {
    const plain = app(SETTINGS, failingDatabase("network lost near a sukamaju row"));
    await plain.running.minutely();
    expect(plain.lines).toEqual([{ event: "backing.failed", errorCode: "backing.failed" }]);
    const coded = app(SETTINGS, failingDatabase("broken", "42P01"));
    await coded.running.minutely();
    expect(coded.lines).toEqual([{ event: "backing.failed", errorCode: "backing.failed", sqlState: "42P01" }]);
  });

  test("each minute the estimates are asked for on their own: neither they nor the backing stops the other", async () => {
    const data = { DATA_URL: "http://localhost:1", DATA_SECRET: "test-sample-data-secret-at-least-32-bytes" };
    const real = testDatabase();
    // Everything reads as usual but what asks for this.
    const without = (asked: string): Database => ({
      query: async (text, values) => {
        if (text.includes(asked)) throw Object.assign(new Error(`no ${asked} near sukamaju`), { code: "42P01" });
        return real.query(text, values);
      },
      batch: (queries) => real.batch(queries),
    });
    const failed = (step: string) => ({ event: `${step}.failed`, errorCode: `${step}.failed`, sqlState: "42P01" });
    const minute = async (asked: string) => {
      const { running, lines } = app({ ...SETTINGS, ...data }, without(asked));
      await running.minutely();
      return lines.filter((line) => line.event !== "signals.failed");
    };
    expect(await minute("report_estimate")).toEqual([failed("estimates")]);
    // When a report was last looked at is asked by the backing alone.
    expect(await minute("b.checked_at")).toEqual([failed("backing")]);
    expect(await minute("report_version")).toEqual([failed("backing"), failed("estimates")]);
  });

  test("telling the queued warnings is logged when some were told, and when it failed", async () => {
    const keys = await vapidKeys();
    const source = {
      ...SETTINGS,
      PUSH_PUBLIC_KEY: keys.publicKey,
      PUSH_PRIVATE_KEY: keys.privateKey,
      PUSH_SUBJECT: "mailto:uji@example.test",
    };
    const quiet = app(source);
    await quiet.running.deliver();
    expect(quiet.lines).toEqual([]);
    const { target } = await phone();
    await query`insert into warning_subscription (endpoint, p256dh, auth, district_code, regency_code, district_name,
        hazards, threshold, created_at)
      values (${target.endpoint}, ${target.p256dh}, ${target.auth}, '32.01.01', '32.01', 'Uji', 15, 1, now())`;
    await query`insert into warning_queue (device, regency_code, hazard, date, level, regency_name, endpoint, queued_at, due_at)
      values ('0123456789abcdef', '32.01', 'BNJ', '2000-01-02', 3, 'Kab. Bogor', ${target.endpoint}, '2000-01-01', '2000-01-01')`;
    const sent = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(null, { status: 201 }));
    try {
      const told = app(source);
      await told.running.deliver();
      expect(sent).toHaveBeenCalledTimes(1);
      expect(told.lines).toEqual([{ event: "warnings.told", count: 1, durationMs: expect.any(Number) }]);
    } finally {
      sent.mockRestore();
      await query`delete from warning_subscription where endpoint = ${target.endpoint}`;
    }
    const broken = app(source, failingDatabase("no table", "42P01"));
    await broken.running.deliver();
    expect(broken.lines).toEqual([
      { event: "warnings.telling.failed", errorCode: "warnings.telling.failed", sqlState: "42P01" },
    ]);
  });

  test("warnings that could not be queued are logged as their own step, and the sweep still runs", async () => {
    const real = testDatabase();
    // The sweep reads and writes as usual; the warnings' first read breaks.
    const db: Database = {
      query: async (text, values) => {
        if (text.includes("warning_pause"))
          throw Object.assign(new Error('relation "warning_pause" does not exist'), { code: "42P01" });
        return real.query(text, values);
      },
      batch: (queries) => real.batch(queries),
    };
    const push = await vapidKeys();
    const { running, lines } = app(
      { ...SETTINGS, PUSH_PUBLIC_KEY: push.publicKey, PUSH_PRIVATE_KEY: push.privateKey, PUSH_SUBJECT: push.subject },
      db,
    );
    await expect(running.scheduled()).rejects.toThrow("Scheduled warnings failed");
    expect(lines.map((line) => line.event)).toEqual(["warnings.failed", "sweep.done"]);
    expect(lines[0]).toEqual({ event: "warnings.failed", errorCode: "warnings.failed", sqlState: "42P01" });
  });

  test("a file store that does not answer fails the sweep, and the warnings were queued before it", async () => {
    const photos = s3PhotoStore(MEMORY_S3, () => Promise.reject(new Error("no answer")));
    await query`insert into photo_removal (store_key, queued_at) values ('left/behind.jpg', now())`;
    const { running, lines } = app(SETTINGS, testDatabase(), { photos });
    await expect(running.scheduled()).rejects.toThrow("Scheduled sweep failed");
    expect(lines.map((line) => line.event)).toEqual(["warnings.done", "sweep.failed"]);
    await query`delete from photo_removal`;
  });

  test("a failed run is logged without the driver's message, by its SQL state when it has one", async () => {
    const plain = app(SETTINGS, failingDatabase("network lost near a sukamaju row"));
    await expect(plain.running.scheduled()).rejects.toThrow("Scheduled warnings and sweep failed");
    expect(plain.lines).toEqual([
      { event: "warnings.failed", errorCode: "warnings.failed" },
      { event: "sweep.failed", errorCode: "sweep.failed" },
    ]);
    const coded = app(SETTINGS, failingDatabase('relation "report_draft" does not exist near sukamaju', "42P01"));
    await expect(coded.running.scheduled()).rejects.toThrow("Scheduled warnings and sweep failed");
    expect(coded.lines.at(-1)).toEqual({ event: "sweep.failed", errorCode: "sweep.failed", sqlState: "42P01" });
    expect(JSON.stringify(coded.lines)).not.toContain("sukamaju");
  });
});
