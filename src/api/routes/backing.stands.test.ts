import { beforeEach, describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import { backingOfReport } from "../../adapters/postgres/backing";
import { deskReportSchema } from "../../contract/desk";
import type { Backing, BackingState } from "../../domain/backing";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../../domain/time";
import type { Database } from "../../platform/database";
import type { SignalFeed, SignalPort } from "../../ports/signals";
import { runBacking } from "../../services/backing";
import { browser, freshNumber, manualClock, overtaken, query, testBindings, testDatabase } from "../../testing/api";
import { fakeDataProcessor } from "../../testing/dataProcessor";
import { healthySources } from "../../testing/signals";
import { sendDraft, startDraft } from "../../testing/walk";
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

  test("one report data-processor never answers for holds up none of the rest, and is asked again each quarter hour", async () => {
    const refused = await sent("flood");
    await query`update report set district_code = '11.08.99' where ticket_number = ${refused}`;
    const { check } = data.port;
    const refusing = vi.spyOn(signals, "check").mockImplementation(async (question) => {
      const answer = await check(question);
      return question.district === "11.08.99" ? null : answer;
    });
    const asks = async () => {
      data.questions.length = 0;
      await runBacking(bindings);
      return data.questions.filter((one) => one.district === "11.08.99").length;
    };
    clock.advance(MINUTE_MS);
    const after = await sent("flood");
    // It may have been away for a moment, so it is asked once more at the next look.
    expect(await asks()).toBe(1);
    expect((await read(after)).backing).not.toBeNull();
    clock.advance(MINUTE_MS);
    expect(await asks()).toBe(1);
    clock.advance(MINUTE_MS);
    expect(await asks()).toBe(0);
    clock.advance(14 * MINUTE_MS);
    expect(await asks()).toBe(1);
    refusing.mockRestore();
    clock.advance(MINUTE_MS);
    expect(await asks()).toBe(1);
    expect((await read(refused)).backing).not.toBeNull();
    clock.advance(16 * MINUTE_MS);
    expect(await asks()).toBe(1);
  });

  test("while data-processor is silent what was known stays, and the rest is not asked", async () => {
    const ticket = await sent("flood");
    data.says.state = "danger";
    await runBacking(bindings);
    const before = (await read(ticket)).backing;
    expect(before?.state).toBe("danger");
    for (let more = 0; more < 3; more++) await sent("flood");
    data.says.away = true;
    clock.advance(16 * MINUTE_MS);
    data.questions.length = 0;
    await runBacking(bindings);
    expect(data.questions).toHaveLength(3);
    // Who else told of it, respon knows by itself.
    expect((await read(ticket)).backing).toEqual({ ...before, otherPhones: true });
  });

  test("while it is silent the reports take turns, so each gets its look however many wait", async () => {
    const tickets = [await sent("flood"), await sent("flood"), await sent("flood")];
    // Two hundred more were sent between the first and the others, which is all one look takes.
    const [first] = await query<{ at: string }>`select sent_at as at from report where ticket_number = ${tickets[0]}`;
    await query`with made as (select 'LA-000000-' || (100 + n) as id, r.*, ${first?.at}::timestamptz + n * interval '1 millisecond' as at
        from generate_series(1, 200) n, (select id as like_id, village_code, regency_code, province_code from report
          where ticket_number = ${tickets[0]}) r),
      drafts as (insert into report_draft (id, owner_slot, state, created_at, last_acted_at, ended_at)
        select id, id, 'sent', at, at, at from made),
      reports as (insert into report (id, ticket_number, draft_id, number_key, owner_slot, number_unverified, hazard_type,
          village_code, district_code, regency_code, province_code, sent_at)
        select id, id, id, id, id, true, 'flood', village_code, ${GONE}, regency_code, province_code, at from made),
      versions as (insert into report_version (report_id, version, fields, reporter_name, reporter_number, reporter_role,
          privacy_version, consent_agreed_at, complete_percent, created_at)
        select m.id, 1, v.fields, v.reporter_name, v.reporter_number, v.reporter_role, v.privacy_version, m.at, 50, m.at
        from made m join report_version v on v.report_id = m.like_id)
      insert into ticket (ticket_number, report_id, status, updated_at, assigned_area, level, level_reasons, level_order)
      select id, id, 'new', at, regency_code, 'sampah', '{}', 2 from made`;
    // Marked, so a look at one is seen by the level it puts back.
    await query`update ticket set level = 'sampah' where ticket_number in (${tickets[0]}, ${tickets[1]}, ${tickets[2]})`;
    const waiting = async () =>
      (await query<{ n: number }>`select count(*)::int as n from ticket where level = 'sampah'`)[0]?.n;
    data.says.away = true;
    expect(await waiting()).toBe(203);
    await runBacking(bindings);
    expect(await waiting()).toBe(3);
    await runBacking(bindings);
    expect(await waiting()).toBe(0);
    // Past the newest they begin again.
    await query`update ticket set level = 'sampah' where ticket_number = 'LA-000000-101'`;
    await runBacking(bindings);
    expect(await waiting()).toBe(0);
  });

  test("one that others keep writing to is left for the next look, and holds up none of the rest", async () => {
    const [first, second] = [await sent("flood"), await sent("flood")];
    const [{ id: crowded }] = (await query`select id from report where ticket_number = ${first}`) as [{ id: string }];
    const db = testDatabase();
    const busy: Database = {
      query: (text, values) => db.query(text, values),
      batch: async (queries) => {
        if (queries.some((one) => one.values.includes(crowded))) throw overtaken();
        return db.batch(queries);
      },
    };
    await runBacking({ ...bindings, db: busy });
    expect((await read(first)).backing).toBeNull();
    expect((await read(second)).backing).not.toBeNull();
    // Anything else wrong still fails the run.
    await expect(
      runBacking({ ...bindings, db: { ...busy, batch: () => Promise.reject(new Error("broken")) } }),
    ).rejects.toThrow("broken");
    await runBacking(bindings);
    expect((await read(first)).backing).not.toBeNull();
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
