import { describe, expect, test } from "vitest";
import { edgeCache } from "../adapters/cache/edgeCache";
import { DAY_MS, HOUR_MS } from "../domain/time";
import { run, sql } from "../platform/database";
import { manualClock, testBindings, testDatabase } from "../testing/api";
import { clusterMap, eventMap } from "./clusters";

const NOW = Date.parse("2026-12-01T03:00:00.000Z");
const clock = manualClock(NOW);
const { bindings } = testBindings({}, { clock });

let n = 0;

// A sent report written straight into the tables, from a number of its own unless one is given, with
// the fields of each of its versions in turn.
async function sent(options: {
  readonly sentAt: number;
  readonly versions: readonly object[];
  readonly village?: string;
  readonly number?: string;
}): Promise<string> {
  n += 1;
  const id = `report-${n}`;
  const ticket = `LA-011226-${String(n).padStart(4, "0")}`;
  const draft = crypto.randomUUID();
  const at = new Date(options.sentAt);
  const village = options.village ?? "11.08.01.2001";
  const db = testDatabase();
  await run(
    db,
    sql`insert into report_draft (id, owner_slot, state, created_at, last_acted_at, ended_at)
      values (${draft}, 'session', 'sent', ${at}, ${at}, ${at})`,
  );
  await run(
    db,
    sql`insert into report (id, ticket_number, draft_id, number_key, owner_slot, number_unverified, hazard_type,
        village_code, district_code, regency_code, province_code, sent_at)
      values (${id}, ${ticket}, ${draft}, ${options.number ?? `k${n}`}, 'session', false, 'flood', ${village},
        ${village.slice(0, 8)}, ${village.slice(0, 5)}, ${village.slice(0, 2)}, ${at})`,
  );
  for (const [index, fields] of options.versions.entries())
    await run(
      db,
      sql`insert into report_version (report_id, version, fields, reporter_name, reporter_number, reporter_role,
          privacy_version, consent_agreed_at, complete_percent, created_at)
        values (${id}, ${index + 1}, ${fields}, 'Uji', '+6280000000000', 'citizen', 1, ${at}, 40, ${at})`,
    );
  await run(
    db,
    sql`insert into ticket (ticket_number, report_id, status, assigned_area, updated_at, level, level_reasons,
        level_order)
      values (${ticket}, ${id}, 'new', ${village.slice(0, 5)}, ${at}, 'belumTerkonfirmasi', '{}', 80)`,
  );
  return ticket;
}

const at = (lat: number, lon: number) => ({
  place: { state: "value", value: { villageCode: "x", precision: "gpsPoint", point: { lat, lon, accuracyM: 10 } } },
});
const byName = { place: { state: "value", value: { villageCode: "x", precision: "villageLevel" } } };
const happened = (localDate: string, localTime: string) => ({
  eventTime: { state: "value", value: { kind: "dateTime", localDate, localTime, zone: "WIB" } },
});

describe("the clusters of the last 30 days", () => {
  test("every report of them is grouped, not only the newest 3,000", async () => {
    // Two reports of one village 29 days ago, then 3,000 newer ones each alone in a village of its own.
    const old = [
      await sent({ sentAt: NOW - 29 * DAY_MS, versions: [byName], village: "11.08.01.2002" }),
      await sent({ sentAt: NOW - 29 * DAY_MS + HOUR_MS, versions: [byName], village: "11.08.01.2002" }),
    ];
    const db = testDatabase();
    await run(
      db,
      sql`with g as (select i, 'many-' || i as id, gen_random_uuid()::text as draft,
            ${new Date(NOW)}::timestamptz - i * interval '1 minute' as at from generate_series(1, 3000) i),
          d as (insert into report_draft (id, owner_slot, state, created_at, last_acted_at, ended_at)
            select draft, 'session', 'sent', at, at, at from g),
          r as (insert into report (id, ticket_number, draft_id, number_key, owner_slot, number_unverified, hazard_type,
              village_code, district_code, regency_code, province_code, sent_at)
            select id, 'LA-021226-' || lpad(i::text, 4, '0'), draft, 'many-' || i, 'session', false, 'flood',
              '11.08.01.' || (3000 + i), '11.08.01', '11.08', '11', at from g returning id),
          v as (insert into report_version (report_id, version, fields, reporter_name, reporter_number, reporter_role,
              privacy_version, consent_agreed_at, complete_percent, created_at)
            select g.id, 1, '{}', 'Uji', '+6280000000000', 'citizen', 1, g.at, 40, g.at from g join r using (id))
        insert into ticket (ticket_number, report_id, status, assigned_area, updated_at, level, level_reasons,
            level_order)
          select 'LA-021226-' || lpad(i::text, 4, '0'), g.id, 'new', '11.08', g.at, 'belumTerkonfirmasi', '{}', 80
          from g join r using (id)`,
    );
    expect((await clusterMap(bindings)).get(old[0] as string)?.tickets).toEqual(old);
  });

  test("a GPS point joins reports of two villages; a place picked by name has none", async () => {
    const sentAt = NOW - 10 * DAY_MS;
    const a = await sent({ sentAt, versions: [at(-6.2, 106.9)], village: "11.08.01.2003" });
    const b = await sent({ sentAt: sentAt + 60_000, versions: [at(-6.2, 106.91)], village: "11.08.01.2004" });
    const c = await sent({ sentAt, versions: [byName], village: "11.08.01.2005" });
    const clusters = await clusterMap(bindings);
    expect(clusters.get(a)?.tickets).toEqual([a, b]);
    expect(clusters.has(c)).toBe(false);
  });

  test("the event time is used when it is known, the send time when not", async () => {
    // Sent two days apart, about the same morning.
    const a = await sent({ sentAt: NOW - 20 * DAY_MS, versions: [{ ...byName, ...happened("2026-11-11", "07:00") }] });
    const b = await sent({
      sentAt: NOW - 18 * DAY_MS,
      versions: [{ ...byName, ...happened("2026-11-11", "08:00") }],
      village: "11.08.01.2001",
    });
    const c = await sent({
      sentAt: NOW - 18 * DAY_MS,
      versions: [{ ...byName, eventTime: { state: "notYetKnown" } }],
      village: "11.08.01.2001",
    });
    const clusters = await clusterMap(bindings);
    expect(clusters.get(a)?.tickets).toEqual([a, b]);
    expect(clusters.has(c)).toBe(false);
  });

  test("the newest version of a report is the one read", async () => {
    const sentAt = NOW - 5 * DAY_MS;
    const a = await sent({ sentAt, versions: [at(-7.2, 110.4)], village: "11.08.01.2006" });
    const moved = await sent({
      sentAt: sentAt + 60_000,
      versions: [at(-7.6, 110.9), at(-7.2, 110.41)],
      village: "11.08.01.2007",
    });
    const away = await sent({ sentAt, versions: [at(-7.2, 110.42), at(-7.6, 110.9)], village: "11.08.01.2008" });
    const clusters = await clusterMap(bindings);
    expect(clusters.get(a)?.tickets).toEqual([a, moved]);
    expect(clusters.has(away)).toBe(false);
  });
});

describe("the clusters kept in the process", () => {
  test("a region's are worked out once in ten seconds, each region's apart", async () => {
    const own = manualClock(NOW);
    const kept = testBindings({}, { clock: own, edge: edgeCache(own) }).bindings;
    const village = "11.08.01.2009";
    const sentAt = NOW - DAY_MS;
    const a = await sent({ sentAt, versions: [byName], village });
    const b = await sent({ sentAt: sentAt + 60_000, versions: [byName], village });
    const regency = { level: "regency", code: "11.08" } as const;
    expect((await clusterMap(kept)).get(a)?.tickets).toEqual([a, b]);
    const c = await sent({ sentAt: sentAt + 120_000, versions: [byName], village });
    own.advance(9999);
    expect((await clusterMap(kept)).get(a)?.tickets).toEqual([a, b]);
    expect((await clusterMap(kept, regency)).get(a)?.tickets).toEqual([a, b, c]);
    expect((await clusterMap(kept, { level: "regency", code: "11.01" })).has(a)).toBe(false);
    own.advance(1);
    expect((await clusterMap(kept, { level: "national" })).get(a)?.tickets).toEqual([a, b, c]);
    const d = await sent({ sentAt: sentAt + 180_000, versions: [byName], village });
    expect((await clusterMap(kept, regency)).get(a)?.tickets).toEqual([a, b, c]);
    expect((await clusterMap(kept, { level: "province", code: "11" })).get(a)?.tickets).toEqual([a, b, c, d]);
  });
});

describe("the public's events kept in the process", () => {
  const village = "11.08.01.2010";
  const minute = 60_000;

  test("one of this month is as it is now, whichever of its reports is put aside", async () => {
    const own = manualClock(NOW);
    const kept = testBindings({}, { clock: own, edge: edgeCache(own) }).bindings;
    const sentAt = NOW - DAY_MS;
    const a = await sent({ sentAt, versions: [byName], village });
    const b = await sent({ sentAt: sentAt + minute, versions: [byName], village });
    const c = await sent({ sentAt: sentAt + 2 * minute, versions: [byName], village });
    expect((await eventMap(kept)).get(b)?.tickets).toEqual([a, b, c]);
    await run(testDatabase(), sql`update ticket set doubted = true where ticket_number = ${a}`);
    const d = await sent({ sentAt: sentAt + 3 * minute, versions: [byName], village });
    own.advance(9999);
    expect((await eventMap(kept)).get(b)?.tickets).toEqual([a, b, c]);
    own.advance(1);
    const events = await eventMap(kept);
    expect([b, c, d].map((ticket) => events.get(ticket)?.tickets)).toEqual(Array(3).fill([b, c, d]));
    expect(events.has(a)).toBe(false);
  });

  test("one that lies across the 30 days is whole with what comes now, one before them stays an hour", async () => {
    const own = manualClock(NOW);
    const kept = testBindings({}, { clock: own, edge: edgeCache(own) }).bindings;
    const line = NOW - 30 * DAY_MS;
    const across = { versions: [byName], village: "11.08.01.2011" };
    const before = { versions: [byName], village: "11.08.01.2012" };
    const a = await sent({ sentAt: line - minute, ...across });
    const b = await sent({ sentAt: line, ...across });
    const old = [await sent({ sentAt: line - 45 * DAY_MS, ...before })];
    old.push(await sent({ sentAt: line - 45 * DAY_MS + minute, ...before }));
    const events = await eventMap(kept);
    expect(events.get(a)?.tickets).toEqual([a, b]);
    expect(events.get(old[0] as string)?.tickets).toEqual(old);
    const c = await sent({ sentAt: line + 5 * minute, ...across });
    const late = await sent({ sentAt: line - 45 * DAY_MS + 2 * minute, ...before });
    own.advance(10_000);
    const next = await eventMap(kept);
    expect(next.get(a)?.tickets).toEqual([a, b, c]);
    expect(next.has(late)).toBe(false);
    own.advance(HOUR_MS);
    expect((await eventMap(kept)).get(late)?.tickets).toEqual([...old, late]);
  });

  test("one before the 30 days stays whole when its only report since is put aside", async () => {
    const own = manualClock(NOW);
    const kept = testBindings({}, { clock: own, edge: edgeCache(own) }).bindings;
    const line = NOW - 30 * DAY_MS;
    const across = { versions: [byName], village: "11.08.01.2013" };
    const a = await sent({ sentAt: line - 2 * minute, ...across });
    const b = await sent({ sentAt: line - minute, ...across });
    const c = await sent({ sentAt: line + minute, ...across });
    expect((await eventMap(kept)).get(a)?.tickets).toEqual([a, b, c]);
    await run(testDatabase(), sql`update ticket set doubted = true where ticket_number = ${c}`);
    own.advance(10_000);
    const events = await eventMap(kept);
    expect([a, b].map((ticket) => events.get(ticket)?.tickets)).toEqual([
      [a, b],
      [a, b],
    ]);
    expect(events.has(c)).toBe(false);
  });
});
