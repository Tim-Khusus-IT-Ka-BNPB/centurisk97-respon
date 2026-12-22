import { beforeEach, describe, expect, test, vi } from "vitest";
import { deskEmergenciesSchema, deskMapSchema, deskQueueSchema, deskSummarySchema } from "../../contract/desk";
import type { Reading } from "../../domain/level";
import { DAY_MS } from "../../domain/time";
import type { Database } from "../../platform/database";
import { runBacking } from "../../services/backing";
import { losesOnce, overtaken, query, testBindings, testDatabase } from "../../testing/api";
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
  history,
  inFolder,
  JUNK,
  model,
  NOBODY,
  NOT_A_DISASTER,
  on,
  own,
  province,
  QUARTER_MS,
  read,
  regency,
  reportFrom,
  run,
  SINCE,
  said,
  startedAt,
  stored,
  summary,
  tick,
  tickets,
  VILLAGE,
  WORDS,
} from "../../testing/doubt";

vi.setConfig({ testTimeout: 120_000 });

beforeEach(emptyFolder);

const levelOf = async (ticket: string) =>
  (await query<{ level: string | null }>`select level from ticket where ticket_number = ${ticket}`)[0]?.level;

describe("a report whose words are no report", () => {
  test("is read again, and is in the folder at once, in no other list", async () => {
    const { ticket, phone } = await reportFrom();
    expect(await tickets(regency())).toContain(ticket);
    data.questions.length = 0;
    await run();
    expect(await doubt(ticket)).toMatchObject({ state: "in", kind: "misuse", hazard_group: "B" });
    // The second question is the same report, its written words apart, and tells the AI of nothing else.
    expect(data.read()).toHaveLength(1);
    expect(data.read()[0]?.words?.written).toEqual([WORDS]);
    expect(await stored(ticket)).toMatchObject({ status: "new", doubted: true });
    expect(await levelOf(ticket)).toBe("sampah");
    for (const account of [desk(), regency()]) {
      expect(await tickets(account)).not.toContain(ticket);
      expect(await tickets(account, "?has=doubted")).toContain(ticket);
      expect(await tickets(account, `?ticket=${ticket}`)).toEqual([ticket]);
      const map = deskMapSchema.parse((await account.call("GET", "/desk/map")).json);
      expect(map.points.map((one) => one.ticketNumber)).not.toContain(ticket);
    }
    expect(await tickets(province(), "?has=doubted")).not.toContain(ticket);
    // The menu's counts are those of the lists, in the folder too; the hazard counts are the folder's own.
    const inside = deskSummarySchema.parse((await desk().call("GET", "/desk/summary?has=doubted")).json);
    const outside = await summary(desk());
    expect(inside.byStatus).toEqual(outside.byStatus);
    expect(Object.values(inside.byHazard).reduce((sum: number, n) => sum + (n as number), 0)).toBe(
      inside.byHas.doubted,
    );
    const item = deskQueueSchema
      .parse((await regency().call("GET", "/desk/reports?has=doubted")).json)
      .items.find((one) => one.ticketNumber === ticket);
    expect(item).toMatchObject({ level: "sampah", doubt: { fresh: [] } });
    // In the folder the total is the folder's own.
    expect(inside.total).toBe(inside.byHas.doubted);
    expect((await history(ticket)).map((one) => one.event)).toEqual([null, "doubted"]);
    const report = await read(ticket);
    expect(report.doubtCase).toMatchObject({ state: "in", kind: "misuse", group: "B", concerns: [], decided: null });
    // Why it is there is told with its level, in its sender's own words.
    expect(report.evidence).toMatchObject({
      against: ["notAReport"],
      said: { junk: ["test"], quotes: [{ about: "junk", text: "tes aja" }] },
    });
    const told = await own(phone, ticket);
    expect(told.tracking.waiting).toBe(true);
    expect(told.news.items.map((one) => (one.kind === "doubt" ? one.step : one.kind))).toEqual(["waiting"]);
  });

  test("stays in the list when the second reading does not say so, and is not read a third time", async () => {
    data.says.readings = [JUNK, CLEAR];
    const { ticket, phone } = await reportFrom();
    await run();
    expect(await doubt(ticket)).toBeUndefined();
    clock.advance(QUARTER_MS);
    data.questions.length = 0;
    await run();
    expect(data.read()).toHaveLength(0);
    expect((await stored(ticket))?.doubted).toBe(false);
    expect((await own(phone, ticket)).tracking.waiting).toBe(false);
    expect((await read(ticket)).doubtCase).toBeNull();
  });

  test("stays in the list when the AI names a ground for doubt, for that is a mark and no setting aside", async () => {
    data.says.readings = [NOT_A_DISASTER];
    const { ticket } = await reportFrom();
    await run();
    expect(await doubt(ticket)).toBeUndefined();
    expect(await levelOf(ticket)).toBe("diragukan");
    expect(await tickets(regency())).toContain(ticket);
  });

  test("one that others keep writing to is read again at the next look, and holds up none of the rest", async () => {
    data.says.readings = [JUNK];
    const [first, second] = [(await reportFrom()).ticket, (await reportFrom()).ticket];
    const [{ id: crowded }] = (await query`select id from report where ticket_number = ${first}`) as [{ id: string }];
    const db = testDatabase();
    const busy: Database = {
      query: (text, values) => db.query(text, values),
      batch: async (queries) => {
        if (queries.some((one) => one.values.includes(crowded))) throw overtaken();
        return db.batch(queries);
      },
    };
    await run({ ...on, db: busy });
    expect(await doubt(first)).toBeUndefined();
    expect((await doubt(second))?.state).toBe("in");
    await run();
    expect((await doubt(first))?.state).toBe("in");
  });

  test("is read again a quarter of an hour on when the AI gave no reading", async () => {
    data.says.readings = [JUNK, null, JUNK];
    const { ticket } = await reportFrom();
    await run();
    expect(await doubt(ticket)).toBeUndefined();
    clock.advance(QUARTER_MS);
    await run();
    expect((await doubt(ticket))?.state).toBe("in");
  });

  test("goes in though an officer opened it or took a copy, and can be decided from there", async () => {
    const { ticket, phone } = await reportFrom();
    await regency().call("POST", `/desk/reports/${ticket}/view`);
    expect((await regency().file(`/desk/reports/${ticket}/documents`, { version: 1, format: "pdf" })).status).toBe(200);
    await run();
    expect((await doubt(ticket))?.state).toBe("in");
    expect(await stored(ticket)).toMatchObject({ status: "seen", doubted: true });
    expect((await own(phone, ticket)).tracking.waiting).toBe(true);
    const marked = await decide(desk(), ticket, {
      decision: "notTrue",
      reason: "bpbdCall",
      note: "Tidak ada banjir di sana",
    });
    expect(marked.status, JSON.stringify(marked.json)).toBe(200);
    expect(await stored(ticket)).toMatchObject({ status: "invalid", doubted: false });
    const [row] = await query<{ from_status: string }>`select from_status from ticket_history
      where ticket_number = ${ticket} and to_status = 'invalid'`;
    expect(row?.from_status).toBe("seen");
  });

  test("stays in the list once an officer worked on it", async () => {
    const { ticket } = await reportFrom();
    await regency().call("POST", `/desk/reports/${ticket}/view`);
    tick();
    const { revision } = await read(ticket);
    const moved = await regency().call("POST", `/desk/reports/${ticket}/status`, { to: "under_review", revision });
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    await run();
    expect(await doubt(ticket)).toBeUndefined();
    expect(await stored(ticket)).toMatchObject({ status: "under_review", doubted: false });
    // Its level says what it is all the same.
    expect(await levelOf(ticket)).toBe("sampah");
  });

  test("stays in the list when another phone tells of the same there, and one in the folder backs nobody", async () => {
    const { ticket } = await reportFrom();
    const other = await reportFrom();
    const district = districtOf(`pair ${ticket}`);
    await query`update report set district_code = ${district} where ticket_number in (${ticket}, ${other.ticket})`;
    await run();
    // Each stands for the other: neither is set aside, and both are marked.
    expect(await doubt(ticket)).toBeUndefined();
    expect(await doubt(other.ticket)).toBeUndefined();
    expect(await levelOf(ticket)).toBe("diragukan");
    await query`update ticket set doubted = true where ticket_number = ${other.ticket}`;
    clock.advance(QUARTER_MS);
    await run();
    expect((await doubt(ticket))?.state).toBe("in");
  });

  test("with anyone told hurt, or a danger the AI heard, is never set aside", async () => {
    const hurt = await reportFrom(VILLAGE, on, { ...NOBODY, "choice:victims": () => ({ optionIds: ["yes"] }) });
    const heard = await reportFrom();
    await query`update ticket set triage_reasons = triage_reasons || '["lifeHeard"]' where ticket_number = ${heard.ticket}`;
    await run();
    for (const { ticket } of [hurt, heard]) {
      expect(await doubt(ticket)).toBeUndefined();
      expect(await levelOf(ticket)).toBe("diragukan");
    }
  });

  test("a danger the AI heard in news sent meanwhile keeps it out, and is remembered once", async () => {
    data.says.away = true;
    const { ticket, phone } = await reportFrom();
    const heard = async (text: string) =>
      addNews(phone, ticket, async (draft) => {
        const told = await said(phone, text)(draft);
        await query`update report_draft set fields = fields || '{"lifeHeard": true}' where id = ${draft.draftId}`;
        return told;
      });
    await heard("ada 12 keluarga terdampak");
    await heard("ada 20 keluarga terdampak");
    expect((await stored(ticket))?.emergency).toBeNull();
    const [row] = await query<{ reasons: string[] }>`
      select triage_reasons as reasons from ticket where ticket_number = ${ticket}`;
    expect(row?.reasons.filter((one) => one === "lifeHeard")).toHaveLength(1);
    data.says.away = false;
    await run();
    clock.advance(QUARTER_MS);
    await run();
    expect(await doubt(ticket)).toBeUndefined();
    expect((await stored(ticket))?.doubted).toBe(false);
  });

  test("a danger the AI heard in news takes it out of the folder and rings", async () => {
    const { ticket, phone } = await inFolder();
    await addNews(phone, ticket, async (draft) => {
      const told = await said(phone, "ada 12 keluarga terdampak")(draft);
      await query`update report_draft set fields = fields || '{"lifeHeard": true}' where id = ${draft.draftId}`;
      return told;
    });
    expect(await stored(ticket)).toMatchObject({ doubted: false, triage_tier: "darurat" });
    expect((await doubt(ticket))?.state).toBe("left");
    const ringing = deskEmergenciesSchema.parse((await desk().call("GET", "/desk/emergencies")).json).emergencies;
    expect(ringing.find((one) => one.ticketNumber === ticket)?.alarm).toBe("news");
    expect((await read(ticket)).triage.reasons).toContain("lifeHeard");
    expect((await read(ticket)).triage.reasons).not.toContain("lifeAtRisk");
    // The job does not put it back.
    clock.advance(QUARTER_MS);
    await run();
    expect((await stored(ticket))?.doubted).toBe(false);
  });

  test("one the job comes back to a day late is left alone", async () => {
    const { ticket } = await reportFrom();
    clock.advance(DAY_MS);
    data.questions.length = 0;
    await run();
    expect(data.read()).toHaveLength(0);
    expect(await doubt(ticket)).toBeUndefined();
    expect((await stored(ticket))?.doubted).toBe(false);
  });

  test("is left in the list with the folder off, and with data-processor away", async () => {
    const { ticket } = await reportFrom();
    await run(startedAt("").bindings);
    expect(await doubt(ticket)).toBeUndefined();
    // Read twice as no report, so its level says so; only the folder does not take it.
    expect(await levelOf(ticket)).toBe("sampah");
    const other = await reportFrom();
    await run(testBindings({ DOUBT_SINCE: SINCE }, { clock, model }).bindings);
    expect(await doubt(other.ticket)).toBeUndefined();
    // Once the folder is on, the next look takes the first.
    clock.advance(QUARTER_MS);
    await run();
    expect((await doubt(ticket))?.state).toBe("in");
  });

  test("a change the reporter made meanwhile is read before it goes in", async () => {
    const { ticket } = await reportFrom();
    const racing = losesOnce("set doubted = true", async () => {
      await query`update ticket set revision = revision + 1 where ticket_number = ${ticket}`;
    });
    await runBacking({ ...on, db: racing });
    expect((await stored(ticket))?.doubted).toBe(false);
    clock.advance(QUARTER_MS);
    await run();
    expect((await stored(ticket))?.doubted).toBe(true);
  });

  test("once an officer made it a report again, the job never sets it aside a second time", async () => {
    const { ticket } = await inFolder();
    const back = await decide(desk(), ticket, { decision: "real", reason: "" });
    expect(back.status, JSON.stringify(back.json)).toBe(200);
    expect(await stored(ticket)).toMatchObject({ doubted: false });
    expect((await read(ticket)).doubtCase).toMatchObject({ state: "released", decided: { reason: null, note: null } });
    clock.advance(QUARTER_MS);
    await run();
    expect(await levelOf(ticket)).toBe("sampah");
    expect((await stored(ticket))?.doubted).toBe(false);
  });
});

describe("what stands for a report", () => {
  const centre = async () =>
    (
      await query<{ lat: number; lon: number }>`
        select s.centre_lat as lat, s.centre_lon as lon from place_village_shape s
        join place_snapshot p on p.id = s.snapshot_id and p.active where s.code = ${VILLAGE}`
    )[0] as { lat: number; lon: number };
  const photoAt = async (ticket: string, point: { lat: number; lon: number } | null) => {
    await query`insert into draft_photo (id, draft_id, store_key, bytes, lat, lon, badge, far, taken_at, time_source,
        received_at)
      select ${crypto.randomUUID()}, draft_id, ${`photos/${crypto.randomUUID()}.jpg`}, 10, ${point?.lat ?? null}::float8,
        ${point?.lon ?? null}::float8, ${point === null ? "none" : "photoData"}, false, sent_at, 'photoData', sent_at
      from report where ticket_number = ${ticket}`;
  };

  test("a photo taken at its place keeps it in the list; one far away or with no place does not", async () => {
    const here = await centre();
    const near = await reportFrom();
    await photoAt(near.ticket, here);
    const far = await reportFrom();
    await photoAt(far.ticket, { lat: here.lat + 2, lon: here.lon });
    const nowhere = await reportFrom();
    await photoAt(nowhere.ticket, null);
    await run();
    expect(await doubt(near.ticket)).toBeUndefined();
    expect(await levelOf(near.ticket)).toBe("diragukan");
    expect((await doubt(far.ticket))?.state).toBe("in");
    expect((await doubt(nowhere.ticket))?.state).toBe("in");
  });

  test("a phone's own reading of where it is stands for nothing: a joke is sent from somewhere too", async () => {
    const { ticket } = await reportFrom();
    await query`update ticket set triage_reasons = '["gps", "handledBefore"]' where ticket_number = ${ticket}`;
    await run();
    expect((await doubt(ticket))?.state).toBe("in");
  });

  test("the AI is asked again about twenty in one run, and about the rest in the next", async () => {
    const sent: string[] = [];
    for (let n = 0; n < 21; n += 1) sent.push((await reportFrom()).ticket);
    await run();
    const aside = async () => (await Promise.all(sent.map(doubt))).filter((one) => one !== undefined).length;
    expect(await aside()).toBe(20);
    expect(await doubt(sent[20] as string)).toBeUndefined();
    await run();
    expect(await aside()).toBe(21);
  });

  test("what the AI read is kept and told, each kind by its name", async () => {
    const JOKE: Reading = { ...JUNK, junk: "joke" };
    const ORDERS: Reading = { ...JUNK, junk: "ordersOnly" };
    data.says.readings = [JOKE, ORDERS];
    const { ticket } = await reportFrom();
    await run();
    expect((await read(ticket)).doubtCase).toMatchObject({ kind: "misuse", concerns: [] });
    expect((await read(ticket)).evidence.said).toMatchObject({ junk: ["joke", "ordersOnly"] });
    const row = await query<{ ai_model: string; first: Reading; second: Reading }>`
      select ai_model, first_ai as first, second_ai as second from report_doubt where ticket_number = ${ticket}`;
    expect(row).toEqual([{ ai_model: "recorded", first: JOKE, second: ORDERS }]);
    const UNRELATED: Reading = { ...JUNK, junk: "abuseOrUnrelated" };
    data.says.readings = [UNRELATED];
    const other = await reportFrom();
    await run();
    expect((await read(other.ticket)).evidence.said?.junk).toEqual(["abuseOrUnrelated"]);
  });

  test("a report the rule before levels doubted and left in its list shows nothing of the folder, and never goes in", async () => {
    const { ticket } = await reportFrom();
    await query`insert into report_doubt (ticket_number, state, kind, hazard_group, first_ai, second_ai, ai_model,
        checked_at)
      values (${ticket}, 'stayed', 'suspect', 'B', '{"plausible":"unlikely","concerns":[]}',
        '{"plausible":"unlikely","concerns":["notADisaster"]}', 'm', now())`;
    expect((await read(ticket)).doubtCase).toBeNull();
    // What was checked once stands, whatever the AI reads in its words now.
    await run();
    expect(await levelOf(ticket)).toBe("sampah");
    expect(await stored(ticket)).toMatchObject({ doubted: false });
    expect((await doubt(ticket))?.state).toBe("stayed");
    // One the rule before levels set aside, and an officer let out, still says what the AI named then.
    await query`update report_doubt set state = 'released', entered_at = now(), decided_at = now()
      where ticket_number = ${ticket}`;
    expect((await read(ticket)).doubtCase).toMatchObject({
      state: "released",
      kind: "suspect",
      concerns: ["unlikely", "notADisaster"],
    });
  });
});
