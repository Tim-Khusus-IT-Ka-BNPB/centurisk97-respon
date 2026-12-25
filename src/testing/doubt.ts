import { expect } from "vitest";
import { SEEDED_SESSIONS } from "../../db/synthetic/reporters";
import { api } from "../api/app";
import type { ApiBindings } from "../api/context";
import { type DeskReport, deskQueueSchema, deskReportSchema, deskSummarySchema } from "../contract/desk";
import type { DraftBody } from "../contract/draft";
import { ownReportDetailSchema } from "../contract/ownReport";
import type { Reading } from "../domain/level";
import { DAY_MS, HOUR_MS } from "../domain/time";
import type { ModelJudgement } from "../domain/triage";
import type { Database } from "../platform/database";
import type { ModelPort } from "../ports/model";
import { runBacking } from "../services/backing";
import { browser, freshNumber, manualClock, query, testBindings, testDatabase } from "./api";
import { fakeDataProcessor } from "./dataProcessor";
import { exifDateTime } from "./jpegs";
import { cameraJpeg } from "./photoBase";
import { sendDraft, startDraft, turn, walkTo } from "./walk";

// The setup every doubt test file shares: one clock, one data-processor and one AI per file.
export const clock = manualClock(Date.UTC(2072, 0, 1) + Math.floor(Math.random() * 1e10));
export const tick = () => clock.advance(4000);

export const LIKELY: ModelJudgement = { plausible: "likely", concerns: [] };

// What the AI reads in the words a reporter wrote: nothing to doubt, no report at all, or a ground for doubt.
export const CLEAR: Reading = {
  guideline: 3,
  reading: "noGroundForDoubt",
  junk: null,
  grounds: [],
  addressesReader: false,
  corrections: [],
  eventAge: "notSaid",
  cannotJudge: null,
  quotes: [],
  dropped: [],
};
// The words every report of these tests is sent with.
export const WORDS = "tes aja";
export const JUNK: Reading = {
  ...CLEAR,
  reading: "notAReport",
  junk: "test",
  quotes: [{ about: "junk", text: WORDS }],
};
export const NOT_A_DISASTER: Reading = {
  ...CLEAR,
  reading: "groundForDoubt",
  grounds: ["notADisaster"],
  quotes: [{ about: "notADisaster", text: WORDS }],
};

// What data-processor says of each report, its AI's answers in turn.
export const data = fakeDataProcessor();
// What the AI answers in the chat; null leaves the message to the template reading.
export const chat: { value: unknown } = { value: null };
export const model: ModelPort = { extract: async () => chat.value };

const MODEL = { MODEL_MODE: "recorded", MODEL_BASE_URL: "http://localhost:8790", MODEL_NAME: "recorded" };
const DATA = { DATA_URL: "http://data-processor:3000", DATA_SECRET: "x".repeat(32) };
export const SINCE = new Date(clock.now() - HOUR_MS).toISOString();
export const startedAt = (since: string) =>
  testBindings({ ...MODEL, ...DATA, DOUBT_SINCE: since }, { clock, model, signals: data.port });
export const { bindings: on, lines } = startedAt(SINCE);

export const fetchWith =
  (bindings: ApiBindings = on, db: Database = testDatabase()) =>
  (request: Request) =>
    api.app.fetch(request, { ...bindings, db } satisfies ApiBindings);

export type Phone = ReturnType<typeof browser>;
export const signedIn = (index: number, bindings: ApiBindings = on, db?: Database): Phone => {
  const phone = browser(fetchWith(bindings, db));
  phone.cookies.set("seeded_session", (SEEDED_SESSIONS[index] as { token: string }).token);
  return phone;
};
// Pusdalops, the BPBD of regency 11.08, and the BPBD of province 12.
export const desk = (bindings?: ApiBindings) => signedIn(2, bindings);
export const regency = (bindings?: ApiBindings) => signedIn(3, bindings);
export const province = () => signedIn(4);

// Desa Cot Seumiyong, Aceh Utara. Each test's reports are of another kind or place than the last one's.
export const VILLAGE = "11.08.03.2031";
// A district no place has, in the form a real one has, and another for each key. One test's reports stay
// apart from the next one's, and data-processor would still take the question.
const made = new Map<string, string>();
export function districtOf(key: string): string {
  const pair = (n: number) => String(n).padStart(2, "0");
  if (!made.has(key)) made.set(key, `00.${pair(Math.floor(made.size / 100))}.${pair(made.size % 100)}`);
  return made.get(key) as string;
}

export const NOBODY = {
  "choice:trapped": () => ({ optionIds: ["noneKnown"] }),
  "choice:medicalHelp": () => ({ optionIds: ["handled"] }),
  "choice:victims": () => ({ optionIds: ["noVictims"] }),
};

// Words the reporter writes, which the AI in the chat reads and turns down as no story of an event.
export async function wrote(phone: Phone, draft: DraftBody, text = WORDS): Promise<DraftBody> {
  chat.value = { topic: "offTopic", language: "id" };
  tick();
  const answer = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, { kind: "freeText", text }));
  chat.value = null;
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.draft;
}

// A report whose reporter wrote "tes aja" and tapped the rest; with `overrides`, what they tapped.
export async function reportFrom(
  village = VILLAGE,
  bindings: ApiBindings = on,
  overrides: Parameters<typeof sendDraft>[3]["overrides"] = NOBODY,
) {
  const phone = browser(fetchWith(bindings));
  const draft = await wrote(phone, await startDraft(phone, freshNumber().typed));
  const ticket = await sendDraft(phone, draft, village, { tick, overrides });
  await query`update report set district_code = ${districtOf(ticket)} where ticket_number = ${ticket}`;
  return { phone, ticket };
}

// The job's next look: a report whose first reading doubts it is read again, and each one's level follows.
export const run = (bindings: ApiBindings = on) => runBacking(bindings);
// The look after it, a quarter of an hour on, when what came since is seen.
export const QUARTER_MS = 16 * 60_000;

// Sent, read twice as no report, and in the folder.
export async function inFolder() {
  data.says.readings = [JUNK];
  const sent = await reportFrom();
  await run();
  expect((await stored(sent.ticket))?.doubted).toBe(true);
  return sent;
}

type Row = { state: string; kind: string; hazard_group: string; fresh_kinds: string[] };
export const doubt = async (ticket: string) =>
  (
    await query<Row>`select state, kind, hazard_group, fresh_kinds from report_doubt where ticket_number = ${ticket}`
  )[0];
export const stored = async (ticket: string) =>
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
export const read = async (ticket: string, phone = desk()): Promise<DeskReport> =>
  deskReportSchema.parse((await phone.call("GET", `/desk/reports/${ticket}`)).json);
export const tickets = async (phone: Phone, search = "") =>
  deskQueueSchema.parse((await phone.call("GET", `/desk/reports${search}`)).json).items.map((one) => one.ticketNumber);
export const summary = async (phone: Phone) => deskSummarySchema.parse((await phone.call("GET", "/desk/summary")).json);
export const decide = async (phone: Phone, ticket: string, body: Record<string, unknown>) => {
  tick();
  const { revision } = await read(ticket);
  return phone.call("POST", `/desk/reports/${ticket}/doubt`, { note: "", revision, ...body });
};
export const own = async (phone: Phone, ticket: string) =>
  ownReportDetailSchema.parse((await phone.call("GET", `/reports/${ticket}`)).json);
export const history = async (ticket: string) => (await read(ticket)).history;

// News the reporter adds: the follow-up's draft, told in words, then sent.
export async function addNews(phone: Phone, ticket: string, act: (draft: DraftBody) => Promise<DraftBody>) {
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
export const said = (phone: Phone, text: string) => async (draft: DraftBody) => {
  tick();
  const told = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, { kind: "freeText", text }));
  expect(told.status, JSON.stringify(told.json)).toBe(200);
  return (await walkTo(phone, told.draft, VILLAGE, { tick, overrides: NOBODY })).draft;
};

// A photo the phone's own camera just took, at a point or at none.
export const pictured =
  (phone: Phone, point: { readonly lat: number; readonly lon: number } | null) => async (draft: DraftBody) => {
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

// Each test starts with an empty folder: what the one before left there is decided, long ago. Until a test says
// otherwise, the AI reads every report's words as no report.
export async function emptyFolder() {
  Object.assign(data.says, { judgements: [LIKELY], readings: [JUNK] });
  clock.advance(DAY_MS);
  await query`update ticket set doubted = false where doubted`;
  await query`update report_doubt set state = 'invalid' where state = 'in'`;
  await query`update report_doubt set entered_at = entered_at - interval '400 days' where entered_at is not null`;
  await query`delete from doubt_stop`;
  data.says.state = "none";
  data.says.away = false;
}
