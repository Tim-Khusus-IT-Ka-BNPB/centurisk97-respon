import { beforeEach, describe, expect, test, vi } from "vitest";
import { deskQueueSchema } from "../../contract/desk";
import { trackedSchema } from "../../contract/tracking";
import { DAY_MS, MINUTE_MS } from "../../domain/time";
import { runSweep } from "../../services/sweep";
import { browser, query, testBucket, testDatabase } from "../../testing/api";
import {
  addNews,
  CLEAR,
  clock,
  data,
  decide,
  desk,
  districtOf,
  doubt,
  emptyFolder,
  fetchWith,
  inFolder,
  JUNK,
  lines,
  on,
  own,
  province,
  read,
  regency,
  reportFrom,
  run,
  said,
  startedAt,
  stored,
  summary,
  VILLAGE,
} from "../../testing/doubt";

vi.setConfig({ testTimeout: 120_000 });

beforeEach(emptyFolder);

describe("what the folder counts in no list", () => {
  test("other reporters, the same event, the clusters, the weekly counts and the response figures leave it out", async () => {
    const { ticket } = await inFolder();
    const report = await read(ticket);
    const { otherReporters } = await import("../../adapters/postgres/triage");
    const { districtReports } = await import("../../adapters/postgres/sameEvent");
    const { recentReports } = await import("../../adapters/postgres/publicFeed");
    const { aggregateReports } = await import("../../adapters/postgres/aggregates");
    const db = testDatabase();
    const since = new Date(clock.now() - 2 * DAY_MS);
    const district = districtOf(ticket);
    const sender = { subject: "device", key: "someone-else" } as const;
    const asked = {
      hazardType: report.hazardType,
      districtCode: district,
      sender,
      numberKey: "another-number",
      network: "another-network",
      since,
      until: new Date(clock.now()),
    };
    expect(await otherReporters(db, asked)).toBe(0);
    expect(await districtReports(db, district, since)).toEqual([]);
    expect((await recentReports(db, since)).map((one) => one.ticket_number)).not.toContain(ticket);
    const counted = (await aggregateReports(db)).length;
    await query`update ticket set doubted = false where ticket_number = ${ticket}`;
    expect(await otherReporters(db, asked)).toBe(1);
    expect(await districtReports(db, district, since)).toHaveLength(1);
    expect((await aggregateReports(db)).length).toBe(counted + 1);
  });

  test("an event shows it only on its own page", async () => {
    const { ticket } = await inFolder();
    const { ticket: mate } = await reportFrom();
    const { eventOf } = await import("../../adapters/postgres/events");
    for (const one of [ticket, mate])
      await query`insert into report_event (ticket_number, code, at) values (${one}, 'KJ-010172-01', now())`;
    expect((await eventOf(testDatabase(), mate))?.tickets).toEqual([mate]);
    expect((await eventOf(testDatabase(), ticket))?.tickets).toHaveLength(2);
  });
});

describe("the folder's figures", () => {
  test("count what sits in it for its own region, however long: nothing there waits for an officer", async () => {
    const { ticket } = await inFolder();
    expect((await summary(regency())).folder).toMatchObject({ waiting: 1, fresh: 0 });
    expect((await summary(province())).folder).toMatchObject({ waiting: 0 });
    clock.advance(30 * DAY_MS);
    expect((await summary(desk())).folder).toMatchObject({ waiting: 1, fresh: 0 });
    const [item] = deskQueueSchema.parse((await desk().call("GET", "/desk/reports?has=doubted")).json).items;
    expect(item).toMatchObject({ ticketNumber: ticket, level: "sampah", doubt: { fresh: [] } });
    expect(Object.keys((await read(ticket)).doubtCase ?? {}).sort()).toEqual([
      "concerns",
      "decided",
      "enteredAt",
      "fresh",
      "group",
      "kind",
      "state",
    ]);
  });

  test("the week tells Pusdalops what went in and what of it was real", async () => {
    const before = (await summary(desk())).folder?.week as { entered: number; real: number };
    const first = await inFolder();
    const second = await inFolder();
    await decide(desk(), first.ticket, { decision: "real", reason: "news" });
    clock.advance(DAY_MS + MINUTE_MS);
    await decide(desk(), second.ticket, { decision: "notTrue", reason: "news", note: "Tidak ada kejadian" });
    expect((await summary(desk())).folder?.week).toEqual({ entered: before.entered + 2, real: before.real + 1 });
    expect((await summary(regency())).folder?.week).toBeNull();
  });
});

describe("the rule's own stop", () => {
  test("takes no more once over one in twenty real reports passed through, and says so until it is started again", async () => {
    const since = new Date(clock.now()).toISOString();
    const { bindings, lines: told } = startedAt(since);
    const phone = desk(bindings);
    data.says.readings = [CLEAR];
    const worked = [];
    for (let n = 0; n < 20; n += 1) worked.push((await reportFrom(VILLAGE, bindings)).ticket);
    for (const ticket of worked) await query`update ticket set status = 'in_handling' where ticket_number = ${ticket}`;
    await run(bindings);
    expect((await summary(phone)).folder?.stopped).toBeNull();
    // One passed through of 21 is under one in twenty; two of 22 is over.
    for (const ticket of worked.slice(0, 2))
      await query`insert into report_doubt (ticket_number, state, kind, hazard_group, first_ai, second_ai, ai_model,
        checked_at, entered_at, decided_at) values (${ticket}, 'released', 'misuse', 'B', ${JUNK}, ${JUNK}, 'm', ${since}, ${since}, ${since})`;
    data.says.readings = [JUNK];
    const { ticket } = await reportFrom(VILLAGE, bindings);
    await run(bindings);
    expect(told.some((line) => line.event === "doubt.stopped")).toBe(true);
    // What it would have taken stays in its list, with the level that says what it is.
    expect(await doubt(ticket)).toBeUndefined();
    expect(await stored(ticket)).toMatchObject({ doubted: false, status: "new" });
    expect(await query`select level from ticket where ticket_number = ${ticket}`).toEqual([{ level: "sampah" }]);
    expect((await summary(phone)).folder?.stopped).toMatchObject({ released: 2, real: 20 });
    expect((await summary(regency(bindings))).folder?.stopped).toBeNull();
    // Stopped, it takes none of the next ones either, and says so once.
    const next = await reportFrom(VILLAGE, bindings);
    await run(bindings);
    expect(await doubt(next.ticket)).toBeUndefined();
    expect((await stored(next.ticket))?.doubted).toBe(false);
    expect(told.filter((line) => line.event === "doubt.stopped")).toHaveLength(1);
    const rows = await query`select 1 from doubt_stop`;
    expect(rows).toHaveLength(1);
    // Started again later, the old stop no longer holds.
    const later = startedAt(new Date(clock.now() + 1).toISOString()).bindings;
    expect((await summary(desk(later))).folder?.stopped).toBeNull();
  });
});

describe("a report nobody decided for ninety days", () => {
  test("loses its reporter's name, number, words and photos; the report stays", async () => {
    const { ticket, phone } = await inFolder();
    await addNews(phone, ticket, said(phone, "ada 12 keluarga terdampak"));
    const [{ draft_id: draftId, id: reportId }] = (await query<{ draft_id: string; id: string }>`
      select draft_id, id from report where ticket_number = ${ticket}`) as [{ draft_id: string; id: string }];
    await query`insert into draft_photo (id, draft_id, store_key, bytes, badge, far, taken_at, time_source, received_at)
      values (${crypto.randomUUID()}, ${draftId}, ${`photos/${ticket}.jpg`}, 10, 'none', false, now(), 'upload', now())`;
    // What the AI quoted of its words goes with them.
    await query`insert into report_reading (report_id, asked_at, model, reading)
      values (${reportId}, now(), 'recorded', ${{ quotes: [{ about: "junk", text: "tes aja" }] }})`;
    // And the SI's sentence about it, which may speak of them.
    await query`insert into report_estimate (report_id, asked_at, percent, reason, shown, basis)
      values (${reportId}, now(), 3, 'Tulisannya hanya uji coba.', '{}', '{}')`;
    const sweep = () => runSweep(testDatabase(), testBucket(), clock, on.log);
    clock.advance(89 * DAY_MS);
    expect((await sweep()).doubtedErased).toBe(0);
    clock.advance(2 * DAY_MS);
    expect((await sweep()).doubtedErased).toBeGreaterThan(0);
    const versions = await query<{ reporter_name: string; reporter_number: string; fields: unknown }>`
      select reporter_name, reporter_number, fields from report_version where report_id = ${reportId}`;
    expect(versions).toHaveLength(2);
    for (const one of versions) {
      expect([one.reporter_name, one.reporter_number]).toEqual(["Dihapus", "Dihapus"]);
      expect(JSON.stringify(one.fields)).not.toContain("keluarga terdampak");
      expect(JSON.stringify(one.fields)).not.toContain('"quote"');
    }
    const left = await query<{ words: number; readings: number; estimates: number; photos: number; tied: number }>`
      select (select count(*)::int from draft_message m join report_draft d on d.id = m.draft_id
          where d.id = ${draftId} or d.follow_up_of = ${reportId}) as words,
        (select count(*)::int from report_reading where report_id = ${reportId}) as readings,
        (select count(*)::int from report_estimate where report_id = ${reportId}) as estimates,
        (select count(*)::int from draft_photo where draft_id = ${draftId}) as photos,
        (select count(*)::int from report_draft where (id = ${draftId} or follow_up_of = ${reportId})
          and reporter_id is not null) as tied`;
    expect(left).toEqual([{ words: 0, readings: 0, estimates: 0, photos: 0, tied: 0 }]);
    const [row] = await query<{ reporter_id: string | null; number_key: string; owner_slot: string }>`
      select reporter_id, number_key, owner_slot from report where id = ${reportId}`;
    expect(row).toEqual({ reporter_id: null, number_key: "Dihapus", owner_slot: "Dihapus" });
    // The desk still reads the report, in the folder, and may still decide it.
    const report = await read(ticket);
    expect(report.reporter.identity?.name).toBe("Dihapus");
    expect(report.reporterWords).toEqual([]);
    expect(report.doubtCase?.state).toBe("in");
    expect((await sweep()).doubtedErased).toBe(0);
    expect((await phone.call("GET", `/reports/${ticket}`)).status).toBe(404);
  });

  test("one whose handling ended two years ago loses the same; one opened again, or with news since, does not", async () => {
    data.says.readings = [CLEAR];
    const [closed, invalid, opened, told] = [
      await reportFrom(),
      await reportFrom(),
      await reportFrom(),
      await reportFrom(),
    ];
    const at = (days: number) => new Date(clock.now() + days * DAY_MS);
    for (const [{ ticket }, status, days] of [
      [closed, "closed", 0],
      [invalid, "invalid", 0],
      [opened, "under_review", 0],
      [told, "closed", 3],
    ] as const)
      await query`update ticket set status = ${status}, updated_at = ${at(days)} where ticket_number = ${ticket}`;
    const mine = [closed, invalid, opened, told].map((one) => one.ticket);
    const names = async () =>
      (
        await query<{ ticket_number: string }>`select r.ticket_number from report r
          join report_version v on v.report_id = r.id where v.reporter_name = 'Dihapus'`
      )
        .map((one) => one.ticket_number)
        .filter((ticket) => mine.includes(ticket))
        .sort();
    const sweep = () => runSweep(testDatabase(), testBucket(), clock, on.log);
    clock.advance(729 * DAY_MS);
    await sweep();
    expect(await names()).toEqual([]);
    clock.advance(2 * DAY_MS);
    expect((await sweep()).closedErased).toBeGreaterThanOrEqual(2);
    expect(await names()).toEqual([closed.ticket, invalid.ticket].sort());
    expect((await sweep()).closedErased).toBe(0);
  });

  test("a report's versions take no other change", async () => {
    const { ticket } = await inFolder();
    const [{ id }] = (await query<{ id: string }>`select id from report where ticket_number = ${ticket}`) as [
      { id: string },
    ];
    await expect(query`update report_version set reporter_name = 'x' where report_id = ${id}`).rejects.toThrow(
      "append-only",
    );
    await expect(query`delete from report_version where report_id = ${id}`).rejects.toThrow("append-only");
  });
});

test("the tracking link says a report waits for an officer, and no more", async () => {
  const { ticket, phone } = await inFolder();
  const token = (await own(phone, ticket)).trackingToken;
  const tracked = trackedSchema.parse((await browser(fetchWith()).call("POST", "/tracking", { token })).json);
  expect(tracked.waiting).toBe(true);
  expect(JSON.stringify(tracked)).not.toContain("unlikely");
  const me = (await phone.call("GET", "/me")).json as { reports: { ticketNumber: string; waiting: boolean }[] };
  expect(me.reports.find((one) => one.ticketNumber === ticket)?.waiting).toBe(true);
  expect(lines.some((line) => line.event === "doubt.stopped")).toBe(false);
});
