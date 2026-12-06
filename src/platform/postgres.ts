import { resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { type Database, type Query, type Result, runBatch, sqlState } from "./database.ts";

// Overtaken by another transaction, or caught in a deadlock with one.
const RETRIED = new Set(["40001", "40P01"]);
const SERIALIZE_ATTEMPTS = 5;
// The shortest wait before a second try, in ms. Each later try waits twice as long, and up to as much again is
// left to chance, so batches that lost to the same one do not all come back in the same moment.
const WAIT_MS = 20;
const waitBefore = (attempt: number) => WAIT_MS * 2 ** (attempt - 1) * (1 + Math.random());

const ignored = () => undefined;

// The server, the scripts and the tests all run from the repo root, which is /app in the image.
const MIGRATIONS = resolve("db/migrations");

// Instants come back as ISO 8601 text in UTC and days as YYYY-MM-DD, as the code reads them;
// counts and sums as numbers.
const TIMESTAMPTZ = 1184;
const DATE = 1082;
const INT8 = 20;
const NUMERIC = 1700;
const parseInstant = pg.types.getTypeParser(TIMESTAMPTZ);
const types = {
  getTypeParser(oid: number, format?: "text" | "binary") {
    if (oid === TIMESTAMPTZ) return (text: string) => (parseInstant(text) as Date).toISOString();
    if (oid === DATE) return (text: string) => text;
    if (oid === INT8 || oid === NUMERIC) return (text: string) => Number(text);
    return pg.types.getTypeParser(oid, format);
  },
} as pg.CustomTypesConfig;

const resultOf = (result: pg.QueryResult): Result => ({ rows: result.rows, rowCount: result.rowCount ?? 0 });

export function postgresDatabase(pool: pg.Pool): Database {
  return {
    query: async (text, values) => resultOf(await pool.query(text, values as unknown[])),
    // Serializable, so a batch decides as if alone. Postgres refuses one that another overtook;
    // the whole batch runs again, a few times, before that counts as a lost race. The one that overtook it may
    // still be writing its commit to disk, and until that is done every try loses to it again, so each try
    // waits a little longer than the one before.
    async batch(queries) {
      for (let attempt = 1; ; attempt += 1) {
        try {
          return await once(queries);
        } catch (error) {
          if (attempt >= SERIALIZE_ATTEMPTS || !RETRIED.has(sqlState(error) ?? "")) throw error;
          await pause(waitBefore(attempt));
        }
      }
    },
  };

  async function once(queries: readonly Query[]): Promise<Result[]> {
    const client = await pool.connect();
    try {
      await client.query("begin isolation level serializable");
      const results = await runBatch(
        async (text, values) => resultOf(await client.query(text, values as unknown[])),
        queries,
      );
      await client.query("commit");
      return results;
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }
}

export function postgresPool(url: string, max = 10): pg.Pool {
  const pool = new pg.Pool({ connectionString: url, max, types, options: "-c TimeZone=UTC" });
  // An idle connection the server closed (a restart, a dropped database) is let go; the next query
  // opens another. Unhandled, the pool's error would end the process.
  pool.on("error", ignored);
  return pool;
}

// The database at this address with every migration applied.
export async function connect(url: string): Promise<{ db: Database; close(): Promise<void> }> {
  const pool = postgresPool(url);
  await migrate(drizzle({ client: pool }), { migrationsFolder: MIGRATIONS });
  return { db: postgresDatabase(pool), close: () => pool.end() };
}

// How long a lost connection waits to be opened again, at first and at most, and how often a silent one is asked.
const PACE = { firstMs: 1000, longestMs: 30_000, checkMs: 30_000 };

// What the database tells on this channel, on a connection of its own. Lost, it is opened again, sooner at first and
// then less often, and whoever listens is told that something may have passed unheard.
export function listen(
  url: string,
  channel: string,
  hear: (payload: string) => void,
  missed: () => void,
  pace = PACE,
): { close(): Promise<void> } {
  let closed = false;
  let heardBefore = false;
  let waitMs = pace.firstMs;
  let again: NodeJS.Timeout | undefined;
  let current: pg.Client | null = null;
  const open = async () => {
    const client = new pg.Client({ connectionString: url, keepAlive: true, query_timeout: PACE.checkMs / 3 });
    current = client;
    let check: NodeJS.Timeout | undefined;
    let over = false;
    const lost = () => {
      if (over) return;
      over = true;
      clearInterval(check);
      client.end().catch(ignored);
      if (closed) return;
      again = setTimeout(() => void open(), waitMs);
      waitMs = Math.min(waitMs * 2, pace.longestMs);
    };
    client.on("error", lost);
    client.on("end", lost);
    client.on("notification", ({ payload }) => hear(String(payload)));
    try {
      await client.connect();
      await client.query(`listen ${channel}`);
    } catch {
      lost();
      return;
    }
    // A connection can die without a word: it is asked now and then.
    check = setInterval(() => client.query("select 1").catch(lost), pace.checkMs);
    waitMs = pace.firstMs;
    if (heardBefore) missed();
    heardBefore = true;
  };
  void open();
  return {
    async close() {
      closed = true;
      clearTimeout(again);
      await current?.end().catch(ignored);
    },
  };
}
