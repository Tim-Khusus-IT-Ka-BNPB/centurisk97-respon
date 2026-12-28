import { randomBytes } from "node:crypto";
import { type AddressInfo, createServer, connect as dial } from "node:net";
import { describe, expect, test } from "vitest";
import { onServer, urlOf } from "../../db/testServer.ts";
import { testDatabase } from "../testing/api";
import { atomically, inTurn, rows, run, sql } from "./database";
import { connect, migrateDatabase, openDatabase, postgresDatabase, postgresPool, timedWork } from "./postgres";

// Any database will do for a connection of its own; the server always has this one.
const TEMPLATE_PEER = "postgres";

describe("the Postgres database", () => {
  test("a new database gets every migration when connected, and a second connect changes nothing", async () => {
    const name = `respon_empty_${randomBytes(6).toString("hex")}`;
    await onServer((client) => client.query(`create database ${name}`));
    try {
      for (let times = 0; times < 2; times += 1) {
        const { db, close } = await connect(urlOf(name));
        expect(await rows(db, sql`select count(*) as tables from pg_tables where schemaname = 'public'`)).toEqual([
          { tables: 73 },
        ]);
        await close();
      }
    } finally {
      await onServer((client) => client.query(`drop database if exists ${name} with (force)`));
    }
  });

  test("servers starting at one moment on a new database: one migrates, the others wait for it", async () => {
    const name = `respon_empty_${randomBytes(6).toString("hex")}`;
    await onServer((client) => client.query(`create database ${name}`));
    try {
      await Promise.all(Array.from({ length: 4 }, () => migrateDatabase(urlOf(name))));
      const { db, close } = openDatabase(urlOf(name));
      const [applied] = await rows<{ times: number }>(
        db,
        sql`select max(n)::int as times from (select count(*) as n from drizzle.__drizzle_migrations group by hash) h`,
      );
      expect(applied?.times).toBe(1);
      await close();
    } finally {
      await onServer((client) => client.query(`drop database if exists ${name} with (force)`));
    }
  });

  test("the timed work is one process's, until it ends or its connection does", async () => {
    const [first, second] = [timedWork(urlOf(TEMPLATE_PEER)), timedWork(urlOf(TEMPLATE_PEER))];
    const holders = () =>
      onServer(async (client) => {
        const { rows: found } = await client.query(
          "select pid from pg_locks where locktype = 'advisory' and objid = 7002 and database = (select oid from pg_database where datname = current_database())",
        );
        return found.map((one) => one.pid as number);
      });
    try {
      // Two runs due at one moment are both this process's.
      expect(await Promise.all([first.mine(), first.mine()])).toEqual([true, true]);
      expect([await second.mine(), await first.mine(), await second.mine()]).toEqual([false, true, false]);
      const [held, ...others] = await holders();
      expect(others).toEqual([]);
      await onServer((client) => client.query("select pg_terminate_backend($1)", [held]));
      expect(await first.mine()).toBe(false);
      expect([await second.mine(), await first.mine()]).toEqual([true, false]);
      await second.close();
      expect(await first.mine()).toBe(true);
    } finally {
      await first.close();
      await second.close();
    }
    expect(await holders()).toEqual([]);
  });

  test("with the database out of reach, the timed work is nobody's", async () => {
    const lost = timedWork("postgres://127.0.0.1:1/tiada");
    expect(await lost.mine()).toBe(false);
    await lost.close();
  });

  test("a question is answered as it is, not compiled first, by one process", async () => {
    const { db, close } = openDatabase(urlOf(TEMPLATE_PEER));
    expect(await rows(db, sql`show jit`)).toEqual([{ jit: "off" }]);
    expect(await rows(db, sql`show max_parallel_workers_per_gather`)).toEqual([
      { max_parallel_workers_per_gather: "0" },
    ]);
    await close();
  });

  test("a query waits its time for a connection and for an answer, no longer; with no limits it waits on", async () => {
    const limited = openDatabase(urlOf(TEMPLATE_PEER), { max: 1, turnMs: 100, statementMs: 300 });
    const patient = openDatabase(urlOf(TEMPLATE_PEER), { max: 1 });
    try {
      const slow = expect(limited.db.query("select pg_sleep(5)", [])).rejects.toMatchObject({ code: "57014" });
      await expect(limited.db.query("select 1", [])).rejects.toThrow("timeout");
      await slow;
      expect((await limited.db.query("select 1 as one", [])).rows).toEqual([{ one: 1 }]);
      const [, second] = await Promise.all([
        patient.db.query("select pg_sleep(0.5)", []),
        patient.db.query("select 1 as one", []),
      ]);
      expect(second.rows).toEqual([{ one: 1 }]);
    } finally {
      await limited.close();
      await patient.close();
    }
  });

  test("an idle connection the server closes is let go, and the next query opens another", async () => {
    const pool = postgresPool(urlOf(TEMPLATE_PEER), { max: 1 });
    const db = postgresDatabase(pool);
    try {
      const [{ pid }] = (await db.query("select pg_backend_pid() as pid", [])).rows as [{ pid: number }];
      await onServer((client) => client.query("select pg_terminate_backend($1)", [pid]));
      // The pool hears of the closed connection a moment later; the process must outlive it.
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect((await db.query("select 1 as one", [])).rows).toEqual([{ one: 1 }]);
    } finally {
      await pool.end();
    }
  });

  test("a connection lost in the middle of a batch fails that batch alone, and the next one runs", async () => {
    const pool = postgresPool(urlOf(TEMPLATE_PEER), { max: 1 });
    const db = postgresDatabase(pool);
    try {
      const cut = db.batch([sql`select pg_terminate_backend(pg_backend_pid())`]);
      await expect(cut).rejects.toThrow();
      expect(await db.batch([sql`select 1 as one`])).toMatchObject([{ rows: [{ one: 1 }] }]);
    } finally {
      await pool.end();
    }
  });

  test("a server that falls silent is given up on, in a query and in a batch, and asked anew once it is back", async () => {
    // Between the pool and Postgres: while frozen, nothing passes and no connection closes, as with a server that hangs.
    let frozen = false;
    const between = createServer((near) => {
      const far = dial(Number(new URL(urlOf(TEMPLATE_PEER)).port || 5432), "localhost");
      near.on("data", (part) => frozen || far.write(part));
      far.on("data", (part) => frozen || near.write(part));
      for (const [one, other] of [
        [near, far],
        [far, near],
      ] as const)
        one.on("error", () => undefined).on("close", () => other.destroy());
    });
    await new Promise<void>((ready) => between.listen(0, "127.0.0.1", ready));
    const through = new URL(urlOf(TEMPLATE_PEER));
    through.hostname = "127.0.0.1";
    through.port = String((between.address() as AddressInfo).port);
    const pool = postgresPool(through.href, { max: 2, turnMs: 1000, statementMs: 100, silentMs: 200 });
    const db = postgresDatabase(pool);
    try {
      const inside = db.batch([sql`select 1`, sql`select pg_sleep(0.05)`, sql`select 2`]);
      await db.query("select 1", []);
      frozen = true;
      await expect(inside).rejects.toThrow();
      await expect(db.query("select 1", [])).rejects.toThrow();
      frozen = false;
      expect((await db.query("select 1 as one", [])).rows).toEqual([{ one: 1 }]);
    } finally {
      await pool.end();
      between.close();
    }
  });

  test("a batch another transaction overtook waits and runs again; one overtaken every time says so", async () => {
    const db = testDatabase();
    const raw = (text: string) => run(db, { text, values: [] });
    // A sequence counts outside any transaction, so it survives each rolled back attempt.
    await raw("create sequence overtaken_attempts");
    await raw(`create function overtaken(times bigint) returns boolean language plpgsql as $$ begin
        if nextval('overtaken_attempts') <= times then
          raise exception 'overtaken' using errcode = 'serialization_failure';
        end if;
        return true; end $$`);
    try {
      expect(await atomically(db, [sql`select overtaken(${2}) as ok`])).toEqual([[{ ok: true }]]);
      await raw("select setval('overtaken_attempts', 1, false)");
      const from = performance.now();
      await expect(atomically(db, [sql`select overtaken(${100}) as ok`])).rejects.toMatchObject({ code: "40001" });
      // Between the five tries lie four waits of at least 20, 40, 80 and 160 ms. A timer may ring a moment early.
      expect(performance.now() - from).toBeGreaterThanOrEqual(280);
      expect(await rows(db, sql`select last_value from overtaken_attempts`)).toEqual([{ last_value: 5 }]);
    } finally {
      await raw("drop function overtaken(bigint)");
      await raw("drop sequence overtaken_attempts");
    }
  });

  test("a batch is serializable; one in turn on a key waits for the one before it there and sees what it wrote", async () => {
    const isolation = sql`select current_setting('transaction_isolation') as level`;
    const db = testDatabase();
    expect(await atomically(db, [isolation])).toEqual([[{ level: "serializable" }]]);
    const write = sql`insert into rate_counter (limit_id, subject_key, window_start, count) values ('turn', 'a', now(), 1)`;
    const seen = sql`select count(*) as n from rate_counter where limit_id = 'turn'`;
    const first = atomically(db, [inTurn("a"), write, sql`select pg_sleep(0.3)`]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const same = atomically(db, [inTurn("a"), isolation, seen]);
    // Another key waits for nobody.
    expect((await atomically(db, [inTurn("b"), seen]))?.[1]).toEqual([{ n: 0 }]);
    expect((await same)?.slice(1)).toEqual([[{ level: "read committed" }], [{ n: 1 }]]);
    await first;
  });
});
