import { beforeEach, describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import { deskReportSchema } from "../../contract/desk";
import type { DraftBody } from "../../contract/draft";
import { PRIVACY } from "../../domain/privacy";
import { DAY_MS, MINUTE_MS } from "../../domain/time";
import type { SignalFeed, SignalPort } from "../../ports/signals";
import { runBacking } from "../../services/backing";
import { browser, freshNumber, manualClock, query, testBindings, testDatabase } from "../../testing/api";
import { fakeDataProcessor } from "../../testing/dataProcessor";
import { healthySources, putSignal } from "../../testing/signals";
import { sendDraft, startDraft, turn, walkTo } from "../../testing/walk";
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
const at = (ms: number) => new Date(clock.now() + ms);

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

describe("the quake a report tells of", () => {
  const quake = async (key: string, minutes: number, magnitude = 5, source = "quakes") => {
    const here = await centre();
    await putSignal(source, "quake", {
      key,
      startsAt: at(minutes * MINUTE_MS),
      point: { lat: here.lat + 0.2, lon: here.lon },
      value: { magnitude, depthKm: 10, place: "Laut utara Aceh Utara", felt: null, tsunami: null },
    });
  };
  const hourTold = { timeCard: () => ({ optionIds: ["today", "hourUnknown"] }) };
  const tie = (ticket: string, body: Record<string, string>, phone = desk()) =>
    phone.call("POST", `/desk/reports/${ticket}/quake`, body);

  // Walks to the card that asks which quake, if it is asked.
  const asking = async (overrides: Parameters<typeof walkTo>[3]["overrides"] = {}, emergency = false) => {
    const phone = browser(fetchApi);
    const consent = { role: "citizen", name: "Uji Satu", privacyVersion: PRIVACY.version, agree: true, emergency };
    const { draft: started } = await phone.call("POST", "/consent", { ...consent, number: freshNumber().typed });
    const pick = { "choice:hazardType": () => ({ optionIds: ["earthquake"] }), ...NOBODY, ...overrides };
    const isAsked = (draft: DraftBody) =>
      draft.card.kind === "summary" || ("fieldId" in draft.card && draft.card.fieldId === "quake");
    const { draft } = await walkTo(phone, started, VILLAGE, { tick, overrides: pick, stopAt: isAsked });
    return { phone, draft, pick };
  };
  const answered = async (optionIds: string[]) => {
    const { phone, draft, pick } = await asking();
    expect(draft.card).toMatchObject({ fieldId: "quake" });
    const answer = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, { optionIds }));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const ticket = await sendDraft(phone, answer.draft, VILLAGE, { tick, overrides: pick });
    return { ticket, draft: answer.draft };
  };

  test("is asked in the chat, of those felt there in the last day; the pick stays the reporter's", async () => {
    await quake("early", -120, 4.4);
    await quake("late", -10);
    await quake("weak", -5, 1);
    const { draft } = await asking();
    expect(draft.card).toMatchObject({
      kind: "choice",
      titleKey: "card.quake.title",
      promptKey: "card.quake.prompt",
      params: { village: "Cot Seumiyong" },
      options: [
        { id: "0", labelKey: "card.quake.option", labelParams: { magnitude: "5,0", zone: "WIB", km: 22 } },
        { id: "1", labelKey: "card.quake.option", labelParams: { magnitude: "4,4", zone: "WIB", km: 22 } },
        { id: "other", labelKey: "card.quake.other" },
        { id: "unsure", labelKey: "card.quake.unsure" },
      ],
    });
    const { ticket, draft: after } = await answered(["1"]);
    // Its own line of the conversation says which.
    const line = after.transcript.findLast((one) => one.speaker === "reporter");
    expect(line).toMatchObject({
      textMasked: expect.stringMatching(/^Magnitudo 4,4, \d+ \p{L}+ \d{4} pukul \d{2}\.\d{2} WIB, 22 km dari sini$/u),
    });
    expect((await read(ticket)).quake?.tie).toMatchObject({
      madeBy: "reporter",
      sure: true,
      quake: { key: "early", magnitude: 4.4 },
      answer: null,
    });
    // The rule would tie it to the later one: what the reporter picked stays.
    await runBacking(bindings);
    expect((await read(ticket)).quake?.tie?.quake?.key).toBe("early");
  });

  test("another quake, or not sure, is kept as that", async () => {
    await quake("felt", -10);
    for (const answer of ["other", "unsure"] as const) {
      const { ticket } = await answered([answer]);
      expect((await read(ticket)).quake?.tie).toMatchObject({ madeBy: "reporter", sure: false, quake: null, answer });
      await runBacking(bindings);
      expect((await read(ticket)).quake?.tie?.quake).toBeNull();
    }
  });

  test("is asked of nobody when none was felt there, of no other kind, and of no emergency", async () => {
    expect((await asking()).draft.card.kind).toBe("summary");
    await quake("felt", -10);
    expect((await asking({ "choice:hazardType": () => ({ optionIds: ["flood"] }) })).draft.card.kind).toBe("summary");
    expect((await asking({}, true)).draft.card.kind).toBe("summary");
  });

  test("where the place's point is not known none is asked of, felt, or measured", async () => {
    await quake("felt", -10);
    const ticket = await sent("earthquake", hourTold);
    await runBacking(bindings);
    expect((await read(ticket)).quake?.tie?.quake?.km).toBeCloseTo(22.24, 1);
    const [shape] = await query<object>`delete from place_village_shape where code = ${VILLAGE} returning *`;
    try {
      expect((await asking()).draft.card.kind).toBe("summary");
      expect((await read(ticket)).quake).toMatchObject({ tie: { quake: { key: "felt", km: null } }, choices: [] });
      clock.advance(16 * MINUTE_MS);
      await runBacking(bindings);
      expect((await read(ticket)).backing?.state).toBe("none");
      expect(data.questions.at(-1)?.point).toBeNull();
      await sent("flood");
      expect(data.read().at(-1)?.point).toBeNull();
    } finally {
      await query`insert into place_village_shape
        select * from jsonb_populate_record(null::place_village_shape, ${shape as object})`;
    }
  });

  test("a pick that is none of those offered is refused", async () => {
    await quake("felt", -10);
    const { phone, draft } = await asking();
    for (const optionIds of [["1"], ["0", "other"], [], ["-1"]]) {
      tick();
      const answer = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, { optionIds }));
      expect(answer.status, JSON.stringify(optionIds)).toBe(409);
    }
  });

  test("changed to another kind before it is sent, the report is tied to none", async () => {
    await quake("felt", -10);
    const { phone, draft, pick } = await asking();
    const path = `/drafts/${draft.draftId}/turns`;
    const picked = (await phone.call("POST", path, turn(draft, { optionIds: ["0"] }))).draft;
    const { draft: summary } = await walkTo(phone, picked, VILLAGE, { tick, overrides: pick });
    tick();
    const edit = (await phone.call("POST", path, turn(summary, { kind: "editGroup", groupId: "event" }))).draft;
    const flood = { ...pick, "choice:hazardType": () => ({ optionIds: ["flood"] }) };
    const ticket = await sendDraft(phone, edit, VILLAGE, { tick, overrides: flood });
    expect((await read(ticket)).hazardType).toBe("flood");
    expect(
      await query`select 1 from report_quake q join report r on r.id = q.report_id
      where r.ticket_number = ${ticket}`,
    ).toEqual([]);
  });

  test("is found by the rule, and the ones felt there are offered", async () => {
    const ticket = await sent("earthquake", hourTold);
    expect((await read(ticket)).quake).toEqual({ tie: null, choices: [] });
    await quake("felt", -20);
    await quake("weak", -10, 1);
    await runBacking(bindings);
    const { quake: found } = await read(ticket);
    expect(found?.tie).toMatchObject({
      madeBy: "rule",
      // The hour was not told, so it is never sure.
      sure: false,
      quake: {
        source: "quakes",
        key: "felt",
        magnitude: 5,
        place: "Laut utara Aceh Utara",
        km: expect.closeTo(22.24, 1),
      },
      answer: null,
      by: null,
    });
    expect(found?.choices.map((one) => one.key)).toContain("felt");
  });

  test("a later look changes the rule's tie, and none of an officer's", async () => {
    const ticket = await sent("earthquake", hourTold);
    await quake("first", -30);
    await runBacking(bindings);
    await quake("nearer", -1);
    clock.advance(16 * MINUTE_MS);
    await runBacking(bindings);
    expect((await read(ticket)).quake?.tie?.quake?.key).toBe("nearer");
    const tied = await tie(ticket, { source: "quakes", key: "first" });
    expect(tied.status, JSON.stringify(tied.json)).toBe(200);
    expect(deskReportSchema.parse(tied.json).quake?.tie).toMatchObject({
      madeBy: "officer",
      sure: true,
      quake: { key: "first" },
      by: "Pusdalops BNPB, Petugas Uji",
    });
    clock.advance(16 * MINUTE_MS);
    await runBacking(bindings);
    expect((await read(ticket)).quake?.tie?.quake?.key).toBe("first");
    const off = deskReportSchema.parse((await tie(ticket, {})).json);
    expect(off.quake?.tie).toMatchObject({ madeBy: "officer", sure: false, quake: null });
    clock.advance(16 * MINUTE_MS);
    await runBacking(bindings);
    expect((await read(ticket)).quake?.tie?.quake).toBeNull();
    const logged = await query<{ action: string }>`select action from staff_action where ticket_number = ${ticket}`;
    expect(logged.map((one) => one.action)).toEqual(["quake", "quake"]);
  });

  test("only an earthquake report is tied, to a quake the copy holds, by its own desk", async () => {
    const flood = await sent("flood");
    const ticket = await sent("earthquake", hourTold);
    await quake("felt", -20);
    expect((await read(flood)).quake).toBeNull();
    expect((await tie(flood, { source: "quakes", key: "felt" })).status).toBe(409);
    expect((await tie(ticket, { source: "quakes", key: "gone" })).status).toBe(409);
    await putSignal("volcanoes", "eruption", { key: "up", startsAt: at(0) });
    expect((await tie(ticket, { source: "volcanoes", key: "up" })).status).toBe(409);
    // The BPBD of province 12 does not see it.
    expect((await tie(ticket, { source: "quakes", key: "felt" }, signedIn(4))).status).toBe(404);
    expect((await read(ticket)).quake?.tie).toBeNull();
  });
});
