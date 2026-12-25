import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { backedReport } from "../../adapters/postgres/backing";
import { reporterLines } from "../../adapters/postgres/triage";
import type { Card } from "../../contract/card";
import { deskQueueSchema, deskSummarySchema } from "../../contract/desk";
import { DESK_LEVELS } from "../../domain/deskQueue";
import type { Reading } from "../../domain/level";
import { PRIVACY } from "../../domain/privacy";
import { DAY_MS, MINUTE_MS } from "../../domain/time";
import { run } from "../../platform/database";
import { readUnread, runBacking } from "../../services/backing";
import { browser, freshNumber, query, testDatabase } from "../../testing/api";
import {
  addNews,
  clock,
  data,
  decide,
  desk,
  districtOf,
  emptyFolder,
  fetchWith,
  LIKELY,
  NOBODY,
  on,
  pictured,
  read,
  said,
  tick,
  tickets,
  VILLAGE,
  wrote,
} from "../../testing/doubt";
import { sendDraft } from "../../testing/walk";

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

const started = async (emergency = false) => {
  const phone = browser(fetchWith());
  const consent = { role: "citizen", name: "Uji Satu", privacyVersion: PRIVACY.version, agree: true, emergency };
  const answer = await phone.call("POST", "/consent", { ...consent, number: freshNumber().typed });
  expect(answer.status, JSON.stringify(answer.json)).toBe(201);
  return { phone, draft: answer.draft };
};
// A report of taps alone: nothing was written.
async function tappedOn() {
  const { phone, draft } = await started();
  const ticket = await sendDraft(phone, draft, VILLAGE, { tick, overrides: NOBODY });
  await query`update report set district_code = ${districtOf(ticket)} where ticket_number = ${ticket}`;
  return { phone, ticket };
}
const tapped = async () => (await tappedOn()).ticket;
// One raised by one tap.
async function oneTap() {
  const { phone } = await started();
  const tap = await phone.call("POST", "/emergencies", { lat: 5.14705, lon: 97.0482, accuracyM: 12 });
  expect(tap.status, JSON.stringify(tap.json)).toBe(201);
  const { ticketNumber: ticket } = tap.json as { ticketNumber: string };
  await query`update report set district_code = ${districtOf(ticket)} where ticket_number = ${ticket}`;
  return { phone, ticket };
}
// A report that says "tes aja" in its sender's own words, sent while data-processor answers as set.
async function sent(overrides: Parameters<typeof sendDraft>[3]["overrides"] = NOBODY) {
  const { phone, draft } = await started();
  data.questions.length = 0;
  const ticket = await sendDraft(phone, await wrote(phone, draft), VILLAGE, { tick, overrides });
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

  test("no reading that can be used is kept as none, and nothing is kept of taps alone", async () => {
    data.says.readings = [null];
    const ticket = await sent();
    expect(await readings(ticket)).toEqual([{ model: "recorded", reading: null }]);
    expect((await kept(ticket))?.reasons?.missing).toEqual(["noReading", ...BARE]);
    data.says.readings = [JUNK];
    data.questions.length = 0;
    const taps = await tapped();
    expect(data.read()[0]?.words?.written).toEqual([]);
    expect(await readings(taps)).toEqual([]);
    expect(await kept(taps)).toMatchObject({
      level: "belumTerkonfirmasi",
      reasons: { missing: ["noWords", ...BARE] },
    });
    // Only the one whose words were asked about is asked again.
    expect((await look(16 * MINUTE_MS)).map((one) => one.words?.written)).toEqual([["tes aja"]]);
  });

  test("a reading that failed is asked for again a quarter of an hour later, and then goes on as any other", async () => {
    data.says.readings = [null, JUNK, JUNK];
    const ticket = await sent();
    expect(await look()).toEqual([]);
    expect((await look(16 * MINUTE_MS))[0]?.words?.written).toEqual(["tes aja"]);
    expect((await kept(ticket))?.reasons?.missing).toContain("waiting");
    expect(await look()).toHaveLength(1);
    expect((await kept(ticket))?.level).toBe("sampah");
    expect(await readings(ticket)).toHaveLength(3);
  });

  test("three askings that failed, and it is left as it is", async () => {
    data.says.readings = [null];
    const ticket = await sent();
    expect(await look(16 * MINUTE_MS)).toHaveLength(1);
    expect(await look(16 * MINUTE_MS)).toHaveLength(1);
    expect(await look(16 * MINUTE_MS)).toEqual([]);
    expect(await readings(ticket)).toHaveLength(3);
    expect((await kept(ticket))?.reasons?.missing).toContain("noReading");
  });

  test("nor is anything kept of taps alone when the AI is first asked at a later look", async () => {
    data.says.away = true;
    const taps = await tapped();
    Object.assign(data.says, { away: false, judgements: [LIKELY], readings: [CLEAR] });
    expect((await look()).map((one) => one.words?.written)).toEqual([[]]);
    expect(await readings(taps)).toEqual([]);
    expect((await kept(taps))?.reasons?.missing).toEqual(["noWords", ...BARE]);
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

  test("keeps a landslide from ringing at its desk for anything less than a life at risk", async () => {
    // Cracks with nothing down yet: what makes a landslide report ring by its signs.
    const told = ["slowCreep", "newCracksNotMoving", "suddenCollapse", "nothingAffected", "stopped"];
    const cracks = {
      ...NOBODY,
      "choice:hazardType": () => ({ optionIds: ["landslide"] }),
      "choice:hazardSubtype": () => ({ optionIds: ["unknown"] }),
      chronologyStep: (card: Card) => {
        const ids = "options" in card ? card.options.map((option) => option.id) : [];
        return { optionIds: [told.find((id) => ids.includes(id)) ?? (ids[0] as string)] };
      },
    };
    data.says.readings = [CLEAR];
    expect((await read(await sent(cracks))).alarm).toBe("signs");
    for (const doubting of [JUNK, NOT_A_DISASTER]) {
      data.says.readings = [doubting];
      expect((await read(await sent(cracks))).alarm, doubting.reading).toBeNull();
    }
    const trapped = {
      ...cracks,
      "choice:victims": () => ({ optionIds: ["yes"] }),
      "choice:trapped": () => ({ optionIds: ["seen"] }),
    };
    data.says.readings = [JUNK];
    expect((await read(await sent(trapped))).alarm).toBe("lifeAtRisk");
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
    const { ticket } = await oneTap();
    expect(await readings(ticket)).toEqual([]);
    expect(await kept(ticket)).toEqual({
      level: "belumTerkonfirmasi",
      reasons: { supports: ["gps"], against: [], missing: ["noWords", ...BARE] },
      number: 85,
    });
  });

  const TOLD = "ada 12 keluarga terdampak";
  const written = (asked: Awaited<ReturnType<typeof look>>) => asked.map((one) => one.words?.written);

  test("words that come first with news are read at the next look, of one tap and of taps alone", async () => {
    for (const raised of [oneTap, tappedOn]) {
      const { phone, ticket } = await raised();
      expect(written(await look())).not.toContainEqual([TOLD]);
      expect((await kept(ticket))?.reasons?.missing).toContain("noWords");
      // The news may come days after the report.
      clock.advance(2 * DAY_MS);
      await addNews(phone, ticket, said(phone, TOLD));
      data.says.readings = [JUNK, CLEAR];
      expect(written(await look())).toEqual([[TOLD]]);
      expect((await kept(ticket))?.reasons?.missing).toContain("waiting");
      expect(written(await look())).toEqual([[TOLD]]);
      expect((await kept(ticket))?.reasons?.missing).toContain("split");
      expect(await readings(ticket)).toHaveLength(2);
      expect(await look(16 * MINUTE_MS)).toEqual([]);
    }
  });

  test("they are asked about for a day after that news, and later from the command line", async () => {
    const { phone, ticket } = await oneTap();
    await look();
    clock.advance(DAY_MS);
    await addNews(phone, ticket, said(phone, TOLD));
    data.says.readings = [CLEAR];
    expect(await look(DAY_MS)).toEqual([]);
    expect((await kept(ticket))?.reasons?.missing).toContain("noReading");
    clock.advance(5 * DAY_MS);
    expect(await look()).toEqual([]);
    data.questions.length = 0;
    await readUnread(on);
    // Asked once, beside what the tests before left unread.
    expect(written(data.read()).filter((one) => one?.includes(TOLD))).toEqual([[TOLD]]);
    expect(await readings(ticket)).toEqual([{ model: "recorded", reading: CLEAR }]);
    expect((await kept(ticket))?.reasons?.missing).toEqual(BARE);
  });

  test("a line Sigap turned down in news, and news not sent, are no words of the report", async () => {
    const { phone, ticket } = await tappedOn();
    await addNews(phone, ticket, async (draft) => pictured(phone, null)(await wrote(phone, draft)));
    const unsent = await phone.call("POST", `/reports/${ticket}/follow-ups`);
    const { draftId } = unsent.json as { draftId: string };
    await said(phone, TOLD)((await phone.call("GET", `/drafts/${draftId}`)).draft);
    data.says.readings = [CLEAR];
    expect(await look()).toEqual([]);
    expect((await kept(ticket))?.reasons?.missing).toContain("noWords");
  });

  test("a report read before is not read again for its news, but its second reading reads that too", async () => {
    data.says.readings = [CLEAR];
    const clear = await started();
    const calm = await sendDraft(clear.phone, await wrote(clear.phone, clear.draft), VILLAGE, {
      tick,
      overrides: NOBODY,
    });
    await addNews(clear.phone, calm, said(clear.phone, TOLD));
    expect(await look()).toEqual([]);
    data.says.readings = [JUNK, CLEAR];
    const { phone, draft } = await started();
    const doubted = await sendDraft(phone, await wrote(phone, draft), VILLAGE, { tick, overrides: NOBODY });
    await addNews(phone, doubted, said(phone, TOLD));
    expect(written(await look())).toEqual([["tes aja", TOLD]]);
  });
});

describe("what respon judges itself", () => {
  // Inside the outline of the village these reports name.
  const HERE = { lat: 5.14705, lon: 97.0482 };
  const backing = async (ticket: string) => (await read(ticket)).backing;

  test("a photo taken at the place counts once its news is sent, beside what data-processor said before", async () => {
    data.says.state = "danger";
    const { phone, ticket } = await tappedOn();
    await look();
    const before = await backing(ticket);
    expect(before).toMatchObject({ state: "danger", freshPhoto: false });
    data.says.away = true;
    data.questions.length = 0;
    await addNews(phone, ticket, pictured(phone, HERE));
    // The reporter waits for no answer about it.
    expect(data.questions).toEqual([]);
    expect(await kept(ticket)).toMatchObject({
      level: "terkonfirmasi",
      reasons: { supports: ["freshPhoto", "dataDanger"], missing: ["noWords", "noOtherPhones"] },
    });
    expect(await backing(ticket)).toEqual({ ...before, freshPhoto: true });
    // Nor does a later look with no answer take any of it back.
    expect(await look(16 * MINUTE_MS)).toEqual([]);
    expect((await kept(ticket))?.reasons?.supports).toEqual(["freshPhoto", "dataDanger"]);
  });

  test("one data-processor never answered about goes by it alone, and words in news are told as not read yet", async () => {
    data.says.away = true;
    const { phone, ticket } = await tappedOn();
    await addNews(phone, ticket, async (draft) =>
      said(phone, "ada 12 keluarga terdampak")(await pictured(phone, HERE)(draft)),
    );
    expect(await kept(ticket)).toMatchObject({
      level: "terkonfirmasi",
      reasons: { supports: ["freshPhoto"], missing: ["noReading", "noOtherPhones", "noData"] },
    });
    expect(await backing(ticket)).toBeNull();
  });

  test("with data-processor silent it is asked three times, and every report due still counts who else told the same", async () => {
    const reports = [await tapped(), await tapped(), await tapped(), await tapped()];
    await look();
    const district = districtOf(reports[0] as string);
    for (const ticket of reports)
      await query`update report set district_code = ${district} where ticket_number = ${ticket}`;
    data.says.away = true;
    clock.advance(16 * MINUTE_MS);
    data.questions.length = 0;
    await runBacking(on);
    expect(data.questions).toHaveLength(3);
    for (const ticket of reports) {
      expect((await kept(ticket))?.reasons?.supports, ticket).toEqual(["otherPhones"]);
      expect((await backing(ticket))?.otherPhones, ticket).toBe(true);
    }
  });
});

describe("the level on the desk", () => {
  const item = async (ticket: string, search = `?ticket=${ticket}`) =>
    deskQueueSchema
      .parse((await desk().call("GET", `/desk/reports${search}`)).json)
      .items.find((one) => one.ticketNumber === ticket);
  const counts = async (search = "") =>
    deskSummarySchema.parse((await desk().call("GET", `/desk/summary${search}`)).json).byLevel;
  const total = async (search: string) =>
    deskQueueSchema.parse((await desk().call("GET", `/desk/reports${search}`)).json).total;

  test("each list item and report carries it, a list narrows to it, and the counts tell each", async () => {
    Object.assign(data.says, { readings: [CLEAR], state: "data" });
    const seen = await sent();
    await look();
    Object.assign(data.says, { readings: [CLEAR], state: "none" });
    const plain = await sent();
    data.says.readings = [NOT_A_DISASTER, NOT_A_DISASTER];
    const marked = await sent();
    await look();
    expect([await item(plain), await item(seen), await item(marked)].map((one) => one?.level)).toEqual([
      "belumTerkonfirmasi",
      "terkonfirmasi",
      "diragukan",
    ]);
    expect((await read(marked)).level).toBe("diragukan");
    for (const [level, ticket] of [
      ["belumTerkonfirmasi", plain],
      ["terkonfirmasi", seen],
      ["diragukan", marked],
    ] as const) {
      const listed = await tickets(desk(), `?level=${level}`);
      expect(listed, level).toContain(ticket);
      expect(
        [plain, seen, marked].filter((one) => listed.includes(one)),
        level,
      ).toEqual([ticket]);
    }
    // A doubted report is in its status's list too, and the counts tell what picking a level would show.
    expect(await tickets(desk(), "?status=new")).toEqual(expect.arrayContaining([plain, seen, marked]));
    const byLevel = await counts();
    for (const level of DESK_LEVELS) expect(byLevel[level], level).toBe(await total(`?level=${level}`));
    // The menu's lists are one at a time: a status's count is not narrowed by the level picked, nor the other way.
    expect(await counts("?level=diragukan")).toEqual(byLevel);
    expect(await counts("?status=new")).toEqual(byLevel);
    const summary = async (search: string) =>
      deskSummarySchema.parse((await desk().call("GET", `/desk/summary${search}`)).json);
    expect((await summary("?level=diragukan")).byStatus).toEqual((await summary("")).byStatus);
    // The total is what the filters show.
    expect((await summary("?level=diragukan")).total).toBe(byLevel.diragukan);
    expect((await summary("?level=diragukan&status=closed")).total).toBe(await total("?level=diragukan&status=closed"));
    expect(await counts(`?ticket=${plain}`)).toEqual({ terkonfirmasi: 0, belumTerkonfirmasi: 1, diragukan: 0 });
    expect((await desk().call("GET", "/desk/reports?level=sampah")).status).toBe(400);
  });

  test("Sampah is what sits in the folder; read as no report but in a list, it shows as doubted", async () => {
    data.says.readings = [JUNK, JUNK];
    const aside = await sent();
    // An officer has this one in hand before the AI's second answer: it is never set aside.
    const worked = await sent();
    await query`update ticket set status = 'in_handling' where ticket_number = ${worked}`;
    await look();
    expect((await item(aside, "?has=doubted"))?.level).toBe("sampah");
    expect((await read(aside)).level).toBe("sampah");
    expect((await kept(worked))?.level).toBe("sampah");
    expect((await item(worked))?.level).toBe("diragukan");
    expect(await tickets(desk(), "?level=diragukan")).toContain(worked);
    // In the folder it is in no level's list and in no level's count, and picking a level leaves the folder.
    const byLevel = await counts();
    for (const level of DESK_LEVELS) expect(await tickets(desk(), `?level=${level}`), level).not.toContain(aside);
    expect(DESK_LEVELS.reduce((sum, level) => sum + (byLevel[level] ?? 0), 0)).toBe(await total(""));
    expect(await counts("?has=doubted")).toEqual(byLevel);
    // Made a report again by an officer, the AI's reading of its words no longer counts: nothing speaks against
    // it but that nothing confirms it yet.
    expect((await decide(desk(), aside, { decision: "real", reason: "" })).status).toBe(200);
    expect(await item(aside)).toMatchObject({ level: "belumTerkonfirmasi", confirmed: true });
    expect((await kept(aside))?.level).toBe("sampah");
    // It goes by what else is known of it: a doubt about its sender still marks it, and proof confirms it.
    const reasons = (over: Record<string, string[]>) => ({
      supports: [],
      against: ["notAReport"],
      missing: [],
      ...over,
    });
    await query`update ticket set level_reasons = ${reasons({ against: ["notAReport", "struck"] })}
      where ticket_number = ${aside}`;
    expect((await item(aside))?.level).toBe("diragukan");
    await query`update ticket set level_reasons = ${reasons({ supports: ["otherPhones"], against: ["notAReport", "struck"] })}
      where ticket_number = ${aside}`;
    expect((await item(aside))?.level).toBe("terkonfirmasi");
  });

  test("read as no report and closed as not true, it keeps the name Sampah in the closed list", async () => {
    data.says.readings = [JUNK, JUNK];
    // One an officer closed from the folder, one from a list, and one still open there.
    const [aside, listed, open] = [await sent(), await sent(), await sent()];
    await query`update ticket set status = 'in_handling' where ticket_number in (${listed}, ${open})`;
    await look();
    const before = await counts();
    expect(
      (await decide(desk(), aside, { decision: "notTrue", reason: "bpbdCall", note: "Bukan bencana." })).status,
    ).toBe(200);
    await query`update ticket set status = 'invalid' where ticket_number = ${listed}`;
    for (const ticket of [aside, listed]) {
      expect((await item(ticket, "?status=invalid"))?.level, ticket).toBe("sampah");
      expect((await read(ticket)).level, ticket).toBe("sampah");
      expect(await tickets(desk(), "?level=diragukan"), ticket).not.toContain(ticket);
      expect(await tickets(desk(), "?has=doubted"), ticket).not.toContain(ticket);
    }
    expect((await item(open))?.level).toBe("diragukan");
    expect((await counts()).diragukan).toBe((before.diragukan ?? 0) - 1);
    // News of a life at risk came before its level was worked out again: never junk.
    await query`update ticket set triage_reasons = triage_reasons || '["lifeAtRisk"]' where ticket_number = ${aside}`;
    expect((await item(aside, "?status=invalid"))?.level).toBe("diragukan");
    // Closed the other way, as handled, or opened again, it is a doubted report as before.
    for (const status of ["closed", "in_handling"]) {
      await query`update ticket set status = ${status} where ticket_number = ${listed}`;
      expect((await item(listed))?.level, status).toBe("diragukan");
    }
  });

  test("the report tells what its level rests on, with the sender's words the AI quoted", async () => {
    data.says.readings = [JUNK, { ...JUNK, junk: "joke" }];
    const ticket = await sent();
    await look();
    expect((await read(ticket)).evidence).toEqual({
      supports: [],
      against: ["notAReport"],
      missing: BARE,
      said: {
        junk: ["test", "joke"],
        grounds: [],
        addressesReader: false,
        corrections: [],
        unlike: false,
        quotes: [{ about: "junk", text: "tes aja" }],
      },
    });
    // With no answer of the AI, there is nothing it said.
    data.says.readings = [undefined];
    const unread = await sent();
    expect((await read(unread)).evidence).toEqual({
      supports: [],
      against: [],
      missing: ["noReading", ...BARE],
      said: null,
    });
  });
});

describe("reports the AI was never asked about, read from the command line", () => {
  // One run: what it says of itself, and the written words it had the AI read.
  const catchUp = async () => {
    data.questions.length = 0;
    const done = await readUnread(on);
    return { ...done, written: data.read().map((one) => one.words?.written) };
  };
  const inFolder = async (ticket: string) =>
    (await query<{ doubted: boolean }>`select doubted from ticket where ticket_number = ${ticket}`)[0]?.doubted;

  // What the tests before left unread is read first, so each test here counts its own.
  beforeEach(async () => {
    data.says.readings = [CLEAR];
    await readUnread(on);
    Object.assign(data.says, { judgements: [LIKELY], readings: [undefined] });
  });

  test("one whose sender wrote something is read however old, twice where the first reading doubts, and stays in its list", async () => {
    const ticket = await sent();
    const taps = await tapped();
    clock.advance(5 * DAY_MS);
    data.says.readings = [JUNK];
    // The job asks nothing of a report it was never asked about.
    expect(await look()).toEqual([]);
    expect(await catchUp()).toEqual({ asked: 2, stopped: false, written: [["tes aja"], ["tes aja"]] });
    expect(await readings(ticket)).toEqual([
      { model: "recorded", reading: JUNK },
      { model: "recorded", reading: JUNK },
    ]);
    expect(await readings(taps)).toEqual([]);
    expect((await kept(ticket))?.level).toBe("sampah");
    // The folder takes no report sent over a day ago.
    expect(await inFolder(ticket)).toBe(false);
    // Read, it is left as it is.
    expect(await catchUp()).toEqual({ asked: 0, stopped: false, written: [] });
  });

  test("one reading settles it where that reading has no doubt", async () => {
    const ticket = await sent();
    expect((await kept(ticket))?.reasons?.missing).toContain("noReading");
    clock.advance(2 * DAY_MS);
    data.says.readings = [CLEAR];
    expect(await catchUp()).toEqual({ asked: 1, stopped: false, written: [["tes aja"]] });
    expect(await readings(ticket)).toEqual([{ model: "recorded", reading: CLEAR }]);
    expect((await kept(ticket))?.reasons?.missing).not.toContain("noReading");
  });

  test("one sent within the day goes by the folder's rule, as at any look of the job", async () => {
    const ticket = await sent();
    data.says.readings = [JUNK];
    expect((await catchUp()).asked).toBe(2);
    expect(await inFolder(ticket)).toBe(true);
  });

  test("it stops when data-processor does not answer, and goes on at the next run", async () => {
    const ticket = await sent();
    data.says.away = true;
    expect(await catchUp()).toMatchObject({ asked: 0, stopped: true });
    expect(await readings(ticket)).toEqual([]);
    Object.assign(data.says, { away: false, judgements: [LIKELY], readings: [CLEAR] });
    expect(await catchUp()).toMatchObject({ asked: 1, stopped: false });
  });

  test("an asking that gives nothing is left for the next run, and three leave it for good", async () => {
    const ticket = await sent();
    data.says.readings = [null];
    for (const asked of [1, 1, 1, 0]) {
      expect(await catchUp()).toMatchObject({ asked, stopped: false });
      tick();
    }
    expect(await readings(ticket)).toHaveLength(3);
  });

  test("what Sigap turned down is written words only where the report tells no story and is no emergency", async () => {
    const plain = await sent();
    // A story told in the form's own note, and an emergency: each with a line Sigap turned down.
    const told = await started();
    const chronologyReview = () => ({ optionIds: ["add"], values: { note: "air naik terus" } });
    const noted = await sendDraft(told.phone, await wrote(told.phone, told.draft), VILLAGE, {
      tick,
      overrides: { ...NOBODY, chronologyReview },
    });
    const urgent = await started(true);
    const emergency = await sendDraft(urgent.phone, await wrote(urgent.phone, urgent.draft), VILLAGE, {
      tick,
      overrides: NOBODY,
    });
    // The rule in the database agrees with the one the words are read by.
    const written = async (ticket: string) => {
      const { draftId, told: story } = await backedReport(on.db, ticket);
      return (await reporterLines(on.db, draftId, story)).written;
    };
    // Where the note tells the story, its words are read and the line turned down is not.
    expect([await written(plain), await written(noted), await written(emergency)]).toEqual([
      ["tes aja"],
      ["air naik terus"],
      [],
    ]);
    data.says.readings = [CLEAR, CLEAR];
    expect(await catchUp()).toEqual({ asked: 2, stopped: false, written: [["tes aja"], ["air naik terus"]] });
    expect(await readings(emergency)).toEqual([]);
  });
});

test("migration 0024 tells the reports whose sender typed nothing by the rule the backing job reads by", async () => {
  const typed = await sent();
  const taps = await tapped();
  const told = await started();
  const chronologyReview = () => ({ optionIds: ["add"], values: { note: "air naik terus" } });
  const noted = await sendDraft(told.phone, await wrote(told.phone, told.draft), VILLAGE, {
    tick,
    overrides: { ...NOBODY, chronologyReview },
  });
  const reports = [typed, taps, noted];
  for (const ticket of reports)
    await query`update ticket set level_reasons = ${{ supports: [], against: [], missing: ["noReading", ...BARE] }}
      where ticket_number = ${ticket}`;
  const migration = readFileSync(new URL("../../../db/migrations/0024_level_no_words.sql", import.meta.url), "utf8");
  await run(testDatabase(), { text: migration, values: [] });
  for (const ticket of reports) {
    const typedSome = (await backedReport(on.db, ticket)).wrote;
    expect((await kept(ticket))?.reasons?.missing, ticket).toEqual([typedSome ? "noReading" : "noWords", ...BARE]);
  }
  expect((await Promise.all(reports.map((one) => backedReport(on.db, one)))).map((one) => one.wrote)).toEqual([
    true,
    false,
    true,
  ]);
});
