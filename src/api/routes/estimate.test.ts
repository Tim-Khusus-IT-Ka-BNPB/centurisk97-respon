import { beforeEach, describe, expect, test, vi } from "vitest";
import { backedReport } from "../../adapters/postgres/backing";
import { reporterLines } from "../../adapters/postgres/triage";
import { PRIVACY } from "../../domain/privacy";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../../domain/time";
import type { EstimateAnswer, ReportQuestion } from "../../ports/signals";
import { runEstimates } from "../../services/estimating";
import { runSweep } from "../../services/sweep";
import { browser, freshNumber, query, testBindings, testBucket, testDatabase } from "../../testing/api";
import {
  addNews,
  CLEAR,
  clock,
  data,
  decide,
  desk,
  districtOf,
  emptyFolder,
  fetchWith,
  inFolder,
  on,
  read,
  reportFrom,
  run,
  said,
  VILLAGE,
  WORDS,
  wrote,
} from "../../testing/doubt";

vi.setConfig({ testTimeout: 120_000 });

const QUARTER = 15 * MINUTE_MS;
const SURE: EstimateAnswer["estimate"] = {
  guideline: 1,
  model: "recorded",
  percent: 88,
  reason: "Hujan sangat lebat tercatat di kabupaten ini pada hari yang sama.",
};
const UNSURE: EstimateAnswer["estimate"] = { ...SURE, percent: 3, reason: null };
const NOTHING_SHOWN: EstimateAnswer["shown"] = { quake: null, rainForecast: null, lightning: null, history: null };

// Each test starts with nothing due: the reports of the one before were sent over a month ago.
beforeEach(async () => {
  await emptyFolder();
  clock.advance(31 * DAY_MS);
  Object.assign(data.says, { readings: [CLEAR], estimates: [SURE], shown: NOTHING_SHOWN, refused: [] });
  data.estimated.length = 0;
});

// The job's next run, and the reports it asked an estimate of.
const look = async (later = 0) => {
  clock.advance(later);
  data.estimated.length = 0;
  await run();
  await runEstimates(on);
  return data.estimated.map((one) => one.district);
};
const kept = async (ticket: string) =>
  query<{ percent: number | null; model: string | null; guideline: number | null; reason: string | null }>`
    select e.percent, e.model, e.guideline, e.reason from report_estimate e join report r on r.id = e.report_id
    where r.ticket_number = ${ticket} order by e.id`;
const NOTHING = { percent: null, model: null, guideline: null, reason: null };
const setStatus = (ticket: string, status: string) =>
  query`update ticket set status = ${status} where ticket_number = ${ticket}`;

describe("what the SI is asked of a report", () => {
  test("nothing while it is sent: the job asks, and the desk shows the answer from then on", async () => {
    data.questions.length = 0;
    const { ticket } = await reportFrom();
    expect(data.questions).toHaveLength(1);
    expect(data.estimated).toEqual([]);
    expect((await read(ticket)).estimate).toBeNull();
    const quake = { magnitude: 5.4, km: 61.5, shaking: "weak", credit: "BMKG" } as const;
    const atMs = Date.UTC(2026, 11, 21, 3, 4, 5);
    data.says.shown = {
      quake: { ...quake, atMs },
      rainForecast: { day: "2026-12-21", mm: 92.5, credit: "Open-Meteo" },
      lightning: null,
      history: { month: 12, inMonth: 14, inAll: 60, fromYear: 2011, toYear: 2026, credit: "Pusdalops BNPB" },
    };
    expect(await look(MINUTE_MS)).toEqual([districtOf(ticket)]);
    expect((await read(ticket)).estimate).toEqual({
      percent: 88,
      reason: SURE.reason,
      at: { utc: new Date(clock.now()).toISOString(), zone: "WIB" },
      renewed: true,
      // The quake's moment as the desk writes every other.
      shown: { ...data.says.shown, quake: { ...quake, at: { utc: "2026-12-21T03:04:05.000Z", zone: "WIB" } } },
    });
    expect(await kept(ticket)).toEqual([SURE]);
  });

  test("what its sender tapped and wrote, and what respon knows beside it; never who sent it", async () => {
    data.questions.length = 0;
    const { ticket } = await reportFrom();
    const [checked] = data.questions as [ReportQuestion];
    // The labels of the buttons they tapped are in the check's question, and no words of theirs.
    const { words: lines, ...told } = checked.words as NonNullable<ReportQuestion["words"]>;
    expect(lines.length).toBeGreaterThan(1);
    // Another phone tells the same there, a photo was taken at the place, and its sender was right before.
    const other = await reportFrom();
    await query`update report set district_code = ${districtOf(ticket)} where ticket_number = ${other.ticket}`;
    await setStatus(other.ticket, "closed");
    await query`insert into draft_photo (id, draft_id, store_key, bytes, lat, lon, badge, far, taken_at, time_source,
        received_at)
      select ${crypto.randomUUID()}, r.draft_id, ${`photos/${ticket}.jpg`}, 10, s.centre_lat, s.centre_lon, 'photoData',
        false, r.sent_at, 'photoData', r.sent_at
      from report r join place_snapshot p on p.active
      join place_village_shape s on s.snapshot_id = p.id and s.code = ${VILLAGE} where r.ticket_number = ${ticket}`;
    await query`update ticket set triage_reasons = '["gps", "handledBefore"]' where ticket_number = ${ticket}`;
    await look();
    const { sentAt } = await read(ticket);
    const asked = data.estimated.find((one) => one.sent === sentAt.utc);
    expect(asked).toEqual({
      hazard: "flood",
      district: districtOf(ticket),
      point: checked.point,
      told: checked.told,
      sent: sentAt.utc,
      report: { ...told, written: ["tes aja"] },
      behind: { otherSenders: 1, photoAtPlace: true, place: "gps", past: "handled" },
    });
    const [sender] = await query<{ name: string; number: string }>`
      select v.reporter_name as name, v.reporter_number as number from report_version v
      join report r on r.id = v.report_id where r.ticket_number = ${ticket}`;
    const text = JSON.stringify(asked);
    for (const one of [sender?.name, sender?.number.slice(3), ticket, "photos/"]) expect(text).not.toContain(one);
  });

  test("one raised by one tap has no words, and is asked about all the same", async () => {
    const phone = browser(fetchWith());
    const consent = { role: "citizen", name: "Uji Satu", privacyVersion: PRIVACY.version, agree: true };
    await phone.call("POST", "/consent", { ...consent, number: freshNumber().typed });
    const tap = await phone.call("POST", "/emergencies", { lat: 5.14705, lon: 97.0482, accuracyM: 12 });
    expect(tap.status, JSON.stringify(tap.json)).toBe(201);
    expect(await look()).toHaveLength(1);
    expect(data.estimated[0]).toMatchObject({
      report: { written: [] },
      behind: { otherSenders: 0, photoAtPlace: false, place: "gps", past: "none" },
    });
    const { ticketNumber } = tap.json as { ticketNumber: string };
    expect((await read(ticketNumber)).estimate?.percent).toBe(88);
  });

  test("nothing where no data-processor is named", async () => {
    await reportFrom();
    await runEstimates(testBindings({}, { clock, signals: data.port }).bindings);
    expect(data.estimated).toEqual([]);
  });
});

describe("the first estimate of a report", () => {
  test("is asked for within thirty days of its sending, whatever came of the report since", async () => {
    const { ticket } = await reportFrom();
    await setStatus(ticket, "closed");
    expect(await look(30 * DAY_MS - 1)).toEqual([districtOf(ticket)]);
    // It has one now, and is too old for another.
    expect(await look(QUARTER)).toEqual([]);
    const { ticket: old } = await reportFrom();
    expect(await look(30 * DAY_MS)).toEqual([]);
    expect(await kept(old)).toEqual([]);
    // Nor is one that got nothing while it was due.
    data.says.estimates = [null];
    const { ticket: tried } = await reportFrom();
    expect(await look()).toEqual([districtOf(tried)]);
    expect(await look(30 * DAY_MS)).toEqual([]);
  });

  test("is asked for three times a quarter of an hour apart when the SI gives none, and of an old report no more", async () => {
    data.says.estimates = [null];
    const { ticket } = await reportFrom();
    expect(await look(4 * DAY_MS)).toHaveLength(1);
    expect(await look(QUARTER - 1)).toEqual([]);
    expect(await look(1)).toHaveLength(1);
    expect(await look(QUARTER)).toHaveLength(1);
    expect(await look(QUARTER)).toEqual([]);
    expect(await look(5 * DAY_MS)).toEqual([]);
    expect(await kept(ticket)).toEqual([NOTHING, NOTHING, NOTHING]);
    expect((await read(ticket)).estimate).toBeNull();
  });

  test("of one under three days old is asked for on and on, at the growing gaps after the third", async () => {
    data.says.estimates = [null];
    const { ticket } = await reportFrom();
    const asked: number[] = [];
    const quarters = 4 * 24 * 4;
    for (let quarter = 0; quarter < quarters; quarter += 1)
      if ((await look(quarter === 0 ? 0 : QUARTER)).length > 0) asked.push(quarter / 4);
    // Each comes once as much time went by as had before the last one, an hour at least; the next would be on the
    // fourth day.
    expect(asked).toEqual([0, 0.25, 0.5, 1.5, 3, 6, 12, 24, 48]);
    expect(await kept(ticket)).toHaveLength(asked.length);
    expect((await read(ticket)).estimate).toBeNull();
    // One decided sooner is left at its third.
    const { ticket: closed } = await reportFrom();
    for (const later of [0, QUARTER, QUARTER]) expect(await look(later)).toEqual([districtOf(closed)]);
    await setStatus(closed, "closed");
    expect(await look(DAY_MS)).toEqual([]);
  });

  test("comes after the SI was away for the first hour", async () => {
    data.says.estimates = [null];
    const { ticket } = await reportFrom();
    for (const later of [0, QUARTER, QUARTER, QUARTER, QUARTER]) await look(later);
    expect(await kept(ticket)).toEqual([NOTHING, NOTHING, NOTHING]);
    data.says.estimates = [SURE];
    expect(await look(QUARTER)).toEqual([]);
    expect(await look(QUARTER)).toEqual([districtOf(ticket)]);
    expect((await read(ticket)).estimate?.percent).toBe(88);
  });

  test("is asked for twenty reports in one run, the newest first, and for the rest in the next", async () => {
    const sent: string[] = [];
    for (let n = 0; n < 21; n += 1) sent.push(districtOf((await reportFrom()).ticket));
    expect(await look()).toEqual(sent.slice(1).reverse());
    expect(await look()).toEqual(sent.slice(0, 1));
  });
});

describe("an estimate is asked for again", () => {
  test("once as much time went by as had before it, an hour at least, for three days", async () => {
    await reportFrom();
    expect(await look()).toHaveLength(1);
    let before = 0;
    for (const hours of [1, 2, 4, 8, 16, 32, 64]) {
      expect(await look((hours - before) * HOUR_MS - 1), `before ${hours}`).toEqual([]);
      expect(await look(1), `at ${hours}`).toHaveLength(1);
      before = hours;
    }
  });

  test("until the last moment of the third day, and not after", async () => {
    const { ticket } = await reportFrom();
    await look();
    expect(await look(3 * DAY_MS - 1)).toEqual([districtOf(ticket)]);
    expect((await read(ticket)).estimate?.renewed).toBe(true);
    const { ticket: old } = await reportFrom();
    await look();
    expect(await look(3 * DAY_MS)).toEqual([]);
    // What the SI said last stays, and the desk is told that it is worked out no more.
    expect((await read(old)).estimate).toMatchObject({ percent: 88, renewed: false });
  });

  test("in the folder as anywhere else: for three days", async () => {
    const { ticket } = await inFolder();
    expect(await look()).toEqual([districtOf(ticket)]);
    expect(await look(HOUR_MS)).toEqual([districtOf(ticket)]);
    const { utc } = (await read(ticket)).sentAt;
    const left = Date.parse(utc) + 3 * DAY_MS - clock.now();
    expect(await look(left - 1)).toEqual([districtOf(ticket)]);
    expect((await read(ticket)).estimate).toMatchObject({ percent: 88, renewed: true });
    expect(await look(1)).toEqual([]);
    expect(await query`select doubted from ticket where ticket_number = ${ticket}`).toEqual([{ doubted: true }]);
  });

  test("never once an officer made it a report again, and the desk shows none from then on", async () => {
    const release = async (ticket: string) => {
      const answer = await decide(desk(), ticket, { decision: "real", reason: "news" });
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      return read(ticket);
    };
    const { ticket, phone } = await inFolder();
    await look();
    expect((await read(ticket)).estimate?.percent).toBe(88);
    expect(await release(ticket)).toMatchObject({ confirmed: true, estimate: null });
    // Neither time nor news asks again. What the SI said is kept.
    expect(await look(HOUR_MS)).toEqual([]);
    await addNews(phone, ticket, said(phone, "ada 12 keluarga terdampak"));
    expect(await look(QUARTER)).toEqual([]);
    expect(await kept(ticket)).toEqual([SURE]);
    // Nor is one asked about that has no estimate yet.
    const { ticket: early } = await inFolder();
    expect(await release(early)).toMatchObject({ confirmed: true, estimate: null });
    expect(await look()).toEqual([]);
    expect(await kept(early)).toEqual([]);
  });

  test("when what its level rests on changed, a quarter of an hour after the last one", async () => {
    const { ticket } = await reportFrom();
    await look();
    await query`update ticket set level_reasons = jsonb_set(level_reasons, '{supports}', '["gps"]')
      where ticket_number = ${ticket}`;
    expect(await look(QUARTER - 1)).toEqual([]);
    expect(await look(1)).toEqual([districtOf(ticket)]);
    // Data the job itself found is weighed in the same run, once.
    data.says.state = "danger";
    data.says.estimates = [UNSURE];
    expect(await look(QUARTER + 1)).toEqual([districtOf(ticket)]);
    expect((await read(ticket)).evidence.supports).toEqual(["dataDanger"]);
    expect((await read(ticket)).estimate).toMatchObject({ percent: 3, reason: null });
    expect(await look(QUARTER + 1)).toEqual([]);
  });

  test("when its reporter sent news, a quarter of an hour after the last one, with what the news told", async () => {
    const { ticket, phone } = await reportFrom();
    await look();
    const due = clock.now() + QUARTER;
    const basis = (await read(ticket)).evidence;
    await addNews(phone, ticket, said(phone, "ada 12 keluarga terdampak"));
    expect((await read(ticket)).evidence).toEqual(basis);
    expect(await look(due - 1 - clock.now())).toEqual([]);
    expect(await look(1)).toEqual([districtOf(ticket)]);
    expect(Object.values(data.estimated[0]?.report.values ?? {})).toContain(12);
    expect(await look(QUARTER)).toEqual([]);
  });

  test("not for a check an officer made, whose figures are never told as the reporter's", async () => {
    const { ticket, phone } = await reportFrom();
    await addNews(phone, ticket, said(phone, "ada 12 keluarga terdampak, 3 rumah rusak berat"));
    await look();
    const values = () => data.estimated[0]?.report.values ?? {};
    expect(values()).toMatchObject({ affectedFamilies: 12, housesHeavy: 3 });
    expect(values()).not.toHaveProperty("displacedFamilies");
    await setStatus(ticket, "under_review");
    clock.advance(MINUTE_MS);
    const { revision } = await read(ticket);
    const boxes = { affectedFamilies: "40", displacedFamilies: "7", housesFlooded: "0" };
    const check = { result: "partly", note: "Dicek ke kepala desa", boxes, revision };
    const answer = await desk().call("POST", `/desk/reports/${ticket}/checks`, check);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await look(QUARTER)).toEqual([]);
    expect(await look(HOUR_MS)).toEqual([districtOf(ticket)]);
    expect(values()).toMatchObject({ housesHeavy: 3 });
    for (const field of Object.keys(boxes)) expect(values()).not.toHaveProperty(field);
  });

  test("also when the news came while the SI was asked", async () => {
    const { ticket, phone } = await reportFrom();
    const late = vi.spyOn(on.signals, "estimate").mockImplementationOnce(async (question) => {
      await addNews(phone, ticket, said(phone, "ada 12 keluarga terdampak"));
      return data.port.estimate(question);
    });
    await look();
    late.mockRestore();
    expect(await kept(ticket)).toHaveLength(1);
    expect(await look(QUARTER)).toEqual([districtOf(ticket)]);
  });

  test("not once it is closed or marked not true, and again when it is taken up once more", async () => {
    const { ticket } = await reportFrom();
    await look();
    clock.advance(HOUR_MS);
    for (const status of ["closed", "invalid"]) {
      await setStatus(ticket, status);
      expect(await look(), status).toEqual([]);
      expect((await read(ticket)).estimate, status).toMatchObject({ percent: 88, renewed: false });
    }
    await setStatus(ticket, "under_review");
    expect(await look()).toEqual([districtOf(ticket)]);
  });

  test("at the next time only after an asking that gave nothing, while the desk shows the last one", async () => {
    data.says.estimates = [SURE, null, UNSURE];
    const { ticket } = await reportFrom();
    await look();
    const first = (await read(ticket)).estimate;
    expect(await look(HOUR_MS)).toHaveLength(1);
    expect((await read(ticket)).estimate).toEqual(first);
    expect(await look(QUARTER)).toEqual([]);
    expect(await look(HOUR_MS)).toHaveLength(1);
    expect((await read(ticket)).estimate?.percent).toBe(3);
    expect((await kept(ticket)).map((one) => one.percent)).toEqual([88, null, 3]);
  });
});

test("a report that gets no answer holds up no other, and is asked about again at the next run", async () => {
  const { ticket: first } = await reportFrom();
  const { ticket: second } = await reportFrom();
  data.says.refused = [districtOf(second)];
  expect(await look()).toEqual([districtOf(second), districtOf(first)]);
  expect([await kept(first), await kept(second)]).toEqual([[SURE], []]);
  data.says.refused = [];
  expect(await look()).toEqual([districtOf(second)]);
});

test("the run stops at the third answer that does not come, and keeps nothing", async () => {
  const sent: string[] = [];
  for (let at = 0; at < 4; at += 1) sent.push((await reportFrom()).ticket);
  const newestFirst = sent.map(districtOf).reverse();
  data.says.away = true;
  expect(await look()).toEqual(newestFirst.slice(0, 3));
  for (const ticket of sent) expect(await kept(ticket)).toEqual([]);
  data.says.away = false;
  expect(await look()).toEqual(newestFirst);
});

test("a run counts its misses one by one, whatever was answered between them", async () => {
  const sent: string[] = [];
  for (let at = 0; at < 6; at += 1) sent.push(districtOf((await reportFrom()).ticket));
  const newestFirst = sent.reverse();
  const refused = newestFirst.filter((_, at) => [0, 2, 4].includes(at));
  data.says.refused = refused;
  expect(await look()).toEqual(newestFirst.slice(0, 5));
  data.says.refused = [];
  expect(await look()).toEqual([...refused, ...newestFirst.slice(5)]);
});

describe("what respon tells beside a report", () => {
  // What the next asking of a report tells beside it.
  const behindOf = async (ticket: string) => {
    const { sentAt } = await read(ticket);
    await query`delete from report_estimate e using report r where r.id = e.report_id and r.ticket_number = ${ticket}`;
    await look();
    return data.estimated.find((one) => one.sent === sentAt.utc)?.behind;
  };

  test("counts another phone from a day before the report to a day after, and none beyond", async () => {
    const { ticket } = await reportFrom();
    const other = await reportFrom();
    await query`update report set district_code = ${districtOf(ticket)} where ticket_number = ${other.ticket}`;
    const sentMs = Date.parse((await read(ticket)).sentAt.utc);
    clock.advance(2 * DAY_MS);
    const others = async (ms: number) => {
      await query`update report set sent_at = ${new Date(sentMs + ms)} where ticket_number = ${other.ticket}`;
      return (await behindOf(ticket))?.otherSenders;
    };
    expect([await others(1 - DAY_MS), await others(DAY_MS)]).toEqual([1, 1]);
    expect([await others(-DAY_MS), await others(DAY_MS + 1)]).toEqual([0, 0]);
  });

  test("is nothing of one sent under a privacy text that did not name it", async () => {
    const { ticket } = await reportFrom();
    // Its newest version, under another text; no version is ever changed.
    const agreedTo = (version: number) => query`
      insert into report_version (report_id, version, fields, reporter_name, reporter_number, reporter_role,
        officer_regency, officer_position, privacy_version, consent_agreed_at, complete_percent, created_at)
      select v.report_id, v.version + 1, v.fields, v.reporter_name, v.reporter_number, v.reporter_role,
        v.officer_regency, v.officer_position, ${version}, v.consent_agreed_at, v.complete_percent, v.created_at
      from report_version v join report r on r.id = v.report_id
      where r.ticket_number = ${ticket} order by v.version desc limit 1`;
    const told = { otherSenders: 0, photoAtPlace: false, place: "searched", past: "none" };
    expect(PRIVACY.version).toBeGreaterThanOrEqual(9);
    expect(await behindOf(ticket)).toEqual(told);
    await agreedTo(8);
    expect(await behindOf(ticket)).toBeNull();
    expect(data.estimated[0]?.report.written).toEqual([WORDS]);
    await agreedTo(9);
    expect(await behindOf(ticket)).toEqual(told);
  });
});

test("the lines of its news come after the report's own, in the order they were written, and to this asking alone", async () => {
  const { ticket, phone } = await reportFrom();
  const { draftId, told, reportId } = await backedReport(on.db, ticket);
  const own = await reporterLines(on.db, draftId, told);
  expect(own.written).toEqual([WORDS]);
  const [first, second] = ["ada 12 keluarga terdampak", "ada 3 rumah rusak berat"] as const;
  // Of news, what Sigap turned down is no word of the report.
  await addNews(phone, ticket, async (draft) => said(phone, first)(await wrote(phone, draft, "hore libur")));
  clock.advance(HOUR_MS);
  await addNews(phone, ticket, said(phone, second));
  // News that was not sent yet is not told.
  const started = await phone.call("POST", `/reports/${ticket}/follow-ups`);
  const { draftId: open } = started.json as { draftId: string };
  await said(phone, "ada 5 jembatan putus")((await phone.call("GET", `/drafts/${open}`)).draft);
  await look();
  expect(data.estimated.map((one) => one.report.written)).toEqual([[WORDS, first, second]]);
  // The moment decides the order, not the draft a line stands in.
  await query`update draft_message m set created_at = m.created_at - interval '2 hours'
    where m.draft_id in (select n.draft_id from draft_message n where n.text_masked = ${second})`;
  await look(2 * HOUR_MS);
  expect(data.estimated.map((one) => one.report.written)).toEqual([[WORDS, second, first]]);
  // Whoever asks for the report's own lines gets those, as before; with the news, its taps come too.
  expect(await reporterLines(on.db, draftId, told)).toEqual(own);
  const all = await reporterLines(on.db, draftId, told, reportId);
  expect(all.words.slice(0, own.words.length)).toEqual(own.words);
  expect(all.words).toEqual(expect.arrayContaining([first, second]));
});

test("an estimate moves nothing on the desk: no level, folder, order, count or alarm", async () => {
  const { ticket } = await reportFrom();
  await reportFrom();
  await run();
  const seen = async () => {
    const { estimate, ...report } = await read(ticket);
    const answers = ["/desk/reports", "/desk/summary", "/desk/emergencies"].map((path) => desk().call("GET", path));
    const stored = await query`select t.*, r.alarm, r.news_alarm_at from ticket t join report r on r.id = t.report_id
      order by t.ticket_number`;
    return { estimate, rest: { report, stored, lists: (await Promise.all(answers)).map((one) => one.json) } };
  };
  const before = await seen();
  data.says.estimates = [UNSURE];
  await runEstimates(on);
  const after = await seen();
  expect([before.estimate, after.estimate?.percent]).toEqual([null, 3]);
  expect(after.rest).toEqual(before.rest);
});

test("a report that lost its words has no estimate and is asked about no more", async () => {
  const { ticket } = await inFolder();
  await look();
  expect(await kept(ticket)).toHaveLength(1);
  await query`update report_doubt set entered_at = entered_at - interval '91 days' where ticket_number = ${ticket}`;
  await runSweep(testDatabase(), testBucket(), clock, on.log);
  expect(await kept(ticket)).toEqual([]);
  expect(await look(HOUR_MS)).toEqual([]);
});
