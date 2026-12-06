import { beforeEach, describe, expect, test, vi } from "vitest";
import type { DraftBody } from "../../contract/draft";
import type { Reading } from "../../domain/level";
import { PRIVACY } from "../../domain/privacy";
import { DAY_MS, MINUTE_MS } from "../../domain/time";
import { runBacking } from "../../services/backing";
import { browser, freshNumber, query } from "../../testing/api";
import {
  chat,
  clock,
  data,
  districtOf,
  emptyFolder,
  fetchWith,
  LIKELY,
  NOBODY,
  on,
  type Phone,
  reportFrom,
  tick,
  VILLAGE,
} from "../../testing/doubt";
import { sendDraft, turn } from "../../testing/walk";

vi.setConfig({ testTimeout: 120_000 });

const CLEAR: Reading = {
  guideline: 2,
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
const JUNK: Reading = { ...CLEAR, reading: "notAReport", junk: "test", quotes: [{ about: "junk", text: "tes aja" }] };
const NOT_A_DISASTER: Reading = {
  ...CLEAR,
  reading: "groundForDoubt",
  grounds: ["notADisaster"],
  quotes: [{ about: "notADisaster", text: "tes aja" }],
};
const BARE = ["noOtherPhones", "noFreshPhoto", "noData"];

beforeEach(async () => {
  await emptyFolder();
  Object.assign(data.says, { judgements: [LIKELY], readings: [undefined] });
});

const started = async () => {
  const phone = browser(fetchWith());
  const consent = { role: "citizen", name: "Uji Satu", privacyVersion: PRIVACY.version, agree: true, emergency: false };
  const answer = await phone.call("POST", "/consent", { ...consent, number: freshNumber().typed });
  expect(answer.status, JSON.stringify(answer.json)).toBe(201);
  return { phone, draft: answer.draft };
};
// Words the reporter writes, which the AI in the chat reads.
const wrote = async (phone: Phone, draft: DraftBody, text: string) => {
  chat.value = { topic: "offTopic", language: "id" };
  tick();
  const answer = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, { kind: "freeText", text }));
  chat.value = null;
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.draft;
};
// A report that says "tes aja" in its sender's own words, sent while data-processor answers as set.
async function sent(overrides: Parameters<typeof sendDraft>[3]["overrides"] = NOBODY) {
  const { phone, draft } = await started();
  data.questions.length = 0;
  const ticket = await sendDraft(phone, await wrote(phone, draft, "tes aja"), VILLAGE, { tick, overrides });
  await query`update report set district_code = ${districtOf(ticket)} where ticket_number = ${ticket}`;
  return ticket;
}
const kept = async (ticket: string) =>
  (
    await query<{ level: string | null; reasons: Record<string, string[]> | null; number: number | null }>`
      select level, level_reasons as reasons, level_order as number from ticket where ticket_number = ${ticket}`
  )[0];
const readings = async (ticket: string) =>
  query<{ model: string | null; reading: Reading | null }>`
    select g.model, g.reading from report_reading g join report r on r.id = g.report_id
    where r.ticket_number = ${ticket} order by g.id`;
// The next look of the job, and what it asked the AI to read.
const look = async (later = 0) => {
  clock.advance(later);
  data.questions.length = 0;
  await runBacking(on);
  return data.read();
};

describe("a report's level, kept beside its score", () => {
  test("at sending: the written words go to the AI apart from the taps, and its reading is kept as it came", async () => {
    data.says.readings = [CLEAR];
    const ticket = await sent();
    const [asked] = data.read();
    expect(asked?.words?.written).toEqual(["tes aja"]);
    expect(asked?.words?.words).toContain("tes aja");
    expect(asked?.words?.words.length).toBeGreaterThan(1);
    expect(await kept(ticket)).toEqual({
      level: "belumTerkonfirmasi",
      reasons: { supports: [], against: [], missing: BARE },
      number: 92,
    });
    expect(await readings(ticket)).toEqual([{ model: "recorded", reading: CLEAR }]);
    // No doubt in it: it is not read again, and the level stays.
    expect(await look()).toEqual([]);
    expect((await kept(ticket))?.level).toBe("belumTerkonfirmasi");
  });

  test("a data-processor from before readings gives none, and the level goes by the rest", async () => {
    const ticket = await sent();
    expect(await readings(ticket)).toEqual([]);
    expect(await kept(ticket)).toEqual({
      level: "belumTerkonfirmasi",
      reasons: { supports: [], against: [], missing: ["noReading", ...BARE] },
      number: 80,
    });
  });

  test("no reading that can be used, and none of taps alone, is kept as none", async () => {
    data.says.readings = [null];
    const ticket = await sent();
    expect(await readings(ticket)).toEqual([{ model: "recorded", reading: null }]);
    expect((await kept(ticket))?.reasons?.missing).toEqual(["noReading", ...BARE]);
    data.says.readings = [JUNK];
    data.questions.length = 0;
    const { ticket: tapped } = await reportFrom();
    expect(data.read()[0]?.words?.written).toEqual([]);
    expect(await readings(tapped)).toEqual([{ model: "recorded", reading: null }]);
    expect((await kept(tapped))?.level).toBe("belumTerkonfirmasi");
  });

  test("with data-processor silent it is levelled by what respon knows, and read once it answers", async () => {
    data.says.away = true;
    const ticket = await sent();
    expect(await readings(ticket)).toEqual([]);
    expect(await kept(ticket)).toMatchObject({ level: "belumTerkonfirmasi", number: 80 });
    Object.assign(data.says, { away: false, judgements: [LIKELY], readings: [CLEAR] });
    expect((await look())[0]?.words?.written).toEqual(["tes aja"]);
    expect(await readings(ticket)).toEqual([{ model: "recorded", reading: CLEAR }]);
    expect(await kept(ticket)).toMatchObject({ level: "belumTerkonfirmasi", number: 92 });
  });
});

describe("a reading that doubts", () => {
  test("is asked for once more, and two that say it is no report make it Sampah", async () => {
    data.says.readings = [JUNK, JUNK];
    const ticket = await sent();
    expect(await kept(ticket)).toEqual({
      level: "belumTerkonfirmasi",
      reasons: { supports: [], against: [], missing: ["waiting", ...BARE] },
      number: 80,
    });
    const [again, ...more] = await look();
    expect(more).toEqual([]);
    expect(again).toMatchObject({ base: 0, words: { written: ["tes aja"] } });
    expect(await readings(ticket)).toHaveLength(2);
    expect(await kept(ticket)).toEqual({
      level: "sampah",
      reasons: { supports: [], against: ["notAReport"], missing: BARE },
      number: 29,
    });
    // Two answers are enough.
    expect(await look(16 * MINUTE_MS)).toEqual([]);
    expect(await readings(ticket)).toHaveLength(2);
  });

  test("with a second that does not doubt is a close call, and is not set aside", async () => {
    data.says.readings = [JUNK, CLEAR];
    const ticket = await sent();
    await look();
    expect(await kept(ticket)).toEqual({
      level: "belumTerkonfirmasi",
      reasons: { supports: [], against: [], missing: ["split", ...BARE] },
      number: 80,
    });
  });

  test("with a ground both name is Diragukan, whatever confirms it", async () => {
    Object.assign(data.says, { readings: [NOT_A_DISASTER, NOT_A_DISASTER], state: "data" });
    const ticket = await sent();
    await look();
    expect(await kept(ticket)).toEqual({
      level: "diragukan",
      reasons: { supports: ["dataSeen"], against: ["groundForDoubt"], missing: ["noOtherPhones", "noFreshPhoto"] },
      number: 55,
    });
  });

  test("that says it is no report is never Sampah when data saw the event or someone is told hurt", async () => {
    Object.assign(data.says, { readings: [JUNK, JUNK], state: "data" });
    const seen = await sent();
    await look();
    expect((await kept(seen))?.level).toBe("diragukan");
    Object.assign(data.says, { readings: [JUNK, JUNK], state: "none" });
    const hurt = await sent({ ...NOBODY, "choice:victims": () => ({ optionIds: ["yes"] }) });
    await look();
    expect((await kept(hurt))?.level).toBe("diragukan");
  });

  test("is asked for again each run while data-processor is silent, and a quarter of an hour after a failed try", async () => {
    data.says.readings = [JUNK, null, JUNK];
    const ticket = await sent();
    data.says.away = true;
    expect(await look()).toHaveLength(1);
    expect(await readings(ticket)).toHaveLength(1);
    data.says.away = false;
    expect(await look()).toHaveLength(1);
    expect(await readings(ticket)).toEqual([expect.anything(), { model: "recorded", reading: null }]);
    expect((await kept(ticket))?.reasons?.missing).toContain("waiting");
    expect(await look(14 * MINUTE_MS)).toEqual([]);
    expect(await look(2 * MINUTE_MS)).toHaveLength(1);
    expect((await kept(ticket))?.level).toBe("sampah");
  });

  test("is not asked for again a day after the report was sent", async () => {
    data.says.readings = [JUNK, JUNK];
    const ticket = await sent();
    expect(await look(DAY_MS)).toEqual([]);
    expect(await readings(ticket)).toHaveLength(1);
  });
});

describe("what comes later", () => {
  test("data that saw the event confirms a report, at the job's next look", async () => {
    data.says.readings = [CLEAR];
    const ticket = await sent();
    data.says.state = "data";
    await look(16 * MINUTE_MS);
    expect(await kept(ticket)).toEqual({
      level: "terkonfirmasi",
      reasons: { supports: ["dataSeen"], against: [], missing: ["noOtherPhones", "noFreshPhoto"] },
      number: 97,
    });
  });

  test("one raised by one tap has no words: it is levelled by what the phone told", async () => {
    const phone = browser(fetchWith());
    const consent = {
      role: "citizen",
      name: "Uji Satu",
      privacyVersion: PRIVACY.version,
      agree: true,
      emergency: false,
    };
    await phone.call("POST", "/consent", { ...consent, number: freshNumber().typed });
    const tap = await phone.call("POST", "/emergencies", { lat: 5.14705, lon: 97.0482, accuracyM: 12 });
    expect(tap.status, JSON.stringify(tap.json)).toBe(201);
    const { ticketNumber } = tap.json as { ticketNumber: string };
    expect(await readings(ticketNumber)).toEqual([]);
    expect(await kept(ticketNumber)).toEqual({
      level: "belumTerkonfirmasi",
      reasons: { supports: ["gps"], against: [], missing: ["noReading", ...BARE] },
      number: 85,
    });
  });
});
