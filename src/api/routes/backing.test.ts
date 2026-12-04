import { beforeEach, describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import { backingOfReport } from "../../adapters/postgres/backing";
import { lastSeq, signalByKey } from "../../adapters/postgres/signals";
import { deskReportSchema, deskSourcesSchema, deskSummarySchema } from "../../contract/desk";
import type { DraftBody } from "../../contract/draft";
import type { Backing, BackingState } from "../../domain/backing";
import { PRIVACY } from "../../domain/privacy";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../../domain/time";
import type { FeedSignal, SignalFeed, SignalPort } from "../../ports/signals";
import { runBacking } from "../../services/backing";
import { syncSignals } from "../../services/signals";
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

const feed = (over: Partial<SignalFeed> = {}): SignalFeed => ({
  sources: [
    {
      name: "quakes",
      credit: "BMKG, USGS",
      maxAgeMinutes: 30,
      asOf: at(0).toISOString(),
      okSince: at(-DAY_MS).toISOString(),
    },
  ],
  signals: [],
  more: false,
  last: 99,
  ...over,
});
const fed = (seq: number, over: Partial<FeedSignal> = {}): FeedSignal => ({
  seq,
  source: "quakes",
  key: `q${seq}`,
  kind: "quake",
  startsAt: at(0).toISOString(),
  endsAt: null,
  lat: 5,
  lon: 97,
  areas: [],
  value: { magnitude: 5, depthKm: 10, place: "Laut", felt: null, tsunami: null },
  version: 1,
  ...over,
});

describe("the copy of outside data", () => {
  test("takes every page, from where it left off, and a change in place of what was there", async () => {
    pages = [feed({ signals: [fed(1), fed(2)], more: true }), feed({ signals: [fed(3)] })];
    await syncSignals(bindings);
    expect(asked.map(([seq]) => seq)).toEqual([0, 2]);
    expect(asked[0]?.[1]).toEqual(at(-10 * DAY_MS));
    expect(await lastSeq(testDatabase())).toBe(3);
    pages = [
      feed({ signals: [fed(4, { key: "q1", version: 2, areas: ["11.08"], endsAt: at(HOUR_MS).toISOString() })] }),
    ];
    await syncSignals(bindings);
    expect(asked.at(-1)?.[0]).toBe(3);
    expect(await signalByKey(testDatabase(), "quakes", "q1")).toMatchObject({
      version: 2,
      areas: ["11.08"],
      endsAtMs: at(HOUR_MS).getTime(),
      point: { lat: 5, lon: 97 },
    });
    expect(await query`select 1 from signal`).toHaveLength(3);
    expect(await signalByKey(testDatabase(), "emsc", "q1")).toBeNull();
  });

  test("starts over when the line it copies was made anew", async () => {
    pages = [feed({ signals: [fed(5), fed(6)], last: 6 })];
    await syncSignals(bindings);
    pages = [feed({ last: 2 }), feed({ signals: [fed(1), fed(2)], last: 2 })];
    await syncSignals(bindings);
    expect(asked.map(([seq]) => seq)).toEqual([0, 6, 0]);
    expect(await query`select key from signal order by key`).toEqual([{ key: "q1" }, { key: "q2" }]);
  });

  test("goes on past a kind respon does not know yet", async () => {
    pages = [feed({ signals: [fed(7, { kind: "tideGauge" })] })];
    await syncSignals(bindings);
    expect(await lastSeq(testDatabase())).toBe(7);
  });

  test("with none named nothing is asked, and with no answer what came before stays", async () => {
    await syncSignals(testBindings({}, { clock, signals }).bindings);
    expect(asked).toEqual([]);
    pages = [feed({ signals: [fed(1)] }), null];
    await syncSignals(bindings);
    await syncSignals(bindings);
    expect(await query`select 1 from signal`).toHaveLength(1);
  });

  test("clears what was over long ago", async () => {
    pages = [
      feed({
        signals: [
          fed(1, { startsAt: at(-10 * DAY_MS - 1).toISOString() }),
          fed(2, { startsAt: at(-11 * DAY_MS).toISOString(), endsAt: at(-9 * DAY_MS).toISOString() }),
        ],
      }),
    ];
    await syncSignals(bindings);
    expect(await query`select key from signal`).toEqual([{ key: "q2" }]);
  });

  test("a source that says it is stale is not well, whatever data-processor says of it", async () => {
    const okSince = async () =>
      (await query<{ ok_since: string | null }>`select ok_since from signal_source where name = 'quakes'`)[0]?.ok_since;
    const source = feed().sources[0] as SignalFeed["sources"][number];
    pages = [feed()];
    await syncSignals(bindings);
    expect(await okSince()).toBe(at(-DAY_MS).toISOString());
    for (const asOf of [at(-30 * MINUTE_MS - 1).toISOString(), null]) {
      pages = [feed({ sources: [{ ...source, asOf }] })];
      await syncSignals(bindings);
      expect(await okSince()).toBeNull();
    }
    pages = [feed({ sources: [{ ...source, asOf: at(-30 * MINUTE_MS).toISOString() }] })];
    await syncSignals(bindings);
    expect(await okSince()).toBe(at(-DAY_MS).toISOString());
  });

  test("Pusdalops sees what stopped, and when data-processor itself is away; nobody else does", async () => {
    const asked = async (path: string, index = 2, bindings_ = bindings) => {
      const phone = browser((request) =>
        api.app.fetch(request, { ...bindings_, db: testDatabase() } satisfies ApiBindings),
      );
      phone.cookies.set("seeded_session", (SEEDED_SESSIONS[index] as { token: string }).token);
      return phone.call("GET", path);
    };
    const stopped = async (...as: [index?: number, bindings_?: typeof bindings]) =>
      deskSummarySchema.parse((await asked("/desk/summary", ...as)).json).sourcesStopped;
    const told = async () => {
      const { account, ...rest } = deskSourcesSchema.parse((await asked("/desk/sources")).json);
      expect(account.label).not.toBe("");
      return rest;
    };
    const wib = (ms: number) => ({ utc: at(ms).toISOString(), zone: "WIB" });
    await query`delete from signal_source`;
    expect([await stopped(), await told()]).toEqual([0, { away: null, sources: [] }]);
    const source = feed().sources[0] as SignalFeed["sources"][number];
    const asOf = at(-31 * MINUTE_MS).toISOString();
    pages = [
      feed({ sources: [source, { ...source, name: "rivers", asOf }, { ...source, name: "tides", asOf: null }] }),
    ];
    await syncSignals(bindings);
    const { credit } = source;
    const quakes = { name: "quakes", credit, asOf: wib(Date.parse(String(source.asOf)) - at(0).getTime()) };
    const rivers = { name: "rivers", credit, asOf: wib(-31 * MINUTE_MS), well: false };
    const tides = { name: "tides", credit, asOf: null, well: false };
    expect(await stopped()).toBe(2);
    expect(await told()).toEqual({ away: null, sources: [rivers, tides, { ...quakes, well: true }] });
    // A BPBD's desk, and one with no data-processor at all.
    expect([await stopped(3), (await asked("/desk/sources", 3)).status]).toEqual([null, 403]);
    expect(await stopped(2, testBindings({}, { clock, signals }).bindings)).toBeNull();
    const heard = wib(0);
    clock.advance(10 * MINUTE_MS);
    expect((await told()).away).toBeNull();
    clock.advance(1);
    const last = { ...quakes, well: false };
    expect(await told()).toEqual({ away: heard, sources: [last, rivers, tides] });
    expect(await stopped()).toBe(3);
  });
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

describe("what stands behind a report", () => {
  const item = (over: Partial<Backing["items"][number]> = {}): Backing["items"][number] => ({
    strength: "danger",
    source: "warnings",
    credit: "BMKG",
    key: "w1",
    kind: "warning",
    startsAtMs: clock.now(),
    endsAtMs: clock.now() + HOUR_MS,
    km: null,
    more: 0,
    value: { event: "Hujan Lebat dan Petir", severity: "Moderate" },
    ...over,
  });

  test("is asked within a minute of its sending, again every quarter hour, for three days", async () => {
    const ticket = await sent("flood");
    expect((await read(ticket)).backing).toBeNull();
    data.questions.length = 0;
    await runBacking(bindings);
    expect((await read(ticket)).backing).toEqual({
      state: "none",
      checkedAt: { utc: at(0).toISOString(), zone: "WIB" },
      otherPhones: false,
      freshPhoto: false,
      items: [],
      asked: ["BMKG", "Centurisk97"],
      silent: [],
    });
    data.says.state = "danger";
    data.says.items = [item()];
    clock.advance(15 * MINUTE_MS);
    await runBacking(bindings);
    expect((await read(ticket)).backing?.state).toBe("none");
    clock.advance(1);
    await runBacking(bindings);
    expect((await read(ticket)).backing).toMatchObject({
      state: "danger",
      items: [
        {
          strength: "danger",
          kind: "warning",
          credit: "BMKG",
          until: { zone: "WIB" },
          km: null,
          more: 0,
          value: { event: "Hujan Lebat dan Petir", severity: "Moderate" },
        },
      ],
    });
    const checked = (await read(ticket)).backing?.checkedAt;
    clock.advance(3 * DAY_MS);
    await runBacking(bindings);
    expect((await read(ticket)).backing?.checkedAt).toEqual(checked);
  });

  test("is asked by its kind, place and time, with what respon knows of it, and nothing of who sent it", async () => {
    data.says.judgements = [{ plausible: "likely", concerns: [] }];
    const ticket = await sent("flood");
    data.questions.length = 0;
    await runBacking(bindings);
    const here = await centre();
    const { sentAt, triage } = await read(ticket);
    const [only] = data.questions.filter((one) => one.district === DISTRICT);
    expect(only).toEqual({
      hazard: "flood",
      subtype: "riverOverflow",
      district: DISTRICT,
      point: here,
      told: { from: expect.any(String), to: sentAt.utc },
      sent: sentAt.utc,
      base: triage.score,
      words: null,
    });
  });

  test("raises how sure the report is, and takes it back when it is gone; the desk reads why", async () => {
    const ticket = await sent("flood");
    const score = async () => (await read(ticket)).triage;
    const { score: first } = await score();
    expect((await score()).reasons).not.toContain("dataDanger");
    const later = async (state: BackingState) => {
      data.says.state = state;
      clock.advance(16 * MINUTE_MS);
      await runBacking(bindings);
      return score();
    };
    expect(await later("danger")).toMatchObject({ score: first + 5, tier: "sedang" });
    expect((await score()).reasons).toContain("dataDanger");
    const seen = await later("data");
    expect(seen.score).toBe(first + 15);
    expect(seen.reasons).toContain("dataSeen");
    expect(seen.reasons).not.toContain("dataDanger");
    expect(await later("none")).toMatchObject({ score: first });
    expect((await score()).reasons).not.toContain("dataSeen");
  });

  test("never takes a life at risk off what it is, nor what news told meanwhile", async () => {
    const ticket = await sent("flood");
    await query`update ticket set triage_tier = 'darurat', triage_reasons = '["lifeAtRisk", "searched"]'
      where ticket_number = ${ticket}`;
    data.says.state = "data";
    await runBacking(bindings);
    expect((await read(ticket)).triage).toMatchObject({
      tier: "darurat",
      reasons: ["lifeAtRisk", "searched", "dataSeen"],
    });
    // News comes between the question and the answer.
    data.says.state = "none";
    clock.advance(16 * MINUTE_MS);
    const { check } = data.port;
    const late = vi.spyOn(signals, "check").mockImplementation(async (question) => {
      await query`update ticket set triage_reasons = '["lifeAtRisk", "lifeHeard"]' where ticket_number = ${ticket}`;
      return check(question);
    });
    await runBacking(bindings);
    late.mockRestore();
    expect((await read(ticket)).triage.reasons).toEqual(["lifeAtRisk", "lifeHeard"]);
  });

  test("while data-processor is silent what was known stays, and the rest is not asked", async () => {
    const ticket = await sent("flood");
    data.says.state = "danger";
    await runBacking(bindings);
    const before = (await read(ticket)).backing;
    await sent("flood");
    data.says.away = true;
    clock.advance(16 * MINUTE_MS);
    data.questions.length = 0;
    await runBacking(bindings);
    expect(data.questions).toHaveLength(1);
    expect((await read(ticket)).backing).toEqual(before);
  });

  test("another phone telling the same is kept beside it, and a source away is named", async () => {
    const ticket = await sent("flood");
    const other = await sent("flood");
    await query`update report set district_code = ${DISTRICT} where ticket_number in (${ticket}, ${other})`;
    Object.assign(data.says, { state: "unchecked", silent: ["Centurisk97"] });
    await runBacking(bindings);
    expect((await read(ticket)).backing).toMatchObject({
      state: "unchecked",
      otherPhones: true,
      silent: ["Centurisk97"],
    });
    const [row] = await query<{ id: string }>`select id from report where ticket_number = ${ticket}`;
    expect((await backingOfReport(testDatabase(), (row as { id: string }).id))?.result).toMatchObject({
      group: "B",
      people: { otherPhones: true, freshPhoto: false },
    });
  });

  test("each thing found is shown as it was told, with how far and how many more", async () => {
    const ticket = await sent("forestFire");
    data.says.state = "data";
    data.says.items = [
      item({ strength: "data", kind: "hotspot", credit: "NASA FIRMS", endsAtMs: null, km: 1.1, more: 3, value: {} }),
      item({ kind: "record", credit: "Pusdalops BNPB", value: { hazard: "forestFire", label: "Karhutla" } }),
    ];
    await runBacking(bindings);
    expect((await read(ticket)).backing?.items).toMatchObject([
      { strength: "data", kind: "hotspot", credit: "NASA FIRMS", until: null, km: 1.1, more: 3 },
      { strength: "danger", kind: "record", credit: "Pusdalops BNPB", value: { label: "Karhutla" } },
    ]);
  });

  // A second version of the report that says something else of a field.
  const tell = async (ticket: string, change: object) => query`
    insert into report_version select v.report_id, 2, v.fields || ${change}, v.reporter_name, v.reporter_number,
        v.reporter_role, v.officer_regency, v.officer_position, v.privacy_version, v.consent_agreed_at,
        v.complete_percent, v.created_at
      from report_version v join report r on r.id = v.report_id where r.ticket_number = ${ticket}`;

  test("what happened over 30 days ago, or is of a kind its reporter did not know, is asked as that", async () => {
    const ticket = await sent("flood");
    await tell(ticket, {
      eventTime: { state: "value", value: { kind: "olderThan30Days" }, origin: "tappedOption" },
      hazardSubtype: { state: "confirmedUnknown", origin: "tappedOption" },
    });
    data.questions.length = 0;
    await runBacking(bindings);
    expect(data.questions.find((one) => one.district === DISTRICT)).toMatchObject({ told: null, subtype: "unknown" });
    expect((await read(ticket)).backing?.state).toBe("unseeable");
  });
});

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
    expect(line).toMatchObject({ textMasked: expect.stringMatching(/^Magnitudo 4,4, .* WIB, 22 km dari sini$/) });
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
