import { beforeEach, describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import { deskReportSchema } from "../../contract/desk";
import { DAY_MS, MINUTE_MS } from "../../domain/time";
import type { SignalFeed, SignalPort } from "../../ports/signals";
import { runBacking } from "../../services/backing";
import { browser, freshNumber, manualClock, query, testBindings, testDatabase } from "../../testing/api";
import { fakeDataProcessor } from "../../testing/dataProcessor";
import { healthySources } from "../../testing/signals";
import { sendDraft, startDraft, turn } from "../../testing/walk";
import { api } from "../app";
import type { ApiBindings } from "../context";

vi.setConfig({ testTimeout: 60_000 });

const clock = manualClock(Date.UTC(2073, 0, 1) + Math.floor(Math.random() * 1e10));
const tick = () => clock.advance(4000);
const DATA = { DATA_URL: "http://data-processor:3000", DATA_SECRET: "x".repeat(32) };

// What data-processor answers, page after page; null is no answer.
let pages: (SignalFeed | null)[] = [];
const asked: [number, Date][] = [];
const data = fakeDataProcessor();
const signals: SignalPort = {
  ...data.port,
  after: async (seq, since) => {
    asked.push([seq, since]);
    return pages.shift() ?? null;
  },
};
const { bindings } = testBindings(DATA, { clock, signals });
const fetchApi = (request: Request) =>
  api.app.fetch(request, { ...bindings, db: testDatabase() } satisfies ApiBindings);
const signedIn = (index: number) => {
  const phone = browser(fetchApi);
  phone.cookies.set("seeded_session", (SEEDED_SESSIONS[index] as { token: string }).token);
  return phone;
};
const desk = () => signedIn(2);
const _at = (ms: number) => new Date(clock.now() + ms);

beforeEach(async () => {
  clock.advance(5 * DAY_MS);
  pages = [];
  asked.length = 0;
  Object.assign(data.says, { away: false, state: "none", items: [], silent: [], judgements: [null] });
  await healthySources();
});

// Desa Cot Seumiyong, Aceh Utara.
const VILLAGE = "11.08.03.2031";
const DISTRICT = "11.08.03";
// Districts no place has, in the form a real one has: where a test puts a report it is done with, and one
// raised by one tap.
const GONE = "00.00.00";
const ONE_TAP = "00.00.01";
const NOBODY = {
  "choice:trapped": () => ({ optionIds: ["noneKnown"] }),
  "choice:medicalHelp": () => ({ optionIds: ["handled"] }),
  "choice:victims": () => ({ optionIds: ["noVictims"] }),
};

async function sent(hazardType: string, overrides: Parameters<typeof sendDraft>[3]["overrides"] = {}) {
  const phone = browser(fetchApi);
  const ticket = await sendDraft(phone, await startDraft(phone, freshNumber().typed), VILLAGE, {
    tick,
    overrides: { ...NOBODY, "choice:hazardType": () => ({ optionIds: [hazardType] }), ...overrides },
  });
  // Reports of other tests stand for none of this one's.
  await query`update report set district_code = ${DISTRICT} where ticket_number = ${ticket}`;
  await query`update report set district_code = ${GONE} where district_code = ${DISTRICT} and ticket_number <> ${ticket}`;
  return ticket;
}
const read = async (ticket: string) =>
  deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json);
const centre = async () =>
  (
    await query<{ lat: number; lon: number }>`
      select s.centre_lat as lat, s.centre_lon as lon from place_village_shape s
      join place_snapshot p on p.id = s.snapshot_id and p.active where s.code = ${VILLAGE}`
  )[0] as { lat: number; lon: number };

describe("a report being sent", () => {
  test("is judged by data-processor's AI on its words and the data, and the score is its answer", async () => {
    data.says.state = "data";
    data.says.judgements = [{ plausible: "likely", concerns: [] }];
    data.questions.length = 0;
    const ticket = await sent("flood");
    const [question] = data.read();
    expect(question).toMatchObject({
      hazard: "flood",
      subtype: "riverOverflow",
      district: DISTRICT,
      point: await centre(),
    });
    expect(question?.words).toMatchObject({
      hazard: "flood, riverOverflow",
      place: expect.stringContaining("Cot Seumiyong"),
    });
    const { triage } = await read(ticket);
    expect(triage.score).toBe((question?.base as number) + 10 + 15);
    expect(triage.reasons).toEqual(expect.arrayContaining(["modelLikely", "dataSeen"]));
    // Later looks start from what the AI said, and ask it no more.
    data.questions.length = 0;
    data.says.state = "none";
    await runBacking(bindings);
    expect(data.read()).toEqual([]);
    expect((await read(ticket)).triage).toMatchObject({ score: (question?.base as number) + 10 });
    expect((await read(ticket)).triage.reasons).toContain("modelLikely");
  });

  test("is asked about at its own point where its phone read it", async () => {
    const phone = browser(fetchApi);
    const draft = await startDraft(phone, freshNumber().typed);
    const path = `/drafts/${draft.draftId}/turns`;
    const inside = { lat: "5.14705", lon: "97.0482", accuracy: "12" };
    const read = await phone.call("POST", path, turn(draft, { kind: "locate", values: inside }));
    const placed = (await phone.call("POST", path, turn(read.draft, { optionIds: ["confirm"] }))).draft;
    data.questions.length = 0;
    await sendDraft(phone, placed, VILLAGE, { tick, overrides: NOBODY });
    expect(data.read()[0]?.point).toEqual({ lat: 5.14705, lon: 97.0482 });
  });

  test("with data-processor silent is taken all the same, unchecked, and scored by its data once it is back", async () => {
    data.says.away = true;
    const ticket = await sent("flood");
    const { triage } = await read(ticket);
    expect(triage.reasons).toContain("modelOff");
    Object.assign(data.says, { away: false, state: "data" });
    await runBacking(bindings);
    expect((await read(ticket)).triage).toMatchObject({ score: triage.score + 15 });
    expect((await read(ticket)).triage.reasons).toContain("modelOff");
  });

  test("its AI reads what was sent while it was silent, for a day after, until it answers", async () => {
    data.says.away = true;
    const ticket = await sent("flood");
    const { triage } = await read(ticket);
    const look = async () => {
      clock.advance(16 * MINUTE_MS);
      data.questions.length = 0;
      await runBacking(bindings);
      return data.questions.find((one) => one.district === DISTRICT);
    };
    Object.assign(data.says, { away: false, judgements: [null, { plausible: "unlikely", concerns: [] }] });
    const first = await look();
    expect(first?.words).toMatchObject({ place: expect.stringContaining("Cot Seumiyong"), words: expect.any(Array) });
    expect(first?.words?.words).not.toEqual([]);
    expect((await read(ticket)).triage).toMatchObject({ score: triage.score });
    expect((await look())?.words).not.toBeNull();
    expect((await read(ticket)).triage).toMatchObject({ score: triage.score - 30 });
    const { reasons } = (await read(ticket)).triage;
    expect(reasons).toContain("modelUnlikely");
    expect(reasons).not.toContain("modelOff");
    expect(await look()).toMatchObject({ words: null, base: triage.score - 30 });

    data.says.away = true;
    const late = await sent("flood");
    Object.assign(data.says, { away: false, judgements: [null] });
    clock.advance(DAY_MS - 17 * MINUTE_MS);
    expect((await look())?.words).not.toBeNull();
    clock.advance(MINUTE_MS);
    expect((await look())?.words).toBeNull();
    expect((await read(late)).triage.reasons).toContain("modelOff");
  });

  test("one raised by one tap has no words to read, and an emergency never what Sigap turned down", async () => {
    data.says.away = true;
    const phone = browser(fetchApi);
    await startDraft(phone, freshNumber().typed);
    const tap = await phone.call("POST", "/emergencies", { lat: 5.14705, lon: 97.0482, accuracyM: 12 });
    expect(tap.status, JSON.stringify(tap.json)).toBe(201);
    const { ticketNumber } = tap.json as { ticketNumber: string };
    await query`update report set district_code = ${ONE_TAP} where ticket_number = ${ticketNumber}`;
    data.says.away = false;
    data.questions.length = 0;
    await runBacking(bindings);
    expect(data.questions.find((one) => one.district === ONE_TAP)?.words).toBeNull();
  });
});
