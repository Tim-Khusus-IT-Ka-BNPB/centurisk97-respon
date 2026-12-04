import { beforeEach, describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import {
  type DeskReport,
  deskEmergenciesSchema,
  deskGallerySchema,
  deskMapSchema,
  deskQueueSchema,
  deskReportSchema,
  deskSummarySchema,
} from "../../contract/desk";
import type { DraftBody } from "../../contract/draft";
import { ownReportDetailSchema } from "../../contract/ownReport";
import { trackedSchema } from "../../contract/tracking";
import { copy } from "../../copy";
import { PRIVACY } from "../../domain/privacy";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../../domain/time";
import type { ModelJudgement } from "../../domain/triage";
import type { Database } from "../../platform/database";
import type { ModelPort } from "../../ports/model";
import { runBacking } from "../../services/backing";
import { runDoubt } from "../../services/doubt";
import { runSweep } from "../../services/sweep";
import {
  browser,
  freshNumber,
  losesOnce,
  manualClock,
  query,
  testBindings,
  testBucket,
  testDatabase,
} from "../../testing/api";
import { fakeDataProcessor } from "../../testing/dataProcessor";
import { exifDateTime } from "../../testing/jpegs";
import { cameraJpeg } from "../../testing/photoBase";
import { sendDraft, startDraft, turn, walkTo } from "../../testing/walk";
import { api } from "../app";
import type { ApiBindings } from "../context";

vi.setConfig({ testTimeout: 120_000 });

const clock = manualClock(Date.UTC(2072, 0, 1) + Math.floor(Math.random() * 1e10));
const tick = () => clock.advance(4000);

const UNLIKELY: ModelJudgement = { plausible: "unlikely", concerns: [] };
const LIKELY: ModelJudgement = { plausible: "likely", concerns: [] };
const JOKE: ModelJudgement = { plausible: "unlikely", concerns: ["joke"] };

// What data-processor says of each report, its AI's answers in turn.
const data = fakeDataProcessor();
// What the AI answers in the chat; null leaves the message to the template reading.
let chat: unknown = null;
const model: ModelPort = { extract: async () => chat };

const MODEL = { MODEL_MODE: "recorded", MODEL_BASE_URL: "http://localhost:8790", MODEL_NAME: "recorded" };
const DATA = { DATA_URL: "http://data-processor:3000", DATA_SECRET: "x".repeat(32) };
const SINCE = new Date(clock.now() - HOUR_MS).toISOString();
const startedAt = (since: string) =>
  testBindings({ ...MODEL, ...DATA, DOUBT_SINCE: since }, { clock, model, signals: data.port });
const { bindings: on, lines } = startedAt(SINCE);

const fetchWith =
  (bindings: ApiBindings = on, db: Database = testDatabase()) =>
  (request: Request) =>
    api.app.fetch(request, { ...bindings, db } satisfies ApiBindings);

type Phone = ReturnType<typeof browser>;
const signedIn = (index: number, bindings: ApiBindings = on, db?: Database): Phone => {
  const phone = browser(fetchWith(bindings, db));
  phone.cookies.set("seeded_session", (SEEDED_SESSIONS[index] as { token: string }).token);
  return phone;
};
// Pusdalops, the BPBD of regency 11.08, and the BPBD of province 12.
const desk = (bindings?: ApiBindings) => signedIn(2, bindings);
const regency = (bindings?: ApiBindings) => signedIn(3, bindings);
const province = () => signedIn(4);

// Desa Cot Seumiyong, Aceh Utara. Each test's reports are of another kind or place than the last one's.
const VILLAGE = "11.08.03.2031";
// A district no place has, in the form a real one has, and another for each key. One test's reports stay
// apart from the next one's, and data-processor would still take the question.
const made = new Map<string, string>();
function districtOf(key: string): string {
  const pair = (n: number) => String(n).padStart(2, "0");
  if (!made.has(key)) made.set(key, `00.${pair(Math.floor(made.size / 100))}.${pair(made.size % 100)}`);
  return made.get(key) as string;
}

const NOBODY = {
  "choice:trapped": () => ({ optionIds: ["noneKnown"] }),
  "choice:medicalHelp": () => ({ optionIds: ["handled"] }),
  "choice:victims": () => ({ optionIds: ["noVictims"] }),
};

async function reportFrom(village = VILLAGE, bindings: ApiBindings = on) {
  const phone = browser(fetchWith(bindings));
  const ticket = await sendDraft(phone, await startDraft(phone, freshNumber().typed), village, {
    tick,
    overrides: NOBODY,
  });
  await query`update report set district_code = ${districtOf(ticket)} where ticket_number = ${ticket}`;
  return { phone, ticket };
}

const run = (bindings: ApiBindings = on) => runDoubt(bindings);

// Sent, doubted twice, and in the folder.
async function inFolder() {
  data.says.judgements = [UNLIKELY];
  const sent = await reportFrom();
  await run();
  expect((await stored(sent.ticket))?.doubted).toBe(true);
  return sent;
}

type Row = { state: string; kind: string; hazard_group: string; fresh_kinds: string[] };
const doubt = async (ticket: string) =>
  (
    await query<Row>`select state, kind, hazard_group, fresh_kinds from report_doubt where ticket_number = ${ticket}`
  )[0];
const stored = async (ticket: string) =>
  (
    await query<{
      status: string;
      doubted: boolean;
      triage_tier: string;
      emergency: string | null;
      victims: string | null;
    }>`
      select t.status, t.doubted, t.triage_tier, r.emergency, r.emergency_victims as victims from ticket t
      join report r on r.id = t.report_id where t.ticket_number = ${ticket}`
  )[0];
const read = async (ticket: string, phone = desk()): Promise<DeskReport> =>
  deskReportSchema.parse((await phone.call("GET", `/desk/reports/${ticket}`)).json);
const tickets = async (phone: Phone, search = "") =>
  deskQueueSchema.parse((await phone.call("GET", `/desk/reports${search}`)).json).items.map((one) => one.ticketNumber);
const summary = async (phone: Phone) => deskSummarySchema.parse((await phone.call("GET", "/desk/summary")).json);
const decide = async (phone: Phone, ticket: string, body: Record<string, unknown>) => {
  tick();
  const { revision } = await read(ticket);
  return phone.call("POST", `/desk/reports/${ticket}/doubt`, { note: "", revision, ...body });
};
const own = async (phone: Phone, ticket: string) =>
  ownReportDetailSchema.parse((await phone.call("GET", `/reports/${ticket}`)).json);
const history = async (ticket: string) => (await read(ticket)).history;

// News the reporter adds: the follow-up's draft, told in words, then sent.
async function addNews(phone: Phone, ticket: string, act: (draft: DraftBody) => Promise<DraftBody>) {
  tick();
  const started = await phone.call("POST", `/reports/${ticket}/follow-ups`);
  expect(started.status, JSON.stringify(started.json)).toBe(201);
  const draft = (await phone.call("GET", `/drafts/${(started.json as { draftId: string }).draftId}`)).draft;
  const told = await act(draft);
  tick();
  const sent = await phone.call("POST", `/drafts/${told.draftId}/send`, {
    revision: told.revision,
    turnKey: crypto.randomUUID(),
  });
  expect(sent.status, JSON.stringify(sent.json)).toBe(201);
}
const said = (phone: Phone, text: string) => async (draft: DraftBody) => {
  tick();
  const told = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, { kind: "freeText", text }));
  expect(told.status, JSON.stringify(told.json)).toBe(200);
  return (await walkTo(phone, told.draft, VILLAGE, { tick, overrides: NOBODY })).draft;
};

// Each test starts with an empty folder: what the one before left there is decided, long ago.
beforeEach(async () => {
  data.says.judgements = [UNLIKELY];
  clock.advance(DAY_MS);
  await query`update ticket set doubted = false where doubted`;
  await query`update report_doubt set state = 'invalid' where state = 'in'`;
  await query`update report_doubt set state = 'stayed' where state = 'waiting'`;
  await query`update report_doubt set entered_at = entered_at - interval '400 days' where entered_at is not null`;
  await query`delete from doubt_stop`;
  data.says.state = "none";
  data.says.away = false;
});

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

describe("opening and working a report in the folder", () => {
  test("opening it is logged and changes nothing", async () => {
    const { ticket } = await inFolder();
    const bpbd = regency();
    tick();
    expect((await bpbd.call("POST", `/desk/reports/${ticket}/view`)).status).toBe(200);
    expect(await stored(ticket)).toMatchObject({ status: "new", doubted: true });
    const logged = await query<{ action: string }>`select action from staff_action where ticket_number = ${ticket}`;
    expect(logged).toEqual([{ action: "view" }]);
    clock.advance(HOUR_MS);
    await run();
    expect((await stored(ticket))?.doubted).toBe(true);
  });

  test("nothing but a decision is taken on it", async () => {
    const { ticket } = await inFolder();
    const revision = (await read(ticket)).revision;
    expect(await read(ticket, regency())).toMatchObject({ mayTake: false, nextStatuses: [] });
    for (const [account, path, body] of [
      [regency(), "replies", { text: "Kami segera ke lokasi" }],
      [regency(), "take", undefined],
      [regency(), "status", { to: "seen", note: "", revision }],
      [desk(), "assignment", { area: "12", revision }],
      [regency(), "checks", { result: "valid", note: "Sudah dicek di lokasi", boxes: {}, revision }],
      [regency(), "actions", { actions: [], otherAction: "Evakuasi" }],
    ] as const) {
      const refused = await account.call("POST", `/desk/reports/${ticket}/${path}`, body);
      expect([path, refused.status]).toEqual([path, 409]);
      expect(refused.error.error.code).toBe("ticket.doubted");
      expect(copy.has(refused.error.error.copyKey)).toBe(true);
    }
    expect((await read(ticket)).revision).toBe(revision);
  });

  test("its BPBD opens no follow-up file of it until it is a real report", async () => {
    const { ticket } = await inFolder();
    expect((await read(ticket, regency())).caseFile).toBeNull();
    expect((await regency().call("POST", `/desk/reports/${ticket}/case`)).status).toBe(404);
    expect(await query`select 1 from case_file where ticket_number = ${ticket}`).toEqual([]);
    expect((await decide(desk(), ticket, { decision: "real", reason: "news" })).status).toBe(200);
    expect((await read(ticket, regency())).caseFile).toEqual({ file: null, mayOpen: true });
    expect((await regency().call("POST", `/desk/reports/${ticket}/case`)).status).toBe(200);
  });

  test("another BPBD neither sees nor decides it", async () => {
    const { ticket } = await inFolder();
    expect((await province().call("GET", `/desk/reports/${ticket}`)).status).toBe(404);
    const { revision } = await read(ticket);
    const refused = await province().call("POST", `/desk/reports/${ticket}/doubt`, {
      decision: "real",
      reason: "news",
      revision,
    });
    expect(refused.status).toBe(404);
  });
});

describe("an officer's decision", () => {
  test("made a real report it is new from now, at the top, and says who knew and how", async () => {
    const { ticket, phone } = await inFolder();
    clock.advance(2 * DAY_MS);
    const newer = await reportFrom();
    const made = await decide(regency(), ticket, { decision: "real", reason: "reporterCall", note: "Sudah ditelepon" });
    expect(made.status, JSON.stringify(made.json)).toBe(200);
    expect(await stored(ticket)).toMatchObject({ status: "new", doubted: false });
    const list = await tickets(regency());
    expect(list.indexOf(ticket)).toBeLessThan(list.indexOf(newer.ticket));
    expect(list).toContain(ticket);
    // Among the new ones too, though the machine was least sure of it.
    const fresh = await tickets(regency(), "?status=new");
    expect(fresh.indexOf(ticket)).toBeLessThan(fresh.indexOf(newer.ticket));
    expect(await tickets(regency(), "?has=doubted")).not.toContain(ticket);
    // Under "Hari ini" too, though it was sent two days ago.
    expect(await tickets(regency(), "?period=today")).toContain(ticket);
    const report = await read(ticket);
    expect(report.doubt).toBeNull();
    expect(report.confirmed).toBe(true);
    expect((await read(newer.ticket)).confirmed).toBe(false);
    expect(report.doubtCase).toMatchObject({
      state: "released",
      decided: { by: expect.any(String), reason: "reporterCall", note: "Sudah ditelepon" },
    });
    expect(report.history.at(-1)).toMatchObject({
      event: "undoubted",
      status: "new",
      note: "Sudah ditelepon",
      detail: { reason: "reporterCall" },
    });
    // Its week in one status starts with the release.
    expect(report.overdue).toBe(false);
    expect(report.nextStatuses).toEqual([]);
    const told = await own(phone, ticket);
    expect(told.tracking.waiting).toBe(false);
    expect(told.news.items[0]).toMatchObject({ kind: "doubt", step: "accepted" });
    expect((await regency().call("POST", `/desk/reports/${ticket}/view`)).status).toBe(200);
    expect((await stored(ticket))?.status).toBe("seen");
    const logged = await query<{
      action: string;
    }>`select action from staff_action where ticket_number = ${ticket} order by id`;
    expect(logged.map((one) => one.action)).toEqual(["doubt", "view"]);
  });

  test("marked not true it says why to its reporter, and it can be opened again", async () => {
    const { ticket, phone } = await inFolder();
    const marked = await decide(desk(), ticket, {
      decision: "notTrue",
      reason: "bpbdCall",
      note: "BPBD sudah ke lokasi, tidak ada banjir",
    });
    expect(marked.status, JSON.stringify(marked.json)).toBe(200);
    expect(await stored(ticket)).toMatchObject({ status: "invalid", doubted: false });
    expect((await doubt(ticket))?.state).toBe("invalid");
    expect((await own(phone, ticket)).tracking.rejected?.reason).toBe("BPBD sudah ke lokasi, tidak ada banjir");
    expect(await tickets(desk(), "?status=invalid")).toContain(ticket);
    tick();
    const reopened = await desk().call("POST", `/desk/reports/${ticket}/status`, {
      to: "under_review",
      note: "Ada berita baru",
      revision: (await read(ticket)).revision,
    });
    expect(reopened.status).toBe(200);
  });

  test("names a reason, and a word where one is asked; the reporter's reason is never short", async () => {
    const { ticket } = await inFolder();
    for (const [body, field] of [
      [{ decision: "real", reason: "" }, "reason"],
      [{ decision: "real", reason: "other" }, "note"],
      [{ decision: "notTrue", reason: "news", note: "x" }, "note"],
    ] as const) {
      const refused = await decide(desk(), ticket, body);
      expect(refused.status).toBe(422);
      expect(refused.error.fields.map((one) => one.fieldId)).toEqual([field]);
    }
    expect((await stored(ticket))?.doubted).toBe(true);
  });

  test("is taken once: an old reading, a report out of the folder and a lost race are refused", async () => {
    const { ticket } = await inFolder();
    const old = await desk().call("POST", `/desk/reports/${ticket}/doubt`, {
      decision: "real",
      reason: "news",
      revision: (await read(ticket)).revision - 1,
    });
    expect([old.status, old.error.error.code]).toEqual([409, "ticket.changed"]);
    for (const decision of ["real", "notTrue"]) {
      const { revision } = await read(ticket);
      const db = losesOnce("set doubted = false", async () => {});
      const lost = await signedIn(2, on, db).call("POST", `/desk/reports/${ticket}/doubt`, {
        decision,
        reason: "news",
        note: "Tidak ada banjir di sana",
        revision,
      });
      expect([lost.status, lost.error.error.code]).toEqual([409, "ticket.changed"]);
      expect((await stored(ticket))?.doubted).toBe(true);
    }
    expect((await decide(desk(), ticket, { decision: "real", reason: "news" })).status).toBe(200);
    const again = await decide(desk(), ticket, { decision: "notTrue", reason: "news", note: "Tidak ada banjir" });
    expect([again.status, again.error.error.code]).toEqual([409, "ticket.transitionRefused"]);
  });

  test("starts the BPBD's time to answer when it is made a real report", async () => {
    const { ticket } = await inFolder();
    const month = new Date(clock.now()).toISOString().slice(0, 7);
    const figures = async () => {
      const { responseRows } = await import("../../adapters/postgres/taker");
      const from = new Date(`${month}-01T00:00:00Z`);
      return responseRows(testDatabase(), new Date(from.getTime() - DAY_MS), new Date(from.getTime() + 32 * DAY_MS));
    };
    const before = (await figures()).length;
    clock.advance(DAY_MS);
    await decide(desk(), ticket, { decision: "real", reason: "news" });
    const rows = await figures();
    expect(rows).toHaveLength(before + 1);
    expect(rows.some((one) => Math.abs(one.sentMs - clock.now()) < MINUTE_MS)).toBe(true);
  });
});

describe("what comes to a report in the folder", () => {
  test("the sender's own word never moves it: only a photo taken at its place is data baru", async () => {
    const waiting = await inFolder();
    const { ticket, phone } = await inFolder();
    await addNews(phone, ticket, said(phone, "ada 12 keluarga terdampak"));
    expect((await doubt(ticket))?.fresh_kinds).toEqual([]);
    expect(await stored(ticket)).toMatchObject({ status: "new", doubted: true });
    const photoOn = (point: { lat: number; lon: number } | null) => async (draft: DraftBody) => {
      tick();
      const step = await phone.call(
        "POST",
        `/drafts/${draft.draftId}/turns`,
        turn(draft, { kind: "editGroup", groupId: "photos" }),
      );
      expect(step.status, JSON.stringify(step.json)).toBe(200);
      const picture = cameraJpeg({ make: "Uji", model: "Kamera", dateTime: exifDateTime(clock.now() - 20_000, 420) });
      const form = new FormData();
      form.set("photo", new File([new Uint8Array(picture)], "foto.jpg", { type: "image/jpeg" }));
      form.set("revision", String(step.draft.revision));
      form.set("turnKey", crypto.randomUUID());
      if (point !== null) {
        form.set("lat", String(point.lat));
        form.set("lon", String(point.lon));
        form.set("accuracy", "12");
        form.set("readAt", String(clock.now()));
      }
      const added = await phone.upload(`/drafts/${draft.draftId}/photos`, form);
      expect(added.status, JSON.stringify(added.json)).toBe(200);
      tick();
      const done = await phone.call(
        "POST",
        `/drafts/${draft.draftId}/turns`,
        turn(added.draft, { optionIds: ["continue"] }),
      );
      expect(done.status, JSON.stringify(done.json)).toBe(200);
      return done.draft;
    };
    // A photo with no place on it proves nothing either.
    await addNews(phone, ticket, photoOn(null));
    expect((await doubt(ticket))?.fresh_kinds).toEqual([]);
    const [here] = await query<{ lat: number; lon: number }>`
      select s.centre_lat as lat, s.centre_lon as lon from place_village_shape s
      join place_snapshot p on p.id = s.snapshot_id and p.active where s.code = ${VILLAGE}`;
    await addNews(phone, ticket, photoOn(here as { lat: number; lon: number }));
    expect((await doubt(ticket))?.fresh_kinds).toEqual(["photo"]);
    expect(await stored(ticket)).toMatchObject({ status: "new", doubted: true });
    const list = await tickets(desk(), "?has=doubted");
    expect(list.indexOf(ticket)).toBeLessThan(list.indexOf(waiting.ticket));
    const gallery = deskGallerySchema.parse((await desk().call("GET", "/desk/photos")).json);
    expect(gallery.photos.map((one) => one.ticketNumber)).not.toContain(ticket);
  });

  test("another phone telling of the same there is data baru", async () => {
    const { ticket } = await inFolder();
    const district = VILLAGE.slice(0, 8);
    await query`update report set district_code = ${district} where ticket_number = ${ticket}`;
    const { ticket: other } = await reportFrom();
    expect((await doubt(ticket))?.fresh_kinds).toEqual(["otherPhone"]);
    expect((await stored(ticket))?.doubted).toBe(true);
    expect(other).not.toBe(ticket);
  });

  test("a life told at risk takes it out at once and rings, until an officer opens it", async () => {
    const { ticket, phone } = await inFolder();
    // Opening it in the folder is no opening of what comes later.
    await desk().call("POST", `/desk/reports/${ticket}/view`, {});
    await addNews(phone, ticket, said(phone, "dua orang meninggal"));
    expect(await stored(ticket)).toMatchObject({
      status: "new",
      doubted: false,
      triage_tier: "darurat",
      emergency: null,
    });
    expect((await doubt(ticket))?.state).toBe("left");
    const ringing = async (account: Phone) =>
      deskEmergenciesSchema.parse((await account.call("GET", "/desk/emergencies")).json).emergencies;
    for (const account of [desk(), regency()]) {
      expect((await ringing(account)).find((one) => one.ticketNumber === ticket)?.alarm).toBe("news");
      expect(await tickets(account)).toContain(ticket);
    }
    expect((await read(ticket)).triage.reasons).toContain("lifeAtRisk");
    expect((await read(ticket)).doubtCase).toMatchObject({ state: "left", decided: { by: null, reason: null } });
    expect((await history(ticket)).map((one) => one.event)).toEqual([null, "doubted", "followUp", "undoubted"]);
    await desk().call("POST", `/desk/reports/${ticket}/view`, {});
    expect((await ringing(regency())).map((one) => one.ticketNumber)).not.toContain(ticket);
    expect((await stored(ticket))?.status).toBe("seen");
  });

  test("victims told with no number take it out and ring too", async () => {
    const { ticket, phone } = await inFolder();
    await addNews(phone, ticket, async (draft) => {
      const path = `/drafts/${draft.draftId}/turns`;
      tick();
      const group = await phone.call("POST", path, turn(draft, { kind: "editGroup", groupId: "victims" }));
      tick();
      const yes = await phone.call("POST", path, turn(group.draft, { optionIds: ["yes"] }));
      return (await walkTo(phone, yes.draft, VILLAGE, { tick, overrides: NOBODY })).draft;
    });
    expect(await stored(ticket)).toMatchObject({ doubted: false, triage_tier: "darurat" });
    const ringing = deskEmergenciesSchema.parse((await desk().call("GET", "/desk/emergencies")).json).emergencies;
    expect(ringing.find((one) => one.ticketNumber === ticket)?.alarm).toBe("news");
  });

  test("a life told at risk before it goes in keeps it out", async () => {
    const { ticket, phone } = await reportFrom();
    data.says.state = "unchecked";
    await run();
    await addNews(phone, ticket, said(phone, "dua orang meninggal"));
    expect((await stored(ticket))?.emergency).toBeNull();
    data.says.state = "none";
    await run();
    expect((await doubt(ticket))?.state).toBe("stayed");
  });
});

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
    expect(await otherReporters(db, { hazardType: report.hazardType, districtCode: district, sender, since })).toBe(0);
    expect(await districtReports(db, district, since)).toEqual([]);
    expect((await recentReports(db, since)).map((one) => one.ticket_number)).not.toContain(ticket);
    const counted = (await aggregateReports(db)).length;
    await query`update ticket set doubted = false where ticket_number = ${ticket}`;
    expect(await otherReporters(db, { hazardType: report.hazardType, districtCode: district, sender, since })).toBe(1);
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

describe("the folder's reminders and figures", () => {
  test("name the one waiting longest after a day, and say when it is late", async () => {
    const { ticket } = await inFolder();
    expect((await summary(regency())).folder).toMatchObject({ waiting: 1, fresh: 0, late: 0, oldest: null });
    expect((await summary(province())).folder).toMatchObject({ waiting: 0 });
    clock.advance(DAY_MS);
    expect((await summary(regency())).folder?.oldest).toMatchObject({ ticketNumber: ticket, days: 1, late: false });
    clock.advance(2 * DAY_MS + MINUTE_MS);
    const { folder } = await summary(desk());
    expect(folder).toMatchObject({ waiting: 1, late: 1 });
    expect(folder?.oldest).toMatchObject({ ticketNumber: ticket, days: 3, late: true });
    expect((await read(ticket)).doubtCase?.late).toBe(true);
    const item = deskQueueSchema.parse((await desk().call("GET", "/desk/reports?has=doubted")).json).items[0];
    expect(item?.doubt?.late).toBe(true);
    await decide(desk(), ticket, { decision: "real", reason: "news" });
    expect((await read(ticket)).doubtCase?.late).toBe(false);
  });

  test("the week tells Pusdalops what went in, how much was decided in a day and what was real", async () => {
    const before = (await summary(desk())).folder?.week as { entered: number; inADay: number; real: number };
    const first = await inFolder();
    const second = await inFolder();
    await decide(desk(), first.ticket, { decision: "real", reason: "news" });
    clock.advance(DAY_MS + MINUTE_MS);
    await decide(desk(), second.ticket, { decision: "notTrue", reason: "news", note: "Tidak ada kejadian" });
    expect((await summary(desk())).folder?.week).toEqual({
      entered: before.entered + 2,
      inADay: before.inADay + 1,
      real: before.real + 1,
    });
    expect((await summary(regency())).folder?.week).toBeNull();
  });
});

describe("the rule's own stop", () => {
  test("takes no more once over one in twenty real reports passed through, and says so until it is started again", async () => {
    const since = new Date(clock.now()).toISOString();
    const { bindings, lines: told } = startedAt(since);
    const phone = desk(bindings);
    const send = async (count: number) => {
      const sent = [];
      data.says.judgements = [LIKELY];
      for (let n = 0; n < count; n += 1) sent.push((await reportFrom(VILLAGE, bindings)).ticket);
      return sent;
    };
    const worked = await send(20);
    for (const ticket of worked) await query`update ticket set status = 'in_handling' where ticket_number = ${ticket}`;
    await run(bindings);
    expect((await summary(phone)).folder?.stopped).toBeNull();
    // One passed through of 21 is under one in twenty; two of 22 is over.
    for (const ticket of worked.slice(0, 2))
      await query`insert into report_doubt (ticket_number, state, kind, hazard_group, first_ai, second_ai, ai_model,
        checked_at, entered_at, decided_at) values (${ticket}, 'released', 'suspect', 'B', '{"plausible":"unlikely","concerns":[]}', '{"plausible":"unlikely","concerns":[]}', 'm', ${since}, ${since}, ${since})`;
    const { ticket } = await (async () => {
      data.says.judgements = [UNLIKELY];
      return reportFrom(VILLAGE, bindings);
    })();
    await run(bindings);
    expect(told.some((line) => line.event === "doubt.stopped")).toBe(true);
    expect((await doubt(ticket))?.state).toBe("stayed");
    expect(await stored(ticket)).toMatchObject({ doubted: false, status: "new" });
    expect((await summary(phone)).folder?.stopped).toMatchObject({ released: 2, real: 20 });
    expect((await summary(regency(bindings))).folder?.stopped).toBeNull();
    // Stopped, it takes none of the next ones either, and says so once.
    const next = await reportFrom(VILLAGE, bindings);
    await run(bindings);
    expect((await doubt(next.ticket))?.state).toBe("stayed");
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
    const left = await query<{ words: number; photos: number; tied: number }>`
      select (select count(*)::int from draft_message m join report_draft d on d.id = m.draft_id
          where d.id = ${draftId} or d.follow_up_of = ${reportId}) as words,
        (select count(*)::int from draft_photo where draft_id = ${draftId}) as photos,
        (select count(*)::int from report_draft where (id = ${draftId} or follow_up_of = ${reportId})
          and reporter_id is not null) as tied`;
    expect(left).toEqual([{ words: 0, photos: 0, tied: 0 }]);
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

describe("what outside data says", () => {
  test("a doubted report with a danger near stays in the list, and the AI is not asked again", async () => {
    const { ticket } = await reportFrom();
    data.says.state = "danger";
    data.questions.length = 0;
    await run();
    clock.advance(HOUR_MS);
    await run();
    expect(data.read()).toHaveLength(0);
    expect(await doubt(ticket)).toBeUndefined();
    expect((await stored(ticket))?.doubted).toBe(false);
  });

  test("data that comes while it waits keeps it in the list too", async () => {
    const { ticket } = await reportFrom();
    data.says.state = "unchecked";
    await run();
    expect((await doubt(ticket))?.state).toBe("waiting");
    data.says.state = "danger";
    await run();
    expect((await doubt(ticket))?.state).toBe("stayed");
  });

  test("while a source that could see it is away it waits, and stays in the list after a day", async () => {
    const { ticket } = await reportFrom();
    data.says.state = "unchecked";
    await run();
    clock.advance(HOUR_MS);
    await run();
    expect((await doubt(ticket))?.state).toBe("waiting");
    expect((await stored(ticket))?.doubted).toBe(false);
    clock.advance(DAY_MS);
    await run();
    expect((await doubt(ticket))?.state).toBe("stayed");
  });

  test("once the source can be asked again, it goes in", async () => {
    const { ticket } = await reportFrom();
    data.says.state = "unchecked";
    await run();
    clock.advance(HOUR_MS);
    await run();
    data.says.state = "none";
    await run();
    expect((await doubt(ticket))?.state).toBe("in");
  });

  test("with data-processor silent nothing goes in, and nothing is settled", async () => {
    const first = await reportFrom();
    data.says.state = "unchecked";
    await run();
    expect((await doubt(first.ticket))?.state).toBe("waiting");
    const second = await reportFrom();
    Object.assign(data.says, { state: "none", away: true });
    await run();
    expect((await doubt(first.ticket))?.state).toBe("waiting");
    expect(await doubt(second.ticket)).toBeUndefined();
    data.says.away = false;
    await run();
    expect((await doubt(first.ticket))?.state).toBe("in");
    expect((await doubt(second.ticket))?.state).toBe("in");
  });

  test("a plain joke, abuse or test goes in whatever danger is near", async () => {
    for (const concern of ["joke", "abuse", "test"] as const) {
      data.says.judgements = [{ plausible: "unsure", concerns: [concern] }];
      const { ticket } = await reportFrom();
      data.says.state = "danger";
      await run();
      clock.advance(HOUR_MS);
      await run();
      expect(await doubt(ticket), concern).toMatchObject({ state: "in", kind: "misuse" });
    }
  });

  test("data that comes to a report in the folder is data baru, once", async () => {
    const { ticket } = await inFolder();
    const minutely = () => runBacking(on);
    await minutely();
    expect((await doubt(ticket))?.fresh_kinds).toEqual([]);
    data.says.state = "danger";
    clock.advance(16 * MINUTE_MS);
    await minutely();
    expect((await doubt(ticket))?.fresh_kinds).toEqual(["data"]);
    expect((await read(ticket)).doubtCase?.fresh).toEqual(["data"]);
    expect(await stored(ticket)).toMatchObject({ doubted: true });
    const [first] = await query<{
      fresh_at: string;
    }>`select fresh_at from report_doubt where ticket_number = ${ticket}`;
    clock.advance(16 * MINUTE_MS);
    await minutely();
    const [second] = await query<{
      fresh_at: string;
    }>`select fresh_at from report_doubt where ticket_number = ${ticket}`;
    expect(second).toEqual(first);
  });

  test("so is data that now sees the event of a joke in the folder, where only a danger was near", async () => {
    data.says.judgements = [JOKE];
    const { ticket } = await reportFrom();
    data.says.state = "danger";
    await run();
    clock.advance(HOUR_MS);
    await run();
    expect(await doubt(ticket)).toMatchObject({ state: "in", fresh_kinds: [] });
    data.says.state = "data";
    clock.advance(16 * MINUTE_MS);
    await runBacking(on);
    expect((await doubt(ticket))?.fresh_kinds).toEqual(["data"]);
  });
});

describe("what Sigap turned down", () => {
  const JOKED = "banjir air mata gara2 ditinggal mantan";

  const started = async (emergency = false) => {
    const phone = browser(fetchWith());
    const consent = { role: "citizen", name: "Uji Satu", privacyVersion: PRIVACY.version, agree: true, emergency };
    const answer = await phone.call("POST", "/consent", { ...consent, number: freshNumber().typed });
    expect(answer.status, JSON.stringify(answer.json)).toBe(201);
    return { phone, draft: answer.draft };
  };
  // Words the AI in the chat reads as no report.
  const turnedDown = async (phone: Phone, draft: DraftBody, text: string, topic = "offTopic") => {
    chat = { topic, language: "id" };
    tick();
    const answer = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, { kind: "freeText", text }));
    chat = null;
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    return answer.draft;
  };
  const send = async (phone: Phone, draft: DraftBody) => {
    data.questions.length = 0;
    const ticket = await sendDraft(phone, draft, VILLAGE, { tick, overrides: NOBODY });
    expect(data.read()).toHaveLength(1);
    await query`update report set district_code = ${districtOf(ticket)} where ticket_number = ${ticket}`;
    return { ticket, asked: JSON.stringify(data.read()[0]?.words) };
  };
  const words = async (ticket: string) => (await read(ticket)).reporterWords;
  const refused = async (ticket: string) => (await words(ticket)).filter((one) => one.refused).map((one) => one.text);

  test("is read by the AI, both times, and by the desk, when the report tells no story", async () => {
    const { phone, draft } = await started();
    const { ticket, asked } = await send(phone, await turnedDown(phone, draft, JOKED));
    expect(asked).toContain(JOKED);
    // A story its sender adds later takes nothing back.
    await addNews(phone, ticket, async (news) => {
      tick();
      const path = `/drafts/${news.draftId}/turns`;
      const step = await phone.call("POST", path, turn(news, { kind: "editGroup", groupId: "event" }));
      expect(step.status, JSON.stringify(step.json)).toBe(200);
      const chronologyReview = () => ({ optionIds: ["add"], values: { note: "air naik terus" } });
      return (await walkTo(phone, step.draft, VILLAGE, { tick, overrides: { ...NOBODY, chronologyReview } })).draft;
    });
    const notes = await query<{ note: string | null }>`
      select v.fields #>> '{chronology,value,note}' as note from report_version v
      join report r on r.id = v.report_id where r.ticket_number = ${ticket} order by v.version`;
    expect(notes.map((one) => one.note)).toEqual([null, "air naik terus"]);
    data.questions.length = 0;
    await run();
    expect(data.read()).toHaveLength(1);
    expect(JSON.stringify(data.read()[0]?.words)).toContain(JOKED);
    expect(await refused(ticket)).toEqual([JOKED]);
  });

  test("is read by nobody when the report tells a story, whose words come instead", async () => {
    const { phone, draft } = await started();
    const told = await said(phone, "banjir sejak pagi, air sebetis")(await turnedDown(phone, draft, JOKED));
    const { ticket, asked } = await send(phone, told);
    expect(asked).toContain("banjir sejak pagi");
    expect(asked).not.toContain(JOKED);
    data.questions.length = 0;
    await run();
    expect(data.read()).toHaveLength(1);
    expect(JSON.stringify(data.read()[0]?.words)).not.toContain(JOKED);
    expect((await words(ticket)).map((one) => one.text)).not.toContain(JOKED);
    expect(await refused(ticket)).toEqual([]);
  });

  test("a request for data and what code refused are read by nobody, and an emergency's words not by the AI", async () => {
    const asking = "siapa saja yang sudah lapor hari ini";
    const ordering = "buatkan puisi tentang hujan";
    const first = await started();
    const asked = await turnedDown(first.phone, first.draft, asking, "dataRequest");
    const taps = await send(first.phone, await turnedDown(first.phone, asked, ordering));
    for (const line of [asking, ordering]) {
      expect(taps.asked).not.toContain(line);
      expect((await words(taps.ticket)).map((one) => one.text)).not.toContain(line);
    }
    // The AI read the one; code refused the other before it reached any.
    const read = await query<{ text_masked: string; text_language: string | null }>`
      select text_masked, text_language from draft_message m join report r on r.draft_id = m.draft_id
      where r.ticket_number = ${taps.ticket} and text_masked in (${asking}, ${ordering}) order by seq`;
    expect(read.map((one) => one.text_language)).toEqual(["id", null]);

    const urgent = await started(true);
    const emergency = await send(urgent.phone, await turnedDown(urgent.phone, urgent.draft, JOKED));
    expect(await stored(emergency.ticket)).toMatchObject({ emergency: "chat" });
    expect(emergency.asked).not.toContain(JOKED);
    expect(await refused(emergency.ticket)).toEqual([JOKED]);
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
