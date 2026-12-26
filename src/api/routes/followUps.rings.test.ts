import { describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import {
  type DeskReport,
  deskEmergenciesSchema,
  deskQueueSchema,
  deskReportSchema,
  deskSummarySchema,
} from "../../contract/desk";
import type { DraftBody } from "../../contract/draft";
import type { Database } from "../../platform/database";
import { browser, freshNumber, manualClock, query, testBindings, testDatabase } from "../../testing/api";
import { sendDraft, startDraft, turn, walkTo } from "../../testing/walk";
import { api } from "../app";
import type { ApiBindings } from "../context";

vi.setConfig({ testTimeout: 120_000 });

const clock = manualClock("2026-11-24T03:00:00.000Z");
const { bindings } = testBindings({}, { clock });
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
const read = async (ticket: string): Promise<DeskReport> =>
  deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json);
const onDesk = async (ticket: string, path: string, body: object = {}) => {
  tick();
  const { revision } = await read(ticket);
  const answer = await desk().call("POST", `/desk/reports/${ticket}/${path}`, { revision, ...body });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
};

describe("news of a life at risk rings", () => {
  // Pusdalops, the BPBD of regency 11.08, and the BPBD of province 12.
  const regency = () => signedIn(3);
  const province = () => signedIn(4);
  const NOBODY = {
    "choice:trapped": () => ({ optionIds: ["noneKnown"] }),
    "choice:medicalHelp": () => ({ optionIds: ["handled"] }),
    "choice:victims": () => ({ optionIds: ["noVictims"] }),
  };
  // A flood report with nobody in danger, its figures not known.
  async function calm() {
    db = testDatabase();
    const phone = browser(fetchApi);
    const ticket = await sendDraft(phone, await startDraft(phone, freshNumber().typed), VILLAGE, {
      tick,
      overrides: NOBODY,
    });
    return { phone, ticket };
  }
  const ringing = async (ticket: string, account = desk()) =>
    deskEmergenciesSchema
      .parse((await account.call("GET", "/desk/emergencies")).json)
      .emergencies.find((one) => one.ticketNumber === ticket) ?? null;
  // News told by these words, the questions it opens answered that nobody else is in danger.
  const news = async (phone: Phone, ticket: string, text: string) => {
    const told = await say(phone, await opened(phone, ticket), text);
    const { draft } = await walkTo(phone, told, VILLAGE, { tick, overrides: NOBODY });
    const sent = await send(phone, draft);
    expect(sent.status, JSON.stringify(sent.json)).toBe(201);
  };
  // The same, in words the AI heard a danger in.
  const heard = async (phone: Phone, ticket: string, text: string) => {
    const told = await say(phone, await opened(phone, ticket), text);
    await query`update report_draft set fields = fields || '{"lifeHeard": true}' where id = ${told.draftId}`;
    const { draft } = await walkTo(phone, told, VILLAGE, { tick, overrides: NOBODY });
    expect((await send(phone, draft)).status).toBe(201);
  };
  const view = (ticket: string, account = desk()) => account.call("POST", `/desk/reports/${ticket}/view`, {});

  test("on a report already opened, at its BPBD and Pusdalops, until one of them opens it again", async () => {
    const { phone, ticket } = await calm();
    expect(await ringing(ticket)).toBeNull();
    await onDesk(ticket, "view");
    await onDesk(ticket, "status", { to: "under_review" });
    expect(await read(ticket)).toMatchObject({ newsAlarm: null, triage: { tier: "sedang" } });

    await news(phone, ticket, "dua orang meninggal");
    const at = new Date(clock.now()).toISOString();
    for (const account of [desk(), regency()])
      expect(await ringing(ticket, account)).toMatchObject({
        alarm: "news",
        kind: null,
        victims: null,
        hazardType: "flood",
        villageName: "Cot Seumiyong",
        sentAt: { utc: at },
      });
    expect(await ringing(ticket, province())).toBeNull();
    const report = await read(ticket);
    expect(report).toMatchObject({ newsAlarm: { utc: at }, news: true, status: "under_review" });
    expect(report.triage).toMatchObject({ tier: "darurat" });
    expect(report.triage.reasons[0]).toBe("lifeAtRisk");
    const summary = deskSummarySchema.parse((await regency().call("GET", "/desk/summary")).json);
    expect(summary.emergencies.map((one) => one.ticketNumber)).toContain(ticket);

    expect((await view(ticket, regency())).status).toBe(200);
    expect(await ringing(ticket)).toBeNull();
    // Opened, it is still news, of a report that tells of a life at risk.
    expect(await read(ticket)).toMatchObject({
      newsAlarm: null,
      news: true,
      status: "under_review",
      triage: { tier: "darurat" },
    });
  });

  test("on a one-tap emergency its victims are known from then on; a report of its own has none to put right", async () => {
    const { phone, ticket } = await calm();
    const tapped = await phone.call("POST", "/emergencies", { lat: 5.14705, lon: 97.0482, accuracyM: 12 });
    const { ticketNumber } = tapped.json as { ticketNumber: string };
    const queued = async (one: string) =>
      deskQueueSchema
        .parse((await desk().call("GET", "/desk/reports")).json)
        .items.find((item) => item.ticketNumber === one)?.emergency;
    await news(phone, ticketNumber, "jalan utama putus");
    expect(await queued(ticketNumber)).toEqual({ kind: "oneTap", victims: "unknown" });
    await news(phone, ticketNumber, "dua orang meninggal");
    expect(await queued(ticketNumber)).toEqual({ kind: "oneTap", victims: "yes" });
    await news(phone, ticket, "dua orang meninggal");
    expect(await queued(ticket)).toBeNull();
  });

  test("again for one more, also where fewer than told may be others, and not for other news", async () => {
    const { phone, ticket } = await calm();
    await onDesk(ticket, "view");
    await news(phone, ticket, "30 orang mengungsi");
    expect(await ringing(ticket)).toBeNull();
    await news(phone, ticket, "dua orang meninggal");
    expect((await ringing(ticket))?.alarm).toBe("news");
    await view(ticket);
    // One who died after two may be a third, and takes nobody back.
    await news(phone, ticket, "satu orang meninggal");
    expect((await ringing(ticket))?.alarm).toBe("news");
    expect((await read(ticket)).revisable.find((one) => one.fieldId === "dead")).toMatchObject({ count: 2 });
    await view(ticket);
    await news(phone, ticket, "dua orang meninggal pak");
    expect(await ringing(ticket)).toBeNull();
    await news(phone, ticket, "tiga orang meninggal");
    const first = (await ringing(ticket))?.sentAt.utc as string;
    // While it rings, more of it rings anew, from then; other news leaves it as it is.
    await news(phone, ticket, "50 orang mengungsi");
    expect((await ringing(ticket))?.sentAt.utc).toBe(first);
    await news(phone, ticket, "empat orang meninggal");
    expect(Date.parse((await ringing(ticket))?.sentAt.utc as string)).toBeGreaterThan(Date.parse(first));
    const { reasons } = (await read(ticket)).triage;
    expect(reasons.filter((one) => one === "lifeAtRisk")).toHaveLength(1);
  });

  test("on a report nobody has opened, that did not ring when it came", async () => {
    const { phone, ticket } = await calm();
    await news(phone, ticket, "dua orang meninggal");
    expect((await ringing(ticket))?.alarm).toBe("news");
    await view(ticket);
    expect(await ringing(ticket)).toBeNull();
    expect((await read(ticket)).status).toBe("seen");
  });

  test("by its words alone when no AI reads them: people swept away or trapped, with no figure", async () => {
    const { phone, ticket } = await calm();
    await onDesk(ticket, "view");
    await news(phone, ticket, "motor tetangga hanyut");
    expect(await ringing(ticket)).toBeNull();
    await news(phone, ticket, "adik saya hanyut, belum ketemu");
    expect((await ringing(ticket))?.alarm).toBe("news");
    const { triage } = await read(ticket);
    expect(triage.tier).toBe("darurat");
    expect(triage.reasons).toContain("lifeHeard");
  });

  test("a report rings too for the same words typed at its summary, with nobody in danger answered before", async () => {
    db = testDatabase();
    const phone = browser(fetchApi);
    const options = { tick, overrides: NOBODY };
    const { draft } = await walkTo(phone, await startDraft(phone, freshNumber().typed), VILLAGE, options);
    const told = await say(phone, draft, "adik saya hanyut, belum ketemu");
    expect(told.card).toMatchObject({ kind: "choice", fieldId: "trapped" });
    expect(told.notices.map((notice) => notice.copyKey)).toContain("notice.lifeLine");
    const sent = await send(phone, (await walkTo(phone, told, VILLAGE, options)).draft);
    expect(sent.status, JSON.stringify(sent.json)).toBe(201);
    const ticket = (sent.json as { ticketNumber: string }).ticketNumber;
    expect(await ringing(ticket)).toMatchObject({ alarm: "lifeAtRisk" });
  });

  test("a danger tapped by mistake rings no more once it is taken back, by typing as by the button", async () => {
    db = testDatabase();
    const tell = async (back: (phone: Phone, draft: DraftBody) => Promise<DraftBody>) => {
      const phone = browser(fetchApi);
      const atTrapped = await walkTo(phone, await startDraft(phone, freshNumber().typed), VILLAGE, {
        tick,
        stopAt: ({ card }) => card.kind === "choice" && card.fieldId === "trapped",
      });
      const told = await back(phone, await taken(phone, atTrapped.draft, { optionIds: ["seen"] }));
      expect(told.card).toMatchObject({ kind: "choice", fieldId: "trapped" });
      const { draft } = await walkTo(phone, told, VILLAGE, { tick, overrides: NOBODY });
      const sent = await send(phone, draft);
      expect(sent.status, JSON.stringify(sent.json)).toBe(201);
      return (await read((sent.json as { ticketNumber: string }).ticketNumber)).triage.reasons;
    };
    expect(await tell((phone, draft) => say(phone, draft, "kembali"))).not.toContain("lifeHeard");
    expect(await tell((phone, draft) => taken(phone, draft, { kind: "back" }))).not.toContain("lifeHeard");
  });

  test("when the AI heard a danger in its words, whatever they changed; the desk reads that it was the AI", async () => {
    const { phone, ticket } = await calm();
    await onDesk(ticket, "view");
    await heard(phone, ticket, "30 orang mengungsi");
    expect((await ringing(ticket))?.alarm).toBe("news");
    const { triage } = await read(ticket);
    expect(triage.tier).toBe("darurat");
    expect(triage.reasons[0]).toBe("lifeHeard");
    expect(triage.reasons).not.toContain("lifeAtRisk");
  });

  test("stands before a landslide that rings for less, and before an older emergency", async () => {
    // The list holds twenty: what other tests left ringing is opened.
    await query`update ticket set status = 'seen'`;
    await query`update report set news_alarm_at = null`;
    const { phone, ticket } = await calm();
    const { phone: other, ticket: emergency } = await calm();
    await query`update report set emergency = 'chat', emergency_victims = 'yes' where ticket_number = ${emergency}`;
    const { ticket: slide } = await calm();
    await query`update report set alarm = 'gps' where ticket_number = ${slide}`;
    await onDesk(ticket, "view");
    await news(phone, ticket, "dua orang meninggal");
    const list = deskEmergenciesSchema
      .parse((await desk().call("GET", "/desk/emergencies")).json)
      .emergencies.map((one) => one.ticketNumber)
      .filter((one) => [ticket, emergency, slide].includes(one));
    expect(list).toEqual([ticket, emergency, slide]);
    // News of the emergency itself says so, and names its victims no more.
    await news(other, emergency, "dua orang meninggal");
    expect(await ringing(emergency)).toMatchObject({ kind: "chat", alarm: "news" });
  });

  test("of a report that came too late to ring itself: its news is fresh", async () => {
    const { phone, ticket } = await calm();
    await query`update report set emergency = 'oneTap', emergency_victims = 'yes' where ticket_number = ${ticket}`;
    await query`insert into offline_send (client_id, ticket_number, at, kept, saved_at, late)
      values (${crypto.randomUUID()}, ${ticket}, now(), true, null, true)`;
    expect(await ringing(ticket)).toBeNull();
    await news(phone, ticket, "dua orang meninggal");
    expect((await ringing(ticket))?.alarm).toBe("news");
  });
});
