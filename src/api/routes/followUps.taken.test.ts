import { describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS, SYNTHETIC_REPORTERS } from "../../../db/synthetic/reporters";
import { type DeskReport, deskQueueSchema, deskReportSchema, deskSummarySchema } from "../../contract/desk";
import type { DraftBody } from "../../contract/draft";
import { ownReportDetailSchema } from "../../contract/ownReport";
import { PRIVACY } from "../../domain/privacy";
import type { Database } from "../../platform/database";
import { browser, freshNumber, losesOnce, manualClock, query, testBindings, testDatabase } from "../../testing/api";
import { sendDraft, startDraft, turn } from "../../testing/walk";
import { api } from "../app";
import type { ApiBindings } from "../context";

vi.setConfig({ testTimeout: 120_000 });

const HOUR = 3_600_000;
const clock = manualClock("2026-11-24T03:00:00.000Z");
const { bindings, lines } = testBindings({}, { clock });
// A test may swap the database for one that loses a race.
let db: Database = testDatabase();
const fetchApi = (request: Request) => api.app.fetch(request, { ...bindings, db } satisfies ApiBindings);
const tick = () => clock.advance(4000);

type Phone = ReturnType<typeof browser>;
const signedIn = (index: number): Phone => {
  const phone = browser(fetchApi);
  phone.cookies.set("seeded_session", (SEEDED_SESSIONS[index] as { token: string }).token);
  return phone;
};
const desk = () => signedIn(2);
// Desa Cot Seumiyong, Aceh Utara.
const VILLAGE = "11.08.03.2031";

// A sent flood report with victims, its figures left to BPBD, from a phone of its own.
async function sentReport(phone = browser(fetchApi), number = freshNumber().typed) {
  db = testDatabase();
  const ticket = await sendDraft(phone, await startDraft(phone, number), VILLAGE, { tick });
  return { phone, ticket, number };
}

const start = (phone: Phone, ticket: string) => phone.call("POST", `/reports/${ticket}/follow-ups`);
async function opened(phone: Phone, ticket: string): Promise<DraftBody> {
  tick();
  const answer = await start(phone, ticket);
  expect(answer.status, JSON.stringify(answer.json)).toBe(201);
  return (await phone.call("GET", `/drafts/${(answer.json as { draftId: string }).draftId}`)).draft;
}
async function taken(phone: Phone, draft: DraftBody, body: Record<string, unknown>): Promise<DraftBody> {
  tick();
  const answer = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, body));
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.draft;
}
const say = (phone: Phone, draft: DraftBody, text: string) => taken(phone, draft, { kind: "freeText", text });
const send = (phone: Phone, draft: DraftBody, turnKey = crypto.randomUUID()) => {
  tick();
  return phone.call("POST", `/drafts/${draft.draftId}/send`, { revision: draft.revision, turnKey });
};
const _followUpOf = (draft: DraftBody) => (draft.card.kind === "summary" ? draft.card.followUp : null);
const own = async (phone: Phone, ticket: string) =>
  ownReportDetailSchema.parse((await phone.call("GET", `/reports/${ticket}`)).json);
const read = async (ticket: string): Promise<DeskReport> =>
  deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json);
const onDesk = async (ticket: string, path: string, body: object = {}) => {
  tick();
  const { revision } = await read(ticket);
  const answer = await desk().call("POST", `/desk/reports/${ticket}/${path}`, { revision, ...body });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
};
const versions = (ticket: string) =>
  query<{ version: number; fields: Record<string, { state: string; value?: unknown; quote?: string }> }>`
    select v.version, v.fields from report_version v join report r on r.id = v.report_id
    where r.ticket_number = ${ticket} order by v.version`;

describe("when news is taken", () => {
  const refusal = async (phone: Phone, ticket: string) => {
    const answer = await start(phone, ticket);
    return [answer.status, answer.error.error.code, answer.error.error.params.reason];
  };

  test("until the 72nd hour; at the 73rd it is refused with the reason, at the start and at the send", async () => {
    const { phone, ticket } = await sentReport();
    const [report] = await query<{ sent_at: string }>`select sent_at from report where ticket_number = ${ticket}`;
    const sentAt = Date.parse(report?.sent_at as string);
    expect((await own(phone, ticket)).followUp).toEqual({
      state: "open",
      until: { utc: new Date(sentAt + 72 * HOUR).toISOString(), zone: "WIB" },
      openDraft: null,
    });
    const now = clock.now();
    clock.set(sentAt + 72 * HOUR - 30_000);
    const draft = await say(phone, await opened(phone, ticket), "dua orang meninggal");
    clock.set(sentAt + 73 * HOUR);
    const late = await send(phone, draft);
    expect([late.status, late.error.error.code, late.error.error.params.reason]).toEqual([
      409,
      "followUp.closed",
      "followUp.closed.tooLate",
    ]);
    expect(late.error.draft?.draftId).toBe(draft.draftId);
    expect(await versions(ticket)).toHaveLength(1);
    expect(await refusal(phone, ticket)).toEqual([409, "followUp.closed", "followUp.closed.tooLate"]);
    expect((await own(phone, ticket)).followUp).toEqual({ state: "closed", reason: "tooLate" });
    clock.set(now + 100 * HOUR);
  });

  test("not once the report is set aside", async () => {
    const { phone, ticket } = await sentReport();
    const draft = await say(phone, await opened(phone, ticket), "dua orang meninggal");
    await onDesk(ticket, "view");
    await onDesk(ticket, "status", { to: "invalid", note: "Laporan ganda" });
    expect((await send(phone, draft)).error.error.params.reason).toBe("followUp.closed.ended");
    expect(await refusal(phone, ticket)).toEqual([409, "followUp.closed", "followUp.closed.ended"]);
  });

  test("not past ten versions", async () => {
    const { phone, ticket } = await sentReport();
    await query`insert into report_version (report_id, version, fields, reporter_name, reporter_number, reporter_role,
        privacy_version, consent_agreed_at, complete_percent, created_at)
      select v.report_id, 10, v.fields, v.reporter_name, v.reporter_number, v.reporter_role, v.privacy_version,
        v.consent_agreed_at, v.complete_percent, v.created_at
      from report_version v join report r on r.id = v.report_id where r.ticket_number = ${ticket}`;
    expect(await refusal(phone, ticket)).toEqual([409, "followUp.closed", "followUp.closed.tooMany"]);
  });

  test("not while a report is being written on the phone; the refusal leads to it, and news resumes", async () => {
    const { phone, ticket, number } = await sentReport();
    tick();
    const writing = await startDraft(phone, number);
    const answer = await start(phone, ticket);
    expect([answer.status, answer.error.error.code, answer.error.error.params.draftId]).toEqual([
      409,
      "followUp.finishFirst",
      writing.draftId,
    ]);
    // Left alone for a day it has expired, and no longer stands in the way.
    clock.advance(25 * HOUR);
    const draft = await opened(phone, ticket);
    expect((await opened(phone, ticket)).draftId).toBe(draft.draftId);
    const me = await phone.call("GET", "/me");
    expect((me.json as { knownReporters: { openDraft: unknown }[] }).knownReporters[0]?.openDraft).toMatchObject({
      draftId: draft.draftId,
      followUpOf: ticket,
    });
    // A new report over open news asks first.
    const { profileId } = (me.json as { knownReporters: { profileId: string }[] }).knownReporters[0] as {
      profileId: string;
    };
    expect((await phone.call("POST", "/drafts", { profileId })).error.error.code).toBe("draft.openExists");
  });

  test("news that expired leads back to its report, which is as it was", async () => {
    const { phone, ticket } = await sentReport();
    const draft = await say(phone, await opened(phone, ticket), "dua orang meninggal");
    clock.advance(25 * HOUR);
    const after = await phone.call("GET", `/drafts/${draft.draftId}`);
    // Its time ran out: told as expired, never as cancelled.
    expect(after.draft.card).toMatchObject({
      kind: "followUpEnded",
      outcome: "expired",
      titleKey: "followUp.saved.expired",
      promptKey: null,
      ticketNumber: ticket,
    });
    expect((await send(phone, draft)).status).toBe(409);
    expect(await versions(ticket)).toHaveLength(1);
  });

  test("an emergency started over open news is an emergency; the news is dropped", async () => {
    const { phone, ticket, number } = await sentReport();
    const news = await say(phone, await opened(phone, ticket), "dua orang meninggal");
    // News gone on with is news, whatever door it came by.
    const same = await phone.call("POST", `/drafts/${news.draftId}/emergency`);
    expect(same.draft).toMatchObject({ followUpOf: ticket, flow: news.flow, revision: news.revision });
    const answer = await phone.call("POST", "/consent", {
      role: "citizen",
      name: "Uji Satu",
      number,
      privacyVersion: PRIVACY.version,
      agree: true,
      emergency: true,
    });
    expect(answer.status).toBe(201);
    expect(answer.draft).toMatchObject({ state: "place", followUpOf: null });
    // Dropped for the emergency, not run out of time: it is not told as expired.
    expect((await phone.call("GET", `/drafts/${news.draftId}`)).draft.card).toMatchObject({ outcome: "cancelled" });
    expect(await versions(ticket)).toHaveLength(1);
  });

  const removeFirst = async (phone: Phone) => {
    const me = (await phone.call("GET", "/me")).json as { knownReporters: { profileId: string; name: string }[] };
    const { profileId } = me.knownReporters.at(-1) as { profileId: string };
    expect((await phone.call("DELETE", `/me/profiles/${profileId}`, { confirm: true })).status).toBe(204);
  };

  test("a number removed from the phone takes its reports off it, for good; the other number's stay, and the desk and the tracking link keep it", async () => {
    const { phone, ticket, number } = await sentReport();
    const draft = await opened(phone, ticket);
    const { ticket: other } = await sentReport(phone);
    const [sent] = await query<{ draft_id: string }>`select draft_id from report where ticket_number = ${ticket}`;
    const { trackingToken } = await own(phone, ticket);
    await removeFirst(phone);
    const listed = async () =>
      ((await phone.call("GET", "/me")).json as { reports: { ticketNumber: string }[] }).reports.map(
        (one) => one.ticketNumber,
      );
    const closed = async () => {
      expect(await listed()).toEqual([other]);
      for (const path of [
        `/reports/${ticket}`,
        `/reports/${ticket}/documents/1/pdf`,
        `/drafts/${sent?.draft_id}`,
        `/drafts/${draft.draftId}`,
      ])
        expect((await phone.call("GET", path)).status, path).toBe(404);
      expect((await start(phone, ticket)).status).toBe(404);
      expect((await phone.call("POST", `/reports/${ticket}/news`, { act: "read" })).status).toBe(404);
      expect((await phone.call("GET", `/reports/${other}`)).status).toBe(200);
    };
    await closed();
    // Added again on the same phone, the number starts with none: whoever types it here opens nothing sent before.
    await startDraft(phone, number);
    await closed();
    expect((await read(ticket)).ticketNumber).toBe(ticket);
    expect((await browser(fetchApi).call("POST", "/tracking", { token: trackingToken })).status).toBe(200);
  });

  test("not for a number removed from the phone it was sent from, which the number's own session still reads", async () => {
    const { phone, ticket } = await sentReport(browser(fetchApi), SYNTHETIC_REPORTERS[0].typed);
    await removeFirst(phone);
    expect((await own(signedIn(0), ticket)).maskedNumber).toBeNull();
    expect(await refusal(signedIn(0), ticket)).toEqual([409, "followUp.closed", "followUp.closed.noProfile"]);
  });

  test("never from another phone, signed out or for a ticket that is not there, and nothing is written", async () => {
    const { phone, ticket } = await sentReport();
    const other = browser(fetchApi);
    await startDraft(other, freshNumber().typed);
    expect((await start(other, ticket)).status).toBe(404);
    expect((await start(browser(fetchApi), ticket)).status).toBe(401);
    expect((await start(desk(), ticket)).status).toBe(404);
    expect((await start(phone, "LA-010101-01")).status).toBe(404);
    expect(
      await query`select id from report_draft where follow_up_of is not null and state = 'summary'
      and follow_up_of = (select id from report where ticket_number = ${ticket})`,
    ).toEqual([]);
  });

  test("twenty starts a minute from one number, then it waits", async () => {
    const { phone, ticket } = await sentReport();
    clock.advance(120_000);
    await start(phone, ticket);
    await query`update rate_counter set count = 20 where limit_id = 'message.minute'`;
    expect((await start(phone, ticket)).error.error.code).toBe("limit.message.minute");
    clock.advance(120_000);
  });
});

describe("two at once", () => {
  test("two sends of one draft make one version; the same key replays, another key is told it is sent", async () => {
    const { phone, ticket } = await sentReport();
    const draft = await say(phone, await opened(phone, ticket), "dua orang meninggal");
    const key = crypto.randomUUID();
    const answers = await Promise.all([send(phone, draft, key), send(phone, draft)]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 201]);
    expect(await versions(ticket)).toHaveLength(2);
    const again = await send(phone, draft, key);
    expect([200, 422]).toContain(again.status);
  });

  test("a key used again for the same send replays it; for another draft revision it is refused", async () => {
    const { phone, ticket } = await sentReport();
    const draft = await say(phone, await opened(phone, ticket), "dua orang meninggal");
    const key = crypto.randomUUID();
    expect((await send(phone, draft, key)).status).toBe(201);
    expect((await send(phone, draft, key)).status).toBe(200);
    const other = await phone.call("POST", `/drafts/${draft.draftId}/send`, {
      revision: draft.revision + 1,
      turnKey: key,
    });
    // The first answer stands; the page is handed the draft as it is now.
    expect([other.status, other.error.error.code, other.error.draft?.draftId]).toEqual([
      409,
      "turn.keyReused",
      draft.draftId,
    ]);
  });

  test("a send on an older revision is told the draft changed", async () => {
    const { phone, ticket } = await sentReport();
    const first = await opened(phone, ticket);
    await say(phone, first, "dua orang meninggal");
    expect((await send(phone, first)).status).toBe(409);
    expect(await versions(ticket)).toHaveLength(1);
  });

  test("a send or a start that loses its race decides again on what is there now", async () => {
    const { phone, ticket } = await sentReport();
    db = losesOnce("insert into report_draft");
    const draft = await say(phone, await opened(phone, ticket), "dua orang meninggal");
    db = losesOnce("update ticket set revision");
    expect((await send(phone, draft)).status).toBe(201);
    db = testDatabase();
    expect(await versions(ticket)).toHaveLength(2);
  });

  test("news once kept is told as sent, whatever fails after it", async () => {
    const real = testDatabase();
    // The level that follows cannot be written, or not even be read for.
    for (const [reads, state] of [
      [true, { sqlState: "57P01" }],
      [false, {}],
    ] as const) {
      const away = () => Promise.reject(Object.assign(new Error("away"), reads ? { code: "57P01" } : {}));
      const { phone, ticket } = await sentReport();
      const draft = await say(phone, await opened(phone, ticket), "dua orang meninggal");
      let kept = false;
      db = {
        query: (text, values) => (kept && !reads ? away() : real.query(text, values)),
        batch: async (queries) => {
          if (kept) return away();
          const done = await real.batch(queries);
          kept = true;
          return done;
        },
      };
      lines.length = 0;
      const sent = await send(phone, draft);
      db = real;
      expect([sent.status, sent.json]).toMatchObject([201, { ticketNumber: ticket }]);
      expect(lines).toContainEqual({ event: "relevel.failed", errorCode: "relevel.failed", ...state });
      expect(await versions(ticket)).toHaveLength(2);
    }
  });

  test("a draft removed with its number while its send is decided is not found", async () => {
    const { phone, ticket } = await sentReport();
    const draft = await say(phone, await opened(phone, ticket), "dua orang meninggal");
    db = losesOnce("update ticket set revision", async () => {
      await query`delete from draft_message where draft_id = ${draft.draftId}`;
      await query`delete from turn_reply where draft_id = ${draft.draftId}`;
      await query`delete from report_draft where id = ${draft.draftId}`;
    });
    expect((await send(phone, draft)).status).toBe(404);
    db = testDatabase();
    expect(await versions(ticket)).toHaveLength(1);
  });
});

describe("on the desk", () => {
  test("news marks the report until an officer acts on it; reading it, taking a copy or showing its link is not acting", async () => {
    const { phone, ticket } = await sentReport();
    await onDesk(ticket, "view");
    expect((await read(ticket)).news).toBe(false);
    expect((await send(phone, await say(phone, await opened(phone, ticket), "dua orang meninggal"))).status).toBe(201);
    const listed = async () =>
      deskQueueSchema
        .parse((await desk().call("GET", "/desk/reports?has=news")).json)
        .items.map((item) => item.ticketNumber);
    const counted = async () => deskSummarySchema.parse((await desk().call("GET", "/desk/summary")).json).byHas.news;
    expect((await read(ticket)).news).toBe(true);
    expect(await listed()).toContain(ticket);
    expect(await counted()).toBe((await listed()).length);
    await onDesk(ticket, "view");
    expect((await desk().file(`/desk/reports/${ticket}/documents`, { version: 2, format: "pdf" })).status).toBe(200);
    expect((await desk().call("POST", `/desk/reports/${ticket}/tracking-link`)).status).toBe(200);
    expect(await read(ticket)).toMatchObject({ news: true, newsVersions: [2] });
    expect(await listed()).toContain(ticket);
    // Each news since is told by the version it made, until an officer acts.
    expect((await send(phone, await say(phone, await opened(phone, ticket), "tiga orang meninggal"))).status).toBe(201);
    expect((await read(ticket)).newsVersions?.toSorted()).toEqual([2, 3]);
    await onDesk(ticket, "status", { to: "under_review" });
    expect(await read(ticket)).toMatchObject({ news: false, newsVersions: [] });
    expect(await listed()).not.toContain(ticket);
    expect((await send(phone, await say(phone, await opened(phone, ticket), "empat orang meninggal"))).status).toBe(
      201,
    );
    expect((await read(ticket)).newsVersions).toEqual([4]);
  });
});
