import { Socket } from "node:net";
import { resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { type Database, isOvertaken, type Query, type Result, runBatch } from "./database.ts";

const BATCH_ATTEMPTS = 5;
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
    // Serializable, so a batch decides as if alone, unless it waits for its turn on a key. Postgres refuses one
    // that another overtook; the whole batch runs again, a few times, before it is given up. The one that overtook
    // it may still be writing its commit to disk, and until that is done every try loses to it again, so each try
    // waits a little longer than the one before.
    async batch(queries) {
      for (let attempt = 1; ; attempt += 1) {
        try {
          return await once(queries);
        } catch (error) {
          if (attempt >= BATCH_ATTEMPTS || !isOvertaken(error)) throw error;
          await pause(waitBefore(attempt));
        }
      }
    },
  };

  async function once(queries: readonly Query[]): Promise<Result[]> {
    const client = await pool.connect();
    try {
      const isolation = queries[0]?.guard === "inTurn" ? "read committed" : "serializable";
      await client.query(`begin isolation level ${isolation}`);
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

export type PoolLimits = {
  // Connections at most.
  readonly max?: number;
  // How long, in ms, a query waits for its turn on one, and a statement for its answer; 0 or none, for ever.
  readonly turnMs?: number;
  readonly statementMs?: number;
  // How long, in ms, a connection may stay silent before it is cut; none, for ever.
  readonly silentMs?: number;
};

// The server ends a statement at its own limit. One still silent some time after has stopped answering, frozen or gone:
// its connection is cut, so whatever it was in the middle of fails, and the next query opens another.
const cutWhenSilent = (ms: number) => () => {
  const socket = new Socket();
  return socket.setTimeout(ms, () => socket.destroy(new Error("The database gave no answer")));
};

export function postgresPool(
  url: string,
  { max = 10, turnMs = 0, statementMs = 0, silentMs = 0 }: PoolLimits = {},
): pg.Pool {
  // Postgres compiles a large question before it answers it (jit), which on the desk's counts and maps costs more than
  // the answer, and shares it among several processes (parallel workers): hardly sooner, and more work in all when
  // many officers ask at once.
  const pool = new pg.Pool({
    connectionString: url,
    max,
    types,
    keepAlive: true,
    connectionTimeoutMillis: turnMs,
    options: `-c TimeZone=UTC -c jit=off -c max_parallel_workers_per_gather=0 -c statement_timeout=${statementMs}`,
    stream: cutWhenSilent(silentMs),
  });
  // An idle connection the server closed (a restart, a dropped database) is let go; the next query
  // opens another. Unhandled, the pool's error would end the process.
  pool.on("error", ignored);
  // One lost in the middle of a batch fails that batch, and no more.
  pool.on("connect", (client) => client.on("error", ignored));
  return pool;
}

// Locks in the database, each held by one connection and freed when it ends, however it ends. While migrations run,
// of several servers starting at once one runs them and the others wait; the timed work is one process's at a time.
const MIGRATING = 7_001;
const TIMED_WORK = 7_002;
const ASKED_WITHIN = { connectionTimeoutMillis: 10_000, query_timeout: 10_000 };

// Every migration this database has not had. On a connection of its own, whose end lets the next one in.
export async function migrateDatabase(url: string): Promise<void> {
  const client = new pg.Client({
    connectionString: url,
    options: "-c TimeZone=UTC",
    keepAlive: true,
    connectionTimeoutMillis: ASKED_WITHIN.connectionTimeoutMillis,
  });
  await client.connect();
  try {
    await client.query("select pg_advisory_lock($1)", [MIGRATING]);
    await migrate(drizzle({ client }), { migrationsFolder: MIGRATIONS });
  } finally {
    await client.end();
  }
}

type Connected = { readonly db: Database; close(): Promise<void> };

export function openDatabase(url: string, limits?: PoolLimits): Connected {
  const pool = postgresPool(url, limits);
  return { db: postgresDatabase(pool), close: () => pool.end() };
}

// The database at this address with every migration applied.
export async function connect(url: string): Promise<Connected> {
  await migrateDatabase(url);
  return openDatabase(url);
}

// Which of the processes on this database does the timed work: the first to ask, until its connection ends.
export function timedWork(url: string): { mine(): Promise<boolean>; close(): Promise<void> } {
  let holder: pg.Client | null = null;
  let asking: Promise<boolean> | null = null;
  const opened = async () => {
    const client = new pg.Client({ connectionString: url, keepAlive: true, ...ASKED_WITHIN });
    client.on("error", ignored);
    await client.connect();
    return client;
  };
  const ask = async (): Promise<boolean> => {
    let client = holder;
    let held = false;
    try {
      client ??= await opened();
      // Its holder may take the lock again, and a connection that died says so here.
      held = (await client.query("select pg_try_advisory_lock($1) as held", [TIMED_WORK])).rows[0].held;
    } catch {}
    holder = held ? client : null;
    if (!held) await client?.end().catch(ignored);
    return held;
  };
  return {
    // Two runs due at one moment ask together: the lock would refuse the second its own connection.
    mine() {
      asking ??= ask().finally(() => {
        asking = null;
      });
      return asking;
    },
    async close() {
      await holder?.end().catch(ignored);
    },
  };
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
