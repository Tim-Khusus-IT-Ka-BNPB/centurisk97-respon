import { beforeAll, describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import {
  type DeskQueue,
  type DeskReport,
  deskMapSchema,
  deskQueueSchema,
  deskReportSchema,
  deskSummarySchema,
} from "../../contract/desk";
import type { DraftBody } from "../../contract/draft";
import { trackingSchema } from "../../contract/tracking";
import { periodStart } from "../../domain/deskQueue";
import { windowStart } from "../../domain/limits";
import { hmacKey } from "../../platform/keys";
import { trackingToken } from "../../services/tracking";
import { browser, freshNumber, manualClock, query, testBindings, testDatabase } from "../../testing/api";
import { sendDraft, startDraft, turn, walkTo } from "../../testing/walk";
import { api } from "../app";
import type { ApiBindings } from "../context";

vi.setConfig({ testTimeout: 90_000 });

const clock = manualClock("2026-11-24T03:00:00.000Z");
const { bindings } = testBindings({}, { clock });
const fetchApi = (request: Request) =>
  api.app.fetch(request, { ...bindings, db: testDatabase() } satisfies ApiBindings);
const tick = () => clock.advance(4000);

type Phone = ReturnType<typeof browser>;

const signedIn = (index: number): Phone => {
  const phone = browser(fetchApi);
  phone.cookies.set("seeded_session", (SEEDED_SESSIONS[index] as { token: string }).token);
  return phone;
};
const deskOfficer = () => signedIn(2);

let village = "";
beforeAll(async () => {
  const [found] = await query<{ code: string }>`
    select v.code from place_village v join place_snapshot s on s.id = v.snapshot_id and s.active
    where v.regency_code = '11.08' order by v.code limit 1`;
  village = found?.code as string;
});

// A typed number's report, walked with the model off.
const typedReport = async () => {
  const phone = browser(fetchApi);
  return sendDraft(phone, await startDraft(phone, freshNumber().typed), village, { tick });
};

const queue = async (phone: Phone, search = "") => {
  const answer = await phone.call("GET", `/desk/reports${search}`);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return deskQueueSchema.parse(answer.json) as DeskQueue;
};

const detail = async (phone: Phone, ticket: string) => {
  const answer = await phone.call("GET", `/desk/reports/${ticket}`);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return deskReportSchema.parse(answer.json) as DeskReport;
};

describe("who reaches the desk", () => {
  test("signed out, a reporter device and a reporter session are asked to sign in as staff, on every route", async () => {
    const ticket = await typedReport();
    const device = browser(fetchApi);
    await startDraft(device, freshNumber().typed);
    const callers = [browser(fetchApi), device, signedIn(0)];
    for (const caller of callers) {
      for (const [method, path] of [
        ["GET", "/desk/reports"],
        ["GET", `/desk/reports/${ticket}`],
        ["POST", `/desk/reports/${ticket}/view`],
      ] as const) {
        const answer = await caller.call(method, path);
        expect(answer.status, `${method} ${path}`).toBe(401);
        expect(answer.error.error.code).toBe("auth.staffSignInFirst");
        expect(JSON.stringify(answer.json)).not.toContain(ticket);
      }
    }
  });

  test("a write without the client header is refused before anything is written", async () => {
    const ticket = await typedReport();
    const cookie = `seeded_session=${(SEEDED_SESSIONS[2] as { token: string }).token}`;
    const response = await fetchApi(
      new Request(`http://localhost/api/desk/reports/${ticket}/view`, {
        method: "POST",
        headers: { "x-client-address": "198.51.100.9", origin: "http://localhost:5173", cookie },
      }),
    );
    expect(response.status).toBe(403);
    expect(await query`select 1 from staff_action where ticket_number = ${ticket}`).toEqual([]);
  });

  test("an unknown ticket is not found", async () => {
    const answer = await deskOfficer().call("GET", "/desk/reports/LA-010150-01");
    expect(answer.status).toBe(404);
    expect(answer.error.error.code).toBe("desk.reportNotFound");
    expect((await deskOfficer().call("POST", "/desk/reports/LA-010150-01/view")).status).toBe(404);
  });
});

describe("the queue", () => {
  test("a ticket a week in one status is late; a move to another status starts it again", async () => {
    const ticket = await typedReport();
    const now = clock.now();
    expect((await detail(deskOfficer(), ticket)).overdue).toBe(false);
    clock.set(now + 8 * 86_400_000);
    expect((await detail(deskOfficer(), ticket)).overdue).toBe(true);
    expect((await queue(deskOfficer(), `?ticket=${ticket}`)).items[0]?.overdue).toBe(true);
    await deskOfficer().call("POST", `/desk/reports/${ticket}/view`);
    expect((await detail(deskOfficer(), ticket)).overdue).toBe(false);
    clock.set(now);
  });

  test("lists every sent report newest first, counted as the database counts, and marks typed numbers", async () => {
    const typed = await typedReport();
    tick();
    const session = signedIn(1);
    const fromSession = await sendDraft(session, await startDraft(session, freshNumber().typed), village, { tick });
    const listed = await queue(deskOfficer());
    const [counted] = await query<{ total: number }>`select count(*) as total from report`;
    expect(listed.total).toBe(counted?.total);
    expect(listed.account.label).toBe("Pusdalops BNPB, Petugas Uji");
    const sentAt = listed.items.map((item) => item.sentAt.utc);
    expect(sentAt).toEqual([...sentAt].sort().reverse());
    expect(listed.items.find((item) => item.ticketNumber === typed)).toMatchObject({
      numberUnverified: true,
      status: "new",
      hazardType: "flood",
      reporter: { name: "Uji Satu", role: "citizen" },
      sentAt: { zone: "WIB" },
    });
    expect(listed.items.find((item) => item.ticketNumber === fromSession)?.numberUnverified).toBe(false);
    expect(JSON.stringify(listed)).not.toMatch(/\+62\d/);
  });

  test("filters by status, hazard type, period and ticket number, each count equal to the database's", async () => {
    const ticket = await typedReport();
    await deskOfficer().call("POST", `/desk/reports/${ticket}/view`);
    const seen = await queue(deskOfficer(), "?status=seen&hazardType=flood");
    const [counted] = await query<{ total: number }>`
      select count(*) as total from report r join ticket t on t.report_id = r.id
      where t.status = 'seen' and r.hazard_type = 'flood'`;
    expect(seen.total).toBe(counted?.total);
    expect(seen.items.every((item) => item.status === "seen" && item.hazardType === "flood")).toBe(true);
    expect(
      (await queue(deskOfficer(), `?ticket=${ticket.toLowerCase()}`)).items.map((item) => item.ticketNumber),
    ).toEqual([ticket]);
    expect((await queue(deskOfficer(), "?hazardType=drought")).total).toBe(0);
    const today = await queue(deskOfficer(), "?period=today");
    expect(today.items.map((item) => item.ticketNumber)).toContain(ticket);
    clock.advance(8 * 86_400_000);
    expect((await queue(deskOfficer(), "?period=week")).items.map((item) => item.ticketNumber)).not.toContain(ticket);
    expect((await queue(deskOfficer(), "?period=month")).items.map((item) => item.ticketNumber)).toContain(ticket);
  });

  test("a searched number that is not a ticket number is refused on its field", async () => {
    const answer = await deskOfficer().call("GET", "/desk/reports?ticket=0800");
    expect(answer.status).toBe(422);
    expect(answer.error.fields).toEqual([{ fieldId: "ticket", copyKey: "fieldError.ticketNumber.format", params: {} }]);
  });

  test("pages of 50, with the page count", async () => {
    const listed = await queue(deskOfficer(), "?page=2");
    expect(listed.page).toBe(2);
    expect(listed.pageCount).toBe(Math.ceil(listed.total / 50));
    expect(listed.items.length).toBe(Math.max(0, Math.min(50, listed.total - 50)));
  });
});

describe("counts for the queues and the chips", () => {
  test("each status and hazard counts the reports the other filters leave, equal to the database", async () => {
    const ticket = await typedReport();
    await deskOfficer().call("POST", `/desk/reports/${ticket}/view`);
    const answer = await deskOfficer().call("GET", "/desk/summary?status=seen&period=today");
    expect(answer.status).toBe(200);
    const summary = deskSummarySchema.parse(answer.json);
    const since = new Date(periodStart("today", clock.now()) as number).toISOString();
    const byStatus = await query<{ status: string; total: number }>`
      select t.status, count(*) as total from report r join ticket t on t.report_id = r.id
      where r.sent_at >= ${since} group by t.status`;
    for (const status of ["new", "seen", "under_review", "forwarded", "in_handling", "closed", "invalid"] as const)
      expect(summary.byStatus[status], status).toBe(byStatus.find((one) => one.status === status)?.total ?? 0);
    const [flood] = await query<{ total: number }>`
      select count(*) as total from report r join ticket t on t.report_id = r.id
      where r.sent_at >= ${since} and t.status = 'seen' and r.hazard_type = 'flood'`;
    expect(summary.byHazard.flood).toBe(flood?.total);
    expect(summary.total).toBe(summary.byStatus.seen);
    const all = deskSummarySchema.parse((await deskOfficer().call("GET", "/desk/summary")).json);
    const [counted] = await query<{ total: number }>`select count(*) as total from report`;
    expect(all.total).toBe(counted?.total);
  });

  test("a holding counts the reports with a figure above zero, and filters every view the same", async () => {
    const before = deskSummarySchema.parse((await deskOfficer().call("GET", "/desk/summary")).json).byHas;
    const phone = browser(fetchApi);
    const started = await startDraft(phone, freshNumber().typed);
    const told = await phone.call(
      "POST",
      `/drafts/${started.draftId}/turns`,
      turn(started, { kind: "freeText", text: "banjir, dua orang meninggal" }),
    );
    // Two dead; missing, hurt and houses left empty; nobody displaced: only the dead count.
    const ticket = await sendDraft(phone, told.draft, village, { tick });
    const after = deskSummarySchema.parse((await deskOfficer().call("GET", "/desk/summary")).json).byHas;
    expect(after).toEqual({ ...before, victims: before.victims + 1, ringing: before.ringing + 1 });
    const shows = async (has: string) => {
      const answer = await deskOfficer().call("GET", `/desk/reports?has=${has}&ticket=${ticket}`);
      return deskQueueSchema.parse(answer.json).total;
    };
    expect([await shows("victims"), await shows("displaced"), await shows("houses"), await shows("photos")]).toEqual([
      1, 0, 0, 0,
    ]);
    const map = deskMapSchema.parse((await deskOfficer().call("GET", `/desk/map?has=victims&ticket=${ticket}`)).json);
    expect(map.points).toHaveLength(1);
    expect((await deskOfficer().call("GET", "/desk/reports?has=everything")).status).toBe(400);
  });

  test("every count is what the list it opens holds, whatever else is picked", async () => {
    const [aside, judged] = [await typedReport(), await typedReport()];
    await query`update ticket set doubted = true where ticket_number = ${aside}`;
    await query`insert into report_doubt (ticket_number, state, kind, hazard_group, first_ai, second_ai, ai_model,
        checked_at, entered_at) values (${aside}, 'in', 'misuse', 'A', '{}', '{}', 'uji', now(), now())`;
    await query`update ticket set level = 'diragukan', status = 'seen' where ticket_number = ${judged}`;
    await query`update report set hazard_type = 'drought' where ticket_number = ${judged}`;
    const desk = deskOfficer();
    const total = async (filters: Record<string, string>) =>
      deskQueueSchema.parse((await desk.call("GET", `/desk/reports?${new URLSearchParams(filters)}`)).json).total;
    const without = (filters: Record<string, string>, ...names: string[]) =>
      Object.fromEntries(Object.entries(filters).filter(([name]) => !names.includes(name)));
    const picked: Record<string, string>[] = [
      {},
      { status: "seen" },
      { has: "doubted" },
      { has: "ringing", hazardType: "flood" },
      { has: "victims", hazardType: "flood" },
      { level: "diragukan", period: "week" },
      { hazardType: "drought" },
      { ticket: aside, status: "new" },
    ];
    for (const filters of picked) {
      const answer = await desk.call("GET", `/desk/summary?${new URLSearchParams(filters)}`);
      const summary = deskSummarySchema.parse(answer.json);
      expect(summary.total).toBe(await total(filters));
      // Another list of the menu leaves the status and the level picked, and the folder.
      const lists = without(filters, "status", "level", ...(filters.has === "doubted" ? ["has"] : []));
      expect(summary.byStatus.seen).toBe(await total({ ...lists, status: "seen" }));
      expect(summary.byLevel.diragukan).toBe(await total({ ...lists, level: "diragukan" }));
      for (const hazardType of ["flood", "drought"] as const)
        expect(summary.byHazard[hazardType] ?? 0).toBe(await total({ ...filters, hazardType }));
      for (const has of ["victims", "news", "ringing", "photos", "doubted"] as const)
        expect(summary.byHas[has]).toBe(await total({ ...filters, has }));
    }
    const everything = deskSummarySchema.parse((await desk.call("GET", "/desk/summary")).json);
    expect(everything.byHas.doubted).toBeGreaterThan(0);
    expect(everything.byLevel.diragukan).toBeGreaterThan(0);
    expect(everything.byHazard.drought).toBeGreaterThan(0);
    expect(everything.byHazard.drought).toBeLessThan(everything.total);
    await query`delete from report_doubt where ticket_number = ${aside}`;
    await query`update ticket set doubted = false where ticket_number = ${aside}`;
  });

  test("a wrong ticket number is refused", async () => {
    expect((await deskOfficer().call("GET", "/desk/summary?ticket=0800")).status).toBe(422);
  });
});

describe("a report on the desk", () => {
  test("a long story is told once: beside the time stand only the words that tell it", async () => {
    const quotesOf = async (story: string, when?: string) => {
      const phone = browser(fetchApi);
      const say = async (draft: DraftBody, text: string) =>
        (await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, { kind: "freeText", text }))).draft;
      let draft = await say(await startDraft(phone, freshNumber().typed), story);
      if (when !== undefined) {
        const stopAt = ({ card }: DraftBody) => card.kind === "timeCard";
        ({ draft } = await walkTo(phone, draft, village, { tick, stopAt }));
        tick();
        draft = await say(draft, when);
      }
      const report = await detail(deskOfficer(), await sendDraft(phone, draft, village, { tick }));
      const quoted = report.groups.flatMap((group) => group.rows).filter((row) => row.quote !== null);
      return Object.fromEntries(quoted.map((row) => [row.fieldId, row.quote]));
    };
    const longer = await quotesOf(
      "Longsor menutup jalan desa kami. Kejadiannya tadi pagi, jam 08.30, sesudah hujan deras. Tolong bantu kami",
    );
    expect(longer.eventTime).toBe("Kejadiannya tadi pagi, jam 08.30");
    expect(longer).not.toHaveProperty("chronology");
    expect((await quotesOf("banjir tadi pagi jam 08.30")).eventTime).toBe("banjir tadi pagi jam 08.30");
    // Where no word of time is known the story is not said again, but an answer it does not hold is.
    expect(await quotesOf("banjir 24/11/2026, air masuk,")).not.toHaveProperty("eventTime");
    expect((await quotesOf("banjir, air masuk", "23/11/2026")).eventTime).toBe("23/11/2026");
  });

  test("every value shows where it came from, and empty is never zero", async () => {
    const phone = browser(fetchApi);
    const started = await startDraft(phone, freshNumber().typed);
    // The story told before any question: the count is read from the reporter's own words.
    const told = await phone.call(
      "POST",
      `/drafts/${started.draftId}/turns`,
      turn(started, { kind: "freeText", text: "banjir, dua orang meninggal" }),
    );
    expect(told.status).toBe(200);
    const ticket = await sendDraft(phone, told.draft, village, { tick });
    const report = await detail(deskOfficer(), ticket);
    const rows = report.groups.flatMap((group) => group.rows);
    const row = (fieldId: string) => rows.find((one) => one.fieldId === fieldId);
    expect(row("dead")).toMatchObject({ state: "value", value: { kind: "count", count: 2 }, origin: "quote" });
    expect(row("dead")?.quote).toContain("dua orang meninggal");
    expect(row("hazardType")).toMatchObject({ origin: "tappedOption", quote: null });
    // The story said someone died: "Ada korban?" is not asked, and BPBD's figures are left to BPBD.
    expect(row("victims")).toMatchObject({ state: "value", origin: "quote" });
    expect(row("missing")).toBeUndefined();
    expect(report.impact).toEqual({ dead: 2, missing: null, injured: null, displaced: null, houses: null });
    expect(report.reporter).toMatchObject({ role: "citizen", identity: { name: "Uji Satu", officerRegency: null } });
    expect(report.reporter.identity?.number).toMatch(/^\+628\d+$/);
    expect(report.numberUnverified).toBe(true);
    expect(report.reporterWords.map((word) => word.text)).toContain("banjir, dua orang meninggal");
    expect(report.history).toEqual([
      {
        status: "new",
        at: expect.objectContaining({ zone: "WIB" }),
        actor: null,
        note: null,
        forwardedTo: null,
        event: null,
        detail: null,
      },
    ]);
  });

  test("a subtype the reporter did not know reads as unknown on the queue", async () => {
    const phone = browser(fetchApi);
    const ticket = await sendDraft(phone, await startDraft(phone, freshNumber().typed), village, {
      tick,
      overrides: { "choice:hazardSubtype": () => ({ optionIds: ["unknown"] }) },
    });
    const listed = await queue(deskOfficer(), `?ticket=${ticket}`);
    expect(listed.items[0]?.hazardSubtype).toBe("unknown");
  });

  test("opening a new report makes it seen once, logs every open, and the tracking page shows the stage", async () => {
    const phone = browser(fetchApi);
    const ticket = await sendDraft(phone, await startDraft(phone, freshNumber().typed), village, { tick });
    const read = await detail(deskOfficer(), ticket);
    expect(read.status).toBe("new");
    expect(await query`select 1 from staff_action where ticket_number = ${ticket}`).toEqual([]);
    tick();
    const opened = await deskOfficer().call("POST", `/desk/reports/${ticket}/view`);
    expect(opened.status).toBe(200);
    const seen = deskReportSchema.parse(opened.json);
    expect(seen.status).toBe("seen");
    expect(seen.history.at(-1)).toMatchObject({ status: "seen", actor: "Pusdalops BNPB, Petugas Uji" });
    await deskOfficer().call("POST", `/desk/reports/${ticket}/view`);
    expect(
      await query`select to_status, actor, actor_id from ticket_history where ticket_number = ${ticket} order by id`,
    ).toEqual([
      { to_status: "new", actor: "system", actor_id: null },
      { to_status: "seen", actor: "staff", actor_id: "staff-desk-1" },
    ]);
    expect(await query`select staff_id, staff_kind, action from staff_action where ticket_number = ${ticket}`).toEqual([
      { staff_id: "staff-desk-1", staff_kind: "deskOfficer", action: "view" },
      { staff_id: "staff-desk-1", staff_kind: "deskOfficer", action: "view" },
    ]);
    const [report] = await query<{ id: string }>`select id from report where ticket_number = ${ticket}`;
    const token = await trackingToken(bindings.settings.keyHmacSecret, report?.id as string);
    const tracked = trackingSchema.parse((await browser(fetchApi).call("POST", "/tracking", { token })).json);
    expect(tracked.stages[1]).toMatchObject({ status: "seen", reachedAt: { zone: "WIB" } });
    expect(JSON.stringify(tracked)).not.toContain("Petugas Uji");
  });

  test("two officers opening a new report at once move it once", async () => {
    const ticket = await typedReport();
    await Promise.all([
      deskOfficer().call("POST", `/desk/reports/${ticket}/view`),
      deskOfficer().call("POST", `/desk/reports/${ticket}/view`),
    ]);
    expect(await query`select to_status from ticket_history where ticket_number = ${ticket}`).toHaveLength(2);
    expect(await query`select 1 from staff_action where ticket_number = ${ticket}`).toHaveLength(2);
  });

  test("past the hourly limit an account's reads and writes are refused with the time to try again", async () => {
    const ticket = await typedReport();
    const key = await hmacKey(bindings.settings.keyHmacSecret, "subject", "staff:staff-desk-1");
    const window = new Date(windowStart("clockHour", clock.now())).toISOString();
    for (const [limitId, count] of [
      ["desk.read", 1200],
      ["desk.write", 120],
    ] as const)
      await query`insert into rate_counter (limit_id, subject_key, window_start, count) values (${limitId}, ${key}, ${window}, ${count})
        on conflict (limit_id, subject_key, window_start) do update set count = excluded.count`;
    const read = await deskOfficer().call("GET", "/desk/reports");
    expect(read.status).toBe(429);
    expect(read.error).toMatchObject({
      error: { code: "limit.desk.read", params: { limit: 1200 } },
      retryAt: { zone: "WIB" },
    });
    for (const path of ["/desk/summary", `/desk/reports/${ticket}`])
      expect((await deskOfficer().call("GET", path)).status, path).toBe(429);
    for (const path of [`/desk/reports/${ticket}/view`, `/desk/reports/${ticket}/tracking-link`])
      expect((await deskOfficer().call("POST", path)).error.error.code, path).toBe("limit.desk.write");
    await query`delete from rate_counter where subject_key = ${key}`;
  });
});

describe("seeded staff sign-in", () => {
  test("a staff code signs in and opens the desk; an unknown code or a reporter's code does not", async () => {
    const phone = browser(fetchApi);
    for (const code of ["nope", (SEEDED_SESSIONS[0] as { token: string }).token]) {
      const refused = await phone.call("POST", "/desk/session", { code });
      expect(refused.status).toBe(422);
      expect(refused.error.fields).toEqual([{ fieldId: "code", copyKey: "fieldError.staffCode.unknown", params: {} }]);
    }
    expect(phone.cookies.size).toBe(0);
    const signed = await phone.call("POST", "/desk/session", {
      code: ` ${(SEEDED_SESSIONS[2] as { token: string }).token} `,
    });
    expect(signed.status).toBe(204);
    expect((await phone.call("GET", "/desk/reports")).status).toBe(200);
    expect((await phone.call("DELETE", "/desk/session")).status).toBe(204);
    expect(phone.cookies.get("seeded_session")).toBe("");
  });

  test("the cookie is HttpOnly and SameSite Lax, Secure over https", async () => {
    const signIn = (origin: string) =>
      fetchApi(
        new Request(`${origin}/api/desk/session`, {
          method: "POST",
          headers: {
            "x-client-address": "198.51.100.77",
            origin: "http://localhost:5173",
            "x-respon-client": "1",
            "content-type": "application/json",
          },
          body: JSON.stringify({ code: (SEEDED_SESSIONS[2] as { token: string }).token }),
        }),
      );
    expect((await signIn("http://localhost")).headers.get("set-cookie")).toMatch(/; Path=\/; HttpOnly; SameSite=Lax$/);
    expect((await signIn("https://localhost")).headers.get("set-cookie")).toMatch(/; HttpOnly; Secure; SameSite=Lax$/);
  });

  test("with the upstream identity there is no seeded sign-in", async () => {
    const upstream = { ...bindings, settings: { ...bindings.settings, identityAdapter: "upstream" as const } };
    const phone = browser((request) => api.app.fetch(request, { ...upstream, db: testDatabase() }));
    expect((await phone.call("POST", "/desk/session", { code: "x" })).status).toBe(404);
  });

  test("an address is limited to 30 sign-ins an hour", async () => {
    const phone = browser(fetchApi);
    for (let attempt = 0; attempt < 30; attempt += 1) await phone.call("POST", "/desk/session", { code: "nope" });
    const refused = await phone.call("POST", "/desk/session", { code: "nope" });
    expect(refused.status).toBe(429);
    expect(refused.error.error.code).toBe("limit.address.staffSignIn");
  });
});
