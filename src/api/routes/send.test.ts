import { beforeAll, describe, expect, test } from "vitest";
import type { DraftBody } from "../../contract/draft";
import { PRIVACY } from "../../domain/privacy";
import { browser, freshNumber, manualClock, query, racing, testBindings, unusedDay } from "../../testing/api";
import { walkTo } from "../../testing/walk";
import { api } from "../app";

let village = "";
beforeAll(async () => {
  const [first] = await query<{ code: string }>`
    select v.code from place_village v join place_snapshot s on s.id = v.snapshot_id and s.active
    where v.search_text like '%sukamaju%' order by v.code limit 1`;
  village = (first as { code: string }).code;
});

// A WIB date no other run has used, so its ticket counter starts where the test sets it.
function world(day: string, overrides: Record<string, string> = {}) {
  const clock = manualClock(`${day}T03:00:00.000Z`);
  const { bindings } = testBindings(overrides, { clock });
  // What happens once, between what a send reads and what it writes.
  let meanwhile: (() => Promise<unknown>) | null = null;
  const db = racing(async (texts) => {
    const first = texts.some((one) => one.includes("insert into report (")) ? meanwhile : null;
    if (first !== null) meanwhile = null;
    await first?.();
    return "pass";
  });
  const fetchApi = (request: Request) => api.app.fetch(request, { ...bindings, db });
  const overtake = (other: () => Promise<unknown>) => {
    meanwhile = other;
  };
  return { clock, fetchApi, overtake };
}

// The plain walk tells of victims; with these answers nobody is hurt, and the report is an ordinary one.
const NOBODY = {
  "choice:trapped": () => ({ optionIds: ["noneKnown"] }),
  "choice:medicalHelp": () => ({ optionIds: ["handled"] }),
  "choice:victims": () => ({ optionIds: ["noVictims"] }),
};

async function atSummary(
  w: ReturnType<typeof world>,
  phone = browser(w.fetchApi),
  number = freshNumber().typed,
  overrides: NonNullable<Parameters<typeof walkTo>[3]["overrides"]> = {},
  emergency = false,
) {
  const start = await phone.call("POST", "/consent", {
    role: "citizen",
    name: "Uji Satu",
    number,
    privacyVersion: PRIVACY.version,
    agree: true,
    ...(emergency ? { emergency } : {}),
  });
  const { draft } = await walkTo(phone, start.draft, village, { overrides, tick: () => w.clock.advance(4000) });
  return { phone, draft };
}

const send = (phone: ReturnType<typeof browser>, draft: DraftBody, turnKey: string = crypto.randomUUID()) =>
  phone.call("POST", `/drafts/${draft.draftId}/send`, { revision: draft.revision, turnKey });

async function counts(draftId: string) {
  const [row] = await query<{ reports: number; versions: number; tickets: number; history: number }>`
    select (select count(*) from report where draft_id = ${draftId}) as reports,
      (select count(*) from report_version v join report r on r.id = v.report_id where r.draft_id = ${draftId}) as versions,
      (select count(*) from ticket t join report r on r.id = t.report_id where r.draft_id = ${draftId} and t.status = 'new') as tickets,
      (select count(*) from ticket_history h join report r on r.ticket_number = h.ticket_number where r.draft_id = ${draftId} and h.from_status is null and h.to_status = 'new' and h.actor = 'system') as history`;
  return row;
}

describe("send", () => {
  test("Kirim writes report, first version, ticket at new and its first history row, with the next number of the WIB day", async () => {
    const day = await unusedDay(0);
    const w = world(day);
    const { phone, draft } = await atSummary(w);
    const sent = await send(phone, draft);
    expect(sent.status).toBe(201);
    const [year, month, date] = day.split("-");
    expect(sent.json).toEqual({
      ticketNumber: `LA-${date}${month}${year?.slice(2)}-01`,
      sentAt: { utc: expect.any(String), zone: "WIB" },
    });
    expect(await counts(draft.draftId)).toEqual({ reports: 1, versions: 1, tickets: 1, history: 1 });
    const [version] = await query<{
      reporter_name: string;
      privacy_version: number;
      complete_percent: number;
      number_unverified: number;
    }>`
      select v.reporter_name, v.privacy_version, v.complete_percent, r.number_unverified from report_version v join report r on r.id = v.report_id
      where r.draft_id = ${draft.draftId}`;
    expect(version).toEqual({
      reporter_name: "Uji Satu",
      privacy_version: PRIVACY.version,
      complete_percent: 100,
      number_unverified: true,
    });
    const [left] = await query<{
      state: string;
      fields: unknown;
    }>`select state, fields from report_draft where id = ${draft.draftId}`;
    expect(left).toEqual({ state: "sent", fields: null });
    const read = await phone.call("GET", `/drafts/${draft.draftId}`);
    expect(read.draft.card).toMatchObject({
      kind: "sent",
      // The walk says there are victims.
      grave: true,
      ticketNumber: (sent.json as { ticketNumber: string }).ticketNumber,
    });
  });

  test("the sequence goes from 99 to 100 with no cut", async () => {
    const w = world(await unusedDay(99));
    const { phone, draft } = await atSummary(w);
    expect(((await send(phone, draft)).json as { ticketNumber: string }).ticketNumber).toMatch(/-100$/);
  });

  test("two Kirim at once with two keys give exactly one ticket, and both answers name it", async () => {
    const w = world(await unusedDay(0));
    const { phone, draft } = await atSummary(w);
    const answers = await Promise.all([send(phone, draft), send(phone, draft), send(phone, draft)]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 200, 201]);
    expect(new Set(answers.map((answer) => (answer.json as { ticketNumber: string }).ticketNumber)).size).toBe(1);
    expect(await counts(draft.draftId)).toEqual({ reports: 1, versions: 1, tickets: 1, history: 1 });
  });

  test("people who send in the same moment are all taken, each with a ticket of its own", async () => {
    const w = world(await unusedDay(0));
    const people = [];
    for (let n = 0; n < 12; n += 1) people.push(await atSummary(w));
    const answers = await Promise.all(people.map(({ phone, draft }) => send(phone, draft)));
    expect(answers.map((answer) => answer.status)).toEqual(people.map(() => 201));
    const last = answers.map((answer) =>
      Number(/-(\d+)$/.exec((answer.json as { ticketNumber: string }).ticketNumber)?.[1]),
    );
    expect(last.sort((a, b) => a - b)).toEqual(people.map((_, n) => n + 1));
  }, 60_000);

  test("a retry with the same key after a lost answer shows the same ticket", async () => {
    const w = world(await unusedDay(0));
    const { phone, draft } = await atSummary(w);
    const key = crypto.randomUUID();
    const first = await send(phone, draft, key);
    const retry = await send(phone, draft, key);
    expect(retry.status).toBe(200);
    expect(retry.json).toEqual(first.json);
    const other = await phone.call("POST", `/drafts/${draft.draftId}/send`, {
      revision: draft.revision + 5,
      turnKey: key,
    });
    expect([other.status, other.error.error.code, other.error.draft?.draftId]).toEqual([
      409,
      "turn.keyReused",
      draft.draftId,
    ]);
  });

  test("with the fault switch on, no report is written, it says so, and the draft stays at the summary", async () => {
    const day = await unusedDay(0);
    const w = world(day, { FAULT_SEND: "on" });
    const { phone, draft } = await atSummary(w);
    const failed = await send(phone, draft);
    expect(failed.status).toBe(503);
    expect(failed.error.error.code).toBe("send.failed");
    expect(failed.error.draft?.card.kind).toBe("summary");
    expect(await counts(draft.draftId)).toEqual({ reports: 0, versions: 0, tickets: 0, history: 0 });
    expect((await phone.call("GET", `/drafts/${draft.draftId}`)).draft.state).toBe("summary");
    // Its number is spent: the next send of the day has the one after it.
    const { phone: other, draft: next } = await atSummary(world(day));
    expect(((await send(other, next)).json as { ticketNumber: string }).ticketNumber).toMatch(/-02$/);
  });

  test("a stale revision or a draft not at the summary is told the draft changed", async () => {
    const w = world(await unusedDay(0));
    const { phone, draft } = await atSummary(w);
    const stale = await phone.call("POST", `/drafts/${draft.draftId}/send`, {
      revision: draft.revision - 1,
      turnKey: crypto.randomUUID(),
    });
    expect(stale.status).toBe(409);
    expect(stale.error.draft?.card.kind).toBe("summary");
    const early = await browser(w.fetchApi).call("POST", "/consent", {
      role: "citizen",
      name: "Uji Satu",
      number: freshNumber().typed,
      privacyVersion: PRIVACY.version,
      agree: true,
    });
    expect(
      (await phone.call("POST", `/drafts/${early.draft.draftId}/send`, { revision: 0, turnKey: crypto.randomUUID() }))
        .status,
    ).toBe(404);
  });

  test("a number sends 5 ordinary reports in a rolling 24 hours; the sixth is refused with the time a send is allowed again", async () => {
    const w = world(await unusedDay(0));
    const phone = browser(w.fetchApi);
    const number = freshNumber().typed;
    const firstSentAt = w.clock.now() + 0;
    // A report an hour, as a person sends them: the hourly message limit is not what is tested here.
    for (let index = 0; index < 5; index += 1) {
      const { draft } = await atSummary(w, phone, number, NOBODY);
      expect((await send(phone, draft)).status).toBe(201);
      w.clock.advance(3_600_000);
    }
    const { draft } = await atSummary(w, phone, number, NOBODY);
    const refused = await send(phone, draft);
    expect(refused.status).toBe(429);
    expect(refused.error.error).toEqual({
      code: "limit.send.rolling",
      copyKey: "limit.send.rolling",
      params: { limit: 5 },
    });
    const retryAt = Date.parse(refused.error.retryAt?.utc as string);
    expect(retryAt).toBeGreaterThan(firstSentAt + 86_400_000);
    expect(retryAt).toBeLessThan(firstSentAt + 86_400_000 + 10 * 60_000);
    expect(refused.error.draft?.state).toBe("summary");
    expect(refused.error.draft?.notices[0]?.copyKey).toBe("notice.lifeLine");
    w.clock.set(retryAt + 1);
    expect((await send(phone, draft)).status).toBe(201);
  }, 60_000);

  test("at the cap, two tabs sending the last open draft at once give one ticket and no sixth", async () => {
    const w = world(await unusedDay(0));
    const phone = browser(w.fetchApi);
    const number = freshNumber().typed;
    for (let index = 0; index < 4; index += 1) {
      const { draft } = await atSummary(w, phone, number, NOBODY);
      await send(phone, draft);
      w.clock.advance(3_600_000);
    }
    const { draft } = await atSummary(w, phone, number, NOBODY);
    const tabs = await Promise.all([send(phone, draft), send(phone, draft)]);
    expect(tabs.map((tab) => tab.status).sort()).toEqual([200, 201]);
    const { draft: sixth } = await atSummary(w, phone, number, NOBODY);
    expect((await send(phone, sixth)).status).toBe(429);
  }, 60_000);

  test("emergencies and reports of someone hurt never use up the 5, and still get through when they are", async () => {
    const w = world(await unusedDay(0));
    const phone = browser(w.fetchApi);
    const number = freshNumber().typed;
    const sendOne = async (answers: Parameters<typeof atSummary>[3], emergency = false) => {
      const { draft } = await atSummary(w, phone, number, answers, emergency);
      const answer = await send(phone, draft);
      w.clock.advance(1_800_000);
      return answer;
    };
    const ordinary = await sendOne(NOBODY);
    // An emergency, victims told, a danger the AI alone heard: none counts as an ordinary one.
    expect((await sendOne(NOBODY, true)).status).toBe(201);
    expect((await sendOne({})).status).toBe(201);
    const { draft: heard } = await atSummary(w, phone, number, NOBODY);
    await query`update report_draft set fields = fields || '{"lifeHeard": true}' where id = ${heard.draftId}`;
    expect((await send(phone, heard)).status).toBe(201);
    for (let index = 0; index < 4; index += 1) expect((await sendOne(NOBODY)).status).toBe(201);
    const sixth = await sendOne(NOBODY);
    expect(sixth.error.error.code).toBe("limit.send.rolling");
    // Its place opens a day after the first ordinary one was sent.
    const firstSentAt = Date.parse((ordinary.json as { sentAt: { utc: string } }).sentAt.utc);
    expect(Date.parse(sixth.error.retryAt?.utc as string)).toBe(firstSentAt + 86_400_000);
    expect((await sendOne(NOBODY, true)).status).toBe(201);
    expect((await sendOne({})).status).toBe(201);
  }, 90_000);

  // The same report again for its number, `count` times, one a minute from `minutesLater` on.
  const copies = (ticketNumber: string, count: number, minutesLater: number) => query`
    with old as (
      select r.*, n, gen_random_uuid()::text as draft from report r, generate_series(1, ${count}::int) n
      where ticket_number = ${ticketNumber}
    ), drafts as (
      insert into report_draft (id, reporter_id, owner_slot, state, created_at, last_acted_at, ended_at, end_reason)
        select draft, reporter_id, owner_slot, 'sent', sent_at, sent_at, sent_at, 'sent' from old
    ), sent as (
      insert into report (id, ticket_number, draft_id, reporter_id, number_key, owner_slot, number_unverified,
          hazard_type, village_code, district_code, regency_code, province_code, sent_at, tracking_hash, alarm)
        select gen_random_uuid(), left(ticket_number, 10) || (1000 + ${minutesLater}::int + n), draft, reporter_id,
          number_key, owner_slot, number_unverified, hazard_type, village_code, district_code, regency_code,
          province_code, sent_at + make_interval(mins => ${minutesLater}::int + n), gen_random_uuid(), alarm
        from old returning id, ticket_number
    ), told as (
      insert into report_version (report_id, version, fields, reporter_name, reporter_number, reporter_role,
          privacy_version, consent_agreed_at, complete_percent, created_at)
        select s.id, 1, v.fields, v.reporter_name, v.reporter_number, v.reporter_role, v.privacy_version,
          v.consent_agreed_at, v.complete_percent, v.created_at
        from sent s, report_version v join report r on r.id = v.report_id and r.ticket_number = ${ticketNumber}
    )
    insert into ticket (ticket_number, report_id, status, updated_at, assigned_area, triage_tier, triage_reasons, level,
        level_reasons, level_order)
      select s.ticket_number, s.id, 'new', t.updated_at, t.assigned_area, t.triage_tier, t.triage_reasons, t.level,
        t.level_reasons, t.level_order
      from sent s, ticket t where t.ticket_number = ${ticketNumber}`;

  test("a number that has sent its 5 is told as it starts or comes back to an ordinary report, never an urgent one", async () => {
    const w = world(await unusedDay(0));
    const phone = browser(w.fetchApi);
    const number = freshNumber().typed;
    const sent = (await send(phone, (await atSummary(w, phone, number, NOBODY)).draft)).json as {
      ticketNumber: string;
      sentAt: { utc: string };
    };
    const start = async (emergency = false) => {
      const me = (await phone.call("GET", "/me")).json as { knownReporters: { profileId: string }[] };
      const profileId = me.knownReporters[0]?.profileId;
      return open(
        (await phone.call("POST", "/drafts", { profileId, replaceOpenDraft: true, emergency })).draft.draftId,
      );
    };
    const open = async (draftId: string) => (await phone.call("GET", `/drafts/${draftId}`)).draft;
    const kinds = (draft: DraftBody) => draft.notices.map((notice) => notice.kind);
    await copies(sent.ticketNumber, 4, 0);
    // News for a sent report is no report of its own.
    const news = (await phone.call("POST", `/reports/${sent.ticketNumber}/follow-ups`)).json as { draftId: string };
    expect(kinds(await open(news.draftId))).toEqual(["lifeLine"]);
    const draft = await start();
    expect(draft.notices[1]).toEqual({
      kind: "limit",
      copyKey: "limit.send.ahead",
      params: { limit: 5 },
      retryAt: { utc: new Date(Date.parse(sent.sentAt.utc) + 86_400_000).toISOString(), zone: "WIB" },
    });
    // Once told it is not told after each answer, only when the report is opened again.
    const { draft: next } = await walkTo(phone, draft, village, {
      stopAt: (one) => one.draftId === draft.draftId && one.revision > 0,
      tick: () => w.clock.advance(4000),
    });
    const read = async () => kinds(await open(next.draftId));
    expect(await read()).not.toContain("limit");
    expect(await read()).toEqual(["lifeLine", "resumed", "limit"]);
    await query`update report_draft set fields = fields || '{"lifeHeard": true}' where id = ${next.draftId}`;
    expect(await read()).toEqual(["lifeLine", "resumed"]);
    expect(kinds(await start(true))).toEqual(["lifeLine"]);
  }, 60_000);

  test("a number that has sent 20 is told so as it starts or comes back to any report, an urgent one too", async () => {
    const w = world(await unusedDay(0));
    const phone = browser(w.fetchApi);
    const number = freshNumber().typed;
    const sent = (await send(phone, (await atSummary(w, phone, number, NOBODY)).draft)).json as {
      ticketNumber: string;
      sentAt: { utc: string };
    };
    const urgent = (await send(phone, (await atSummary(w, phone, number)).draft)).json as { ticketNumber: string };
    // Of the 20, 5 are ordinary, so the ordinary ones are used up too. The first of them all opens the number again.
    await copies(sent.ticketNumber, 4, 0);
    await copies(urgent.ticketNumber, 14, 30);
    const open = async (draftId: string) =>
      (await phone.call("GET", `/drafts/${draftId}`)).draft.notices.filter((notice) => notice.kind === "limit");
    const start = async (emergency: boolean) => {
      const me = (await phone.call("GET", "/me")).json as { knownReporters: { profileId: string }[] };
      const profileId = me.knownReporters[0]?.profileId;
      return (await phone.call("POST", "/drafts", { profileId, replaceOpenDraft: true, emergency })).draft.draftId;
    };
    const told = {
      kind: "limit",
      copyKey: "limit.send.full",
      params: { limit: 20 },
      retryAt: { utc: new Date(Date.parse(sent.sentAt.utc) + 86_400_000).toISOString(), zone: "WIB" },
    };
    for (const emergency of [false, true]) {
      const draftId = await start(emergency);
      expect(await open(draftId), `emergency ${emergency}`).toEqual([told]);
      expect(await open(draftId), `emergency ${emergency}, opened again`).toEqual([told]);
    }
  }, 60_000);

  test("20 urgent reports hold back an ordinary one too, and it goes once both limits have room", async () => {
    const w = world(await unusedDay(0));
    const phone = browser(w.fetchApi);
    const number = freshNumber().typed;
    type Sent = { ticketNumber: string; sentAt: { utc: string } };
    const urgent = (await send(phone, (await atSummary(w, phone, number)).draft)).json as Sent;
    w.clock.advance(3_600_000);
    const ordinary = (await send(phone, (await atSummary(w, phone, number, NOBODY)).draft)).json as Sent;
    const { draft } = await atSummary(w, phone, number, NOBODY);
    const refusal = async () => {
      const { status, error } = await send(phone, draft);
      return [status, error.error, Date.parse(error.retryAt?.utc as string)];
    };
    const full = { code: "limit.send.urgent", copyKey: "limit.send.urgent", params: { limit: 20 } };
    const dayAfter = (sent: Sent) => Date.parse(sent.sentAt.utc) + 86_400_000;
    await copies(urgent.ticketNumber, 18, 0);
    expect(await refusal()).toEqual([429, full, dayAfter(urgent)]);
    await copies(ordinary.ticketNumber, 4, 30);
    expect(await refusal()).toEqual([429, full, dayAfter(ordinary)]);
  }, 60_000);

  test("20 reports of any kind hold back an urgent one, told so in its own words", async () => {
    const w = world(await unusedDay(0));
    const phone = browser(w.fetchApi);
    const number = freshNumber().typed;
    const { draft } = await atSummary(w, phone, number);
    const first = (await send(phone, draft)).json as { ticketNumber: string; sentAt: { utc: string } };
    await copies(first.ticketNumber, 18, 0);
    w.clock.advance(3_600_000);
    expect((await send(phone, (await atSummary(w, phone, number)).draft)).status).toBe(201);
    // One more than the limit, as one-tap emergencies make it.
    await copies(first.ticketNumber, 1, 90);
    w.clock.advance(3_600_000);
    const refused = await send(phone, (await atSummary(w, phone, number)).draft);
    expect([refused.status, refused.error.error]).toEqual([
      429,
      { code: "limit.send.urgent", copyKey: "limit.send.urgent", params: { limit: 20 } },
    ]);
    // Open again when 19 are left: a day after the second of the 21.
    const second = Date.parse(first.sentAt.utc) + 60_000;
    expect(Date.parse(refused.error.retryAt?.utc as string)).toBe(second + 86_400_000);
  }, 60_000);

  test("reports that land while one is being sent take the place it had, unless it is urgent", async () => {
    for (const [kind, status] of [
      [NOBODY, 429],
      [{}, 201],
    ] as const) {
      const w = world(await unusedDay(0));
      const phone = browser(w.fetchApi);
      const number = freshNumber().typed;
      const sent = await send(phone, (await atSummary(w, phone, number, NOBODY)).draft);
      const { ticketNumber } = sent.json as { ticketNumber: string };
      const { draft } = await atSummary(w, phone, number, kind);
      w.overtake(() => copies(ticketNumber, 4, 0));
      expect((await send(phone, draft)).status).toBe(status);
    }
  }, 60_000);
});

describe("one lock order", () => {
  test("a draft that has lost its profile is never sent", async () => {
    const w = world(await unusedDay(0));
    const { phone, draft } = await atSummary(w);
    await query`update report_draft set profile_id = null where id = ${draft.draftId}`;
    const refused = await send(phone, draft);
    expect(refused.status).toBe(404);
    expect(await counts(draft.draftId)).toEqual({ reports: 0, versions: 0, tickets: 0, history: 0 });
  });

  test("Kirim racing Buat laporan baru or Hapus on the same number never deadlocks into a 503", async () => {
    const w = world(await unusedDay(0));
    const statuses: string[] = [];
    for (let round = 0; round < 8; round += 1) {
      const { phone, draft } = await atSummary(w);
      const me = (await phone.call("GET", "/me")).json as { knownReporters: { profileId: string }[] };
      const profileId = me.knownReporters[0]?.profileId as string;
      const other =
        round % 2 === 0
          ? phone.call("POST", "/drafts", { profileId, replaceOpenDraft: true })
          : phone.call("DELETE", `/me/profiles/${profileId}`, { confirm: true });
      const [sent, raced] = await Promise.all([send(phone, draft), other]);
      statuses.push(`${sent.status}/${raced.status}`);
    }
    // Either one goes first: the send wins (201), or the draft was ended first (409), or removed with
    // its number (404); the other always answers.
    expect(statuses.filter((pair) => pair.includes("503"))).toEqual([]);
    expect(statuses.every((pair) => /^(201|409|404)\/(201|204)$/.test(pair))).toBe(true);
  }, 180_000);
});

// Every reporter known before a release holds a consent to the text before it: set straight in the
// database, as the release leaves it. Nobody is asked again, and a report carries what was agreed to.
describe("a privacy text newer than the one agreed to", () => {
  const earlier = PRIVACY.version - 1;
  async function agreedEarlier() {
    const w = world(await unusedDay(0));
    const number = freshNumber().typed;
    const { phone, draft } = await atSummary(w, browser(w.fetchApi), number);
    await query`update reporter_consent c set privacy_version = ${earlier}
      from report_draft d where d.id = ${draft.draftId} and c.profile_id = d.profile_id`;
    return { w, number, phone, draft };
  }
  const consents = (draftId: string) => query<{ privacy_version: number }>`
    select c.privacy_version from reporter_consent c join report_draft d on d.profile_id = c.profile_id
    where d.id = ${draftId} order by c.agreed_at, c.id`;
  const sentVersion = async (draftId: string) =>
    (
      await query<{ privacy_version: number }>`select v.privacy_version from report_version v
        join report r on r.id = v.report_id where r.draft_id = ${draftId}`
    )[0]?.privacy_version;

  test("asks nobody again: the report is sent with the version agreed to, and a new draft starts", async () => {
    const { phone, draft } = await agreedEarlier();
    expect((await send(phone, draft)).status).toBe(201);
    expect(await sentVersion(draft.draftId)).toBe(earlier);
    const me = (await phone.call("GET", "/me")).json as { knownReporters: { profileId: string }[] };
    expect(me.knownReporters).toHaveLength(1);
    const next = await phone.call("POST", "/drafts", { profileId: me.knownReporters[0]?.profileId });
    expect(next.status).toBe(201);
    expect((await consents(draft.draftId)).map((row) => row.privacy_version)).toEqual([earlier]);
  });

  test("agreeing again adds a row at the current version, the first unchanged, and the next report carries it", async () => {
    const { w, number, phone, draft } = await agreedEarlier();
    expect((await send(phone, draft)).status).toBe(201);
    const again = await phone.call("POST", "/consent", {
      role: "citizen",
      name: "Uji Satu",
      number,
      privacyVersion: PRIVACY.version,
      agree: true,
    });
    expect(again.status).toBe(201);
    expect((await consents(draft.draftId)).map((row) => row.privacy_version)).toEqual([earlier, PRIVACY.version]);
    const { draft: next } = await walkTo(phone, again.draft, village, { tick: () => w.clock.advance(4000) });
    expect((await send(phone, next)).status).toBe(201);
    expect(await sentVersion(next.draftId)).toBe(PRIVACY.version);
    expect(await sentVersion(draft.draftId)).toBe(earlier);
  });
});

describe("the numbers near a sent report", () => {
  test("from its village's centre, two of each kind within 30 km; none with no centre or no file", async () => {
    const w = world(await unusedDay(0));
    const sentIn = async (code: string) => {
      const phone = browser(w.fetchApi);
      const start = await phone.call("POST", "/consent", {
        role: "citizen",
        name: "Uji Satu",
        number: freshNumber().typed,
        privacyVersion: PRIVACY.version,
        agree: true,
      });
      const { draft } = await walkTo(phone, start.draft, code, { tick: () => w.clock.advance(4000) });
      expect((await send(phone, draft)).status).toBe(201);
      const read = (await phone.call("GET", `/drafts/${draft.draftId}`)).json as {
        card: { nearest: { kind: string; km: number }[] };
      };
      return read.card.nearest;
    };
    // Cot Seumiyong, Aceh Utara, has an outline and so a centre.
    const near = await sentIn("11.08.03.2031");
    expect(near.length).toBeGreaterThan(0);
    expect(near.every((one) => one.km <= 30)).toBe(true);
    const order = ["rs", "puskesmas", "polisi", "damkar"];
    const kinds = near.map((one) => order.indexOf(one.kind));
    expect(kinds).toEqual([...kinds].sort((a, b) => a - b));
    // A village with no outline has no centre to measure from.
    await query`delete from place_village_shape where code = '11.08.01.2002'`;
    expect(await sentIn("11.08.01.2002")).toEqual([]);
    await query`delete from reference_file where name = 'facilityNumbers'`;
    expect(await sentIn("11.08.03.2031")).toEqual([]);
  });
});
