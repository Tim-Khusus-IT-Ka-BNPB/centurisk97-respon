import { beforeEach, describe, expect, test, vi } from "vitest";
import { deskEmergenciesSchema, deskMapSchema, deskQueueSchema, deskSummarySchema } from "../../contract/desk";
import { DAY_MS, HOUR_MS } from "../../domain/time";
import type { ModelJudgement } from "../../domain/triage";
import { runDoubt } from "../../services/doubt";
import { browser, freshNumber, losesOnce, query, testBindings } from "../../testing/api";
import {
  addNews,
  clock,
  data,
  decide,
  desk,
  districtOf,
  doubt,
  emptyFolder,
  fetchWith,
  history,
  inFolder,
  JOKE,
  LIKELY,
  model,
  NOBODY,
  on,
  own,
  province,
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
  UNLIKELY,
  VILLAGE,
} from "../../testing/doubt";
import { sendDraft, startDraft } from "../../testing/walk";

vi.setConfig({ testTimeout: 120_000 });

beforeEach(emptyFolder);

describe("a report the AI doubts", () => {
  test("is checked again, and is in the folder at once, in no other list", async () => {
    const { ticket, phone } = await reportFrom();
    expect(await tickets(regency())).toContain(ticket);
    data.questions.length = 0;
    await run();
    expect(await doubt(ticket)).toMatchObject({ state: "in", kind: "suspect", hazard_group: "B" });
    // The second question is the same report, and tells the AI of nothing else.
    expect(data.read()).toHaveLength(1);
    expect(data.read()[0]?.words?.words).not.toEqual([]);
    expect(await stored(ticket)).toMatchObject({ status: "new", doubted: true });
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
    expect(item?.doubt).toMatchObject({ late: false, fresh: [] });
    expect((await history(ticket)).map((one) => one.event)).toEqual([null, "doubted"]);
    expect((await read(ticket)).doubtCase).toMatchObject({
      state: "in",
      kind: "suspect",
      group: "B",
      concerns: ["unlikely"],
      late: false,
      decided: null,
    });
    const told = await own(phone, ticket);
    expect(told.tracking.waiting).toBe(true);
    expect(told.news.items.map((one) => (one.kind === "doubt" ? one.step : one.kind))).toEqual(["waiting"]);
  });

  test("stays in the list when the second answer does not doubt it, and is never checked again", async () => {
    data.says.judgements = [UNLIKELY, LIKELY];
    const { ticket, phone } = await reportFrom();
    await run();
    expect((await doubt(ticket))?.state).toBe("cleared");
    clock.advance(2 * HOUR_MS);
    data.questions.length = 0;
    await run();
    expect(data.read()).toHaveLength(0);
    expect((await stored(ticket))?.doubted).toBe(false);
    expect((await own(phone, ticket)).tracking.waiting).toBe(false);
    expect((await read(ticket)).doubtCase).toBeNull();
  });

  test("is checked again by the next run when the AI gave no answer", async () => {
    data.says.judgements = [UNLIKELY, null, UNLIKELY];
    const { ticket } = await reportFrom();
    await run();
    expect(await doubt(ticket)).toBeUndefined();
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

  test("stays in the list once an officer worked on it, before it was checked or while it waited", async () => {
    const work = async (ticket: string) => {
      await regency().call("POST", `/desk/reports/${ticket}/view`);
      tick();
      const { revision } = await read(ticket);
      const moved = await regency().call("POST", `/desk/reports/${ticket}/status`, { to: "under_review", revision });
      expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    };
    const before = await reportFrom();
    await work(before.ticket);
    await run();
    expect(await doubt(before.ticket)).toBeUndefined();
    const meanwhile = await reportFrom();
    data.says.state = "unchecked";
    await run();
    expect((await doubt(meanwhile.ticket))?.state).toBe("waiting");
    await work(meanwhile.ticket);
    data.says.state = "none";
    await run();
    expect((await doubt(meanwhile.ticket))?.state).toBe("stayed");
    expect(await stored(meanwhile.ticket)).toMatchObject({ status: "under_review", doubted: false });
  });

  test("stays in the list when another phone tells of the same there, and one in the folder backs nobody", async () => {
    const { ticket } = await reportFrom();
    const other = await reportFrom();
    const district = districtOf(`pair ${ticket}`);
    await query`update report set district_code = ${district} where ticket_number in (${ticket}, ${other.ticket})`;
    await run();
    // Each stands for the other: neither is checked.
    expect(await doubt(ticket)).toBeUndefined();
    await query`update ticket set doubted = true where ticket_number = ${other.ticket}`;
    data.says.state = "unchecked";
    await run();
    expect((await doubt(ticket))?.state).toBe("waiting");
    await query`update ticket set doubted = false where ticket_number = ${other.ticket}`;
    data.says.state = "none";
    await run();
    expect((await doubt(ticket))?.state).toBe("stayed");
  });

  test("with a life at risk, or anyone told hurt, is never checked", async () => {
    const phone = browser(fetchWith());
    const hurt = await sendDraft(phone, await startDraft(phone, freshNumber().typed), VILLAGE, {
      tick,
      overrides: { ...NOBODY, "choice:victims": () => ({ optionIds: ["yes"] }) },
    });
    await run();
    expect(await doubt(hurt)).toBeUndefined();
    const heard = await reportFrom();
    await query`update ticket set triage_reasons = triage_reasons || '["lifeHeard"]' where ticket_number = ${heard.ticket}`;
    await run();
    expect(await doubt(heard.ticket)).toBeUndefined();
  });

  test("a danger the AI heard in news sent meanwhile keeps it out, and is remembered once", async () => {
    const { ticket, phone } = await reportFrom();
    data.says.state = "unchecked";
    await run();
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
    data.says.state = "none";
    await run();
    expect((await doubt(ticket))?.state).toBe("stayed");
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
  });

  test("one the run comes back to a day late stays in the list", async () => {
    const { ticket } = await reportFrom();
    data.says.state = "unchecked";
    await run();
    data.says.state = "none";
    clock.advance(DAY_MS);
    await run();
    expect((await doubt(ticket))?.state).toBe("stayed");
    expect((await stored(ticket))?.doubted).toBe(false);
  });

  test("of a kind no data can see goes in only as a plain test, joke or abuse", async () => {
    const suspect = await reportFrom();
    const joke = await reportFrom();
    for (const { ticket } of [suspect, joke])
      await query`update report set hazard_type = 'buildingFire' where ticket_number = ${ticket}`;
    await query`update ticket set triage_reasons = '["searched", "modelUnlikely", "concern.joke"]'
      where ticket_number = ${joke.ticket}`;
    data.says.judgements = [JOKE];
    await run();
    expect(await doubt(suspect.ticket)).toBeUndefined();
    expect(await doubt(joke.ticket)).toMatchObject({ state: "in", kind: "misuse", hazard_group: "C" });
  });

  test("a plain joke does not wait for data that shows danger alone", async () => {
    data.says.state = "unchecked";
    const suspect = await reportFrom();
    const { ticket } = await reportFrom();
    await query`update ticket set triage_reasons = '["searched", "modelUnlikely", "concern.joke"]'
      where ticket_number = ${ticket}`;
    data.says.judgements = [JOKE];
    await run();
    expect(await doubt(ticket)).toMatchObject({ state: "in", kind: "misuse", hazard_group: "B" });
    expect((await doubt(suspect.ticket))?.state).toBe("waiting");
  });

  test("older than a day when the run comes is left alone, and so is every report with the rule or the AI off", async () => {
    const { ticket } = await reportFrom();
    for (const bindings of [startedAt("").bindings, testBindings({ DOUBT_SINCE: SINCE }, { clock, model }).bindings]) {
      await run(bindings);
      expect(await doubt(ticket)).toBeUndefined();
    }
    clock.advance(DAY_MS);
    await run();
    expect(await doubt(ticket)).toBeUndefined();
  });

  test("a change the reporter made meanwhile is read before it goes in", async () => {
    const { ticket } = await reportFrom();
    const racing = losesOnce("set doubted = true", async () => {
      await query`update ticket set revision = revision + 1 where ticket_number = ${ticket}`;
    });
    await runDoubt({ ...on, db: racing });
    expect((await stored(ticket))?.doubted).toBe(false);
    await run();
    expect((await stored(ticket))?.doubted).toBe(true);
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
  // A newer version of the report that says something else of a field.
  const tell = async (ticket: string, change: object) => {
    await query`insert into report_version (report_id, version, fields, reporter_name, reporter_number, reporter_role,
        officer_regency, officer_position, privacy_version, consent_agreed_at, complete_percent, created_at)
      select v.report_id, v.version + 1, v.fields || ${change}, v.reporter_name, v.reporter_number, v.reporter_role,
        v.officer_regency, v.officer_position, v.privacy_version, v.consent_agreed_at, v.complete_percent, v.created_at
      from report_version v join report r on r.id = v.report_id where r.ticket_number = ${ticket}`;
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
    expect((await doubt(far.ticket))?.state).toBe("in");
    expect((await doubt(nowhere.ticket))?.state).toBe("in");
  });

  test("a plain joke goes in from a phone whose own reading says where it is, for that is no event seen", async () => {
    data.says.judgements = [JOKE];
    const { ticket } = await reportFrom();
    await query`update report set hazard_type = 'buildingFire' where ticket_number = ${ticket}`;
    const [version] = await query<{ fields: { place: { value: object } } }>`
      select v.fields from report_version v join report r on r.id = v.report_id where r.ticket_number = ${ticket}`;
    const place = { ...version?.fields.place, value: { ...version?.fields.place.value, precision: "gpsPoint" } };
    await tell(ticket, { place });
    await run();
    expect(await doubt(ticket)).toMatchObject({ state: "in", kind: "misuse" });
  });

  test("a kind its reporter did not know is judged by its type alone", async () => {
    const { ticket } = await reportFrom();
    await tell(ticket, { hazardSubtype: { state: "confirmedUnknown", origin: "tappedOption" } });
    await run();
    // A flood of no known kind: no data was tested for it.
    expect(await doubt(ticket)).toBeUndefined();
  });

  test("the AI is asked about twenty in one run, and about the rest in the next", async () => {
    const sent: string[] = [];
    for (let n = 0; n < 21; n += 1) sent.push((await reportFrom()).ticket);
    await run();
    const asked = async () => (await Promise.all(sent.map(doubt))).filter((one) => one !== undefined).length;
    expect(await asked()).toBe(20);
    expect(await doubt(sent[20] as string)).toBeUndefined();
    await run();
    expect(await asked()).toBe(21);
  });

  test("what the AI named is told, and unlikely only when it said so", async () => {
    const TEST: ModelJudgement = { plausible: "unsure", concerns: ["test"] };
    data.says.judgements = [TEST];
    const { ticket } = await reportFrom();
    await run();
    clock.advance(HOUR_MS);
    await run();
    expect((await read(ticket)).doubtCase).toMatchObject({ kind: "misuse", concerns: ["test"] });
    const row = await query<{ ai_model: string }>`select ai_model from report_doubt where ticket_number = ${ticket}`;
    expect(row).toEqual([{ ai_model: "recorded" }]);
  });
});
