import { describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import type { Card } from "../../contract/card";
import {
  deskEmergenciesSchema,
  deskMapSchema,
  deskQueueSchema,
  deskReportSchema,
  deskSummarySchema,
} from "../../contract/desk";
import type { DraftBody } from "../../contract/draft";
import { windowStart } from "../../domain/limits";
import { PRIVACY } from "../../domain/privacy";
import { addressBucket } from "../../platform/address";
import { hmacKey } from "../../platform/keys";
import { browser, freshNumber, manualClock, query, testBindings, testDatabase } from "../../testing/api";
import { pdfText } from "../../testing/documents";
import { startDraft, turn, walkTo } from "../../testing/walk";
import { api } from "../app";
import type { ApiBindings } from "../context";

vi.setConfig({ testTimeout: 90_000 });

type SummaryCard = Extract<Card, { kind: "summary" }>;

const clock = manualClock("2026-11-24T03:00:00.000Z");
const { bindings } = testBindings({}, { clock });
const fetchWith =
  (extra: Partial<ApiBindings> = {}) =>
  (request: Request) =>
    api.app.fetch(request, { ...bindings, ...extra, db: testDatabase() } satisfies ApiBindings);
const fetchApi = fetchWith();
const tick = () => clock.advance(4000);

const consentBody = (number?: string) => ({
  role: "citizen",
  name: "Uji Satu",
  ...(number === undefined ? {} : { number }),
  privacyVersion: PRIVACY.version,
  agree: true,
});
const sendBody = (draft: DraftBody) => ({ revision: draft.revision, turnKey: crypto.randomUUID() });

type Phone = ReturnType<typeof browser>;
const signedIn = (index: number): Phone => {
  const phone = browser(fetchApi);
  phone.cookies.set("seeded_session", (SEEDED_SESSIONS[index] as { token: string }).token);
  return phone;
};
const desk = () => signedIn(2);
// Desa Cot Seumiyong, Aceh Utara, inside its seed outline.
const HERE = { lat: 5.14705, lon: 97.0482, accuracyM: 12 };

const emergencies = async (phone = desk()) =>
  deskEmergenciesSchema.parse((await phone.call("GET", "/desk/emergencies")).json).emergencies;
// A phone whose owner has agreed before.
const boundPhone = async () => {
  const phone = browser(fetchApi);
  await startDraft(phone, freshNumber().typed);
  return phone;
};
const tap = (phone: Phone, point: object = HERE) => phone.call("POST", "/emergencies", point);

describe("an emergency told in the short conversation", () => {
  const walk = async (victims: string) => {
    const phone = browser(fetchApi);
    const started = await phone.call("POST", "/consent", { ...consentBody(freshNumber().typed), emergency: true });
    expect(started.status, JSON.stringify(started.json)).toBe(201);
    let draft = started.draft;
    const send = async (body: Parameters<typeof turn>[1]) => {
      tick();
      const answer = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, body));
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      draft = answer.draft;
    };
    await send({ villageCode: "11.08.03.2031" });
    return { phone, draft: () => draft, send, victims };
  };

  test("asks what happened, whether anyone is hurt, and for photos, then goes to the desk as one", async () => {
    const { phone, draft, send } = await walk("yes");
    expect(draft().card).toMatchObject({
      kind: "choice",
      titleKey: "card.emergency.type.title",
      fieldId: "hazardType",
    });
    // Its own five steps, identity first, as its start step counts them.
    expect([draft().flow, draft().step]).toEqual(["emergency", { key: "hazard", n: 3, total: 5 }]);
    await send({ optionIds: ["flood"] });
    expect(draft().card).toMatchObject({
      kind: "choice",
      titleKey: "card.emergency.victims.title",
      fieldId: "emergencyVictims",
    });
    expect(draft().step).toEqual({ key: "victims", n: 4, total: 5 });
    await send({ optionIds: ["yes"] });
    // Someone hurt: who is still trapped, and who needs medical help (K98).
    expect(draft().card).toMatchObject({
      kind: "choice",
      fieldId: "trapped",
      promptKey: "field.trapped.question.flood",
    });
    await send({ optionIds: ["seen"] });
    expect(draft().card).toMatchObject({ kind: "choice", fieldId: "medicalHelp" });
    await send({ optionIds: ["seriousInjuries"] });
    expect([draft().card.kind, draft().step?.n]).toEqual(["photos", 5]);
    await send({ optionIds: ["cannotSend"] });
    expect(draft().card).toMatchObject({ kind: "summary", emergency: { victims: "yes" } });
    const sent = await phone.call("POST", `/drafts/${draft().draftId}/send`, sendBody(draft()));
    expect(sent.status, JSON.stringify(sent.json)).toBe(201);
    const { ticketNumber } = sent.json as { ticketNumber: string };
    const mine = (await phone.call("GET", "/me")).json as { reports: { ticketNumber: string; emergency: unknown }[] };
    expect(mine.reports.find((one) => one.ticketNumber === ticketNumber)?.emergency).toBe("chat");
    expect((await emergencies())[0]).toMatchObject({
      ticketNumber,
      kind: "chat",
      victims: "yes",
      hazardType: "flood",
      villageName: "Cot Seumiyong",
      sentAt: { zone: "WIB" },
    });
    const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticketNumber}`)).json);
    expect(report).toMatchObject({
      emergency: { kind: "chat", victims: "yes" },
      hazardSubtype: "unknown",
      eventTime: { kind: "dateTime", localDate: "2026-11-24", zone: "WIB" },
    });
    // A life at risk goes to its BPBD at once, as the first to check.
    expect(report.triage).toMatchObject({ tier: "darurat", reasons: expect.arrayContaining(["lifeAtRisk"]) });
    expect(report.assignment).toMatchObject({ area: "11.08" });
    // Empty is not zero: what was not asked is not there.
    expect(report.impact.dead).toBeNull();
    const map = deskMapSchema.parse((await desk().call("GET", `/desk/map?ticket=${ticketNumber}`)).json);
    expect(map.points).toMatchObject([{ emergency: true }]);
  });

  test("holds the time told in it, as its summary showed it", async () => {
    const { phone, draft, send } = await walk("no");
    await send({ optionIds: ["flood"] });
    await send({ kind: "freeText", text: "kemarin malam jam 9" });
    for (const optionIds of [["no"], ["cannotSend"]]) await send({ optionIds });
    const time = { kind: "dateTime", localDate: "2026-11-23", localTime: "21:00", zone: "WIB" };
    expect(draft().card).toMatchObject({ kind: "summary" });
    expect(JSON.stringify(draft().card)).toContain('"localTime":"21:00"');
    const sent = await phone.call("POST", `/drafts/${draft().draftId}/send`, sendBody(draft()));
    const { ticketNumber } = sent.json as { ticketNumber: string };
    const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticketNumber}`)).json);
    expect(report).toMatchObject({ emergency: { kind: "chat" }, hazardSubtype: "unknown", eventTime: time });
  });

  test("holds the words told in its chat as its chronology, on its summary and in its document too", async () => {
    const { phone, draft, send } = await walk("no");
    await send({ optionIds: ["buildingFire"] });
    for (const text of ["mobil damkar masuknya lewat gang masjid", "di dalam ada tabung gas banyak"])
      await send({ kind: "freeText", text });
    for (const optionIds of [["no"], ["cannotSend"]]) await send({ optionIds });
    const story = { text: "mobil damkar masuknya lewat gang masjid. di dalam ada tabung gas banyak." };
    const storyIn = (groups: SummaryCard["groups"]) =>
      groups[0]?.rows.find((one) => one.fieldId === "chronology")?.value;
    expect(storyIn((draft().card as SummaryCard).groups)).toMatchObject(story);
    const sent = await phone.call("POST", `/drafts/${draft().draftId}/send`, sendBody(draft()));
    const { ticketNumber } = sent.json as { ticketNumber: string };
    const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticketNumber}`)).json);
    expect(storyIn(report.groups)).toMatchObject(story);
    const paper = await phone.file(`/reports/${ticketNumber}/documents/1/pdf`);
    expect(pdfText(paper.bytes)).toContain("tabung gas banyak");
  });

  test("leaves the alarm once an officer opens it", async () => {
    const { phone, draft, send } = await walk("no");
    for (const optionIds of [["earthquake"], ["no"], ["cannotSend"]]) await send({ optionIds });
    const sent = await phone.call("POST", `/drafts/${draft().draftId}/send`, sendBody(draft()));
    const { ticketNumber } = sent.json as { ticketNumber: string };
    const listed = async () => (await emergencies()).some((one) => one.ticketNumber === ticketNumber);
    expect(await listed()).toBe(true);
    const summary = deskSummarySchema.parse((await desk().call("GET", "/desk/summary?status=closed")).json);
    expect(summary.emergencies.some((one) => one.ticketNumber === ticketNumber)).toBe(true);
    await desk().call("POST", `/desk/reports/${ticketNumber}/view`);
    expect(await listed()).toBe(false);
  });

  test("a draft already open becomes one, its answers kept; a known reporter starts one with one tap", async () => {
    const phone = browser(fetchApi);
    const number = freshNumber().typed;
    const first = await startDraft(phone, number);
    tick();
    const placed = await phone.call(
      "POST",
      `/drafts/${first.draftId}/turns`,
      turn(first, { villageCode: "11.08.03.2031" }),
    );
    expect(placed.draft.card.kind).toBe("neighbourhood");
    const again = await phone.call("POST", "/consent", { ...consentBody(number), emergency: true });
    expect(again.draft.draftId).toBe(first.draftId);
    // Read on every answer: the report draft runs the emergency's steps now.
    expect([placed.draft.flow, again.draft.flow, again.draft.step?.total]).toEqual(["report", "emergency", 5]);
    expect(again.draft.card).toMatchObject({ titleKey: "card.emergency.type.title" });
    const me = (await phone.call("GET", "/me")).json as { knownReporters: { profileId: string }[] };
    const started = await phone.call("POST", "/drafts", {
      profileId: me.knownReporters[0]?.profileId,
      replaceOpenDraft: true,
      emergency: true,
    });
    expect(started.status).toBe(201);
    const [row] = await query<{ fields: { emergency: unknown } }>`
      select fields from report_draft where id = ${(started.json as DraftBody).draftId}`;
    expect(row?.fields.emergency).toEqual({ victims: null });
  });
});

describe("'Lapor darurat' gone on with in the report begun before", () => {
  const goOn = (phone: Phone, draftId: string) => phone.call("POST", `/drafts/${draftId}/emergency`);

  test("it is that emergency from there, its answers kept, a step back too, and a second press changes nothing", async () => {
    const phone = browser(fetchApi);
    const first = await startDraft(phone, freshNumber().typed);
    tick();
    const path = `/drafts/${first.draftId}`;
    const placed = await phone.call("POST", `${path}/turns`, turn(first, { villageCode: "11.08.03.2031" }));
    const urgent = await goOn(phone, first.draftId);
    expect([urgent.status, placed.draft.flow, urgent.draft.flow]).toEqual([200, "report", "emergency"]);
    expect(urgent.draft.card).toMatchObject({ titleKey: "card.emergency.type.title" });
    expect((await goOn(phone, first.draftId)).draft.revision).toBe(urgent.draft.revision);
    tick();
    const told = await phone.call("POST", `${path}/turns`, turn(urgent.draft, { optionIds: ["flood"] }));
    expect(told.draft.card).toMatchObject({ titleKey: "card.emergency.victims.title" });
    let draft = told.draft;
    for (const kind of ["choice", "placeSearch"]) {
      tick();
      draft = (await phone.call("POST", `${path}/turns`, turn(draft, { kind: "back" }))).draft;
      expect([draft.card.kind, draft.flow]).toEqual([kind, "emergency"]);
    }
  });

  test("what was tapped of how it happened stays in it, on its summary and at the desk", async () => {
    const phone = browser(fetchApi);
    const first = await startDraft(phone, freshNumber().typed);
    const taps: Record<number, string> = { 3: "slowCreep", 4: "riverBlocked", 5: "stillMoving" };
    const { draft } = await walkTo(phone, first, "11.08.03.2031", {
      tick,
      stopAt: (one) => one.card.kind === "chronologyReview",
      overrides: {
        "choice:hazardType": () => ({ optionIds: ["landslide"] }),
        chronologyStep: (card) => ({ optionIds: [taps[(card as { step: number }).step]] }),
      },
    });
    const urgent = await goOn(phone, draft.draftId);
    const { draft: summary } = await walkTo(phone, urgent.draft, "11.08.03.2031", { tick });
    const story = {
      steps: [[], [], ["slowCreep"], ["riverBlocked"], ["stillMoving"]].map((optionIds, index) => ({
        step: index + 1,
        optionIds,
        otherText: null,
      })),
      text: expect.stringContaining("Longsor menyumbat sungai atau saluran air."),
    };
    const storyIn = (groups: SummaryCard["groups"]) =>
      groups.flatMap((group) => group.rows).find((one) => one.fieldId === "chronology")?.value;
    expect(summary.card).toMatchObject({ kind: "summary", emergency: {} });
    expect(storyIn((summary.card as SummaryCard).groups)).toMatchObject(story);
    const sent = await phone.call("POST", `/drafts/${summary.draftId}/send`, sendBody(summary));
    const { ticketNumber } = sent.json as { ticketNumber: string };
    const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticketNumber}`)).json);
    expect(storyIn(report.groups)).toMatchObject(story);
  });

  test("only on its own phone, as often as reports are opened; one cancelled stays as it is", async () => {
    const phone = browser(fetchApi);
    const draft = await startDraft(phone, freshNumber().typed);
    expect((await goOn(await boundPhone(), draft.draftId)).status).toBe(404);
    const key = await hmacKey(bindings.settings.keyHmacSecret, "address", addressBucket(phone.address) as string);
    const window = new Date(windowStart("clockHour", clock.now())).toISOString();
    await query`insert into rate_counter (limit_id, subject_key, window_start, count)
      values ('address.draftReads', ${key}, ${window}, 100000)
      on conflict (limit_id, subject_key, window_start) do update set count = excluded.count`;
    expect((await goOn(phone, draft.draftId)).status).toBe(429);
    await query`delete from rate_counter where subject_key = ${key}`;
    const asked = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, { kind: "cancel" }));
    await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(asked.draft, { kind: "confirm" }));
    const left = await goOn(phone, draft.draftId);
    expect([left.status, left.draft.card.kind]).toEqual([200, "cancelled"]);
  });
});

describe("the desk's alarm", () => {
  test("is a regional account's own: another region's emergency never shows", async () => {
    const phone = await boundPhone();
    const { ticketNumber } = (await tap(phone)).json as { ticketNumber: string };
    const has = (list: { ticketNumber: string }[]) => list.some((one) => one.ticketNumber === ticketNumber);
    expect(has(await emergencies(signedIn(3)))).toBe(true);
    expect(has(await emergencies(signedIn(4)))).toBe(false);
  });

  test("gives each sender one place, tells how many ring in all, and the list it leads to holds every one", async () => {
    await query`update ticket set status = 'seen'`;
    await query`update report set news_alarm_at = null`;
    const told = async () => {
      const answer = deskEmergenciesSchema.parse((await desk().call("GET", "/desk/emergencies")).json);
      const summary = deskSummarySchema.parse((await desk().call("GET", "/desk/summary")).json);
      expect(summary).toMatchObject(answer);
      const { items } = deskQueueSchema.parse((await desk().call("GET", "/desk/reports?has=ringing")).json);
      const tickets = (list: readonly { ticketNumber: string }[]) => list.map((one) => one.ticketNumber);
      return { bar: tickets(answer.emergencies), ringing: answer.ringing, list: tickets(items) };
    };
    expect(await told()).toEqual({ bar: [], ringing: { total: 0, lesser: 0 }, list: [] });
    const sent = async (phone: Phone) => {
      clock.advance(31 * 60_000);
      return ((await tap(phone)).json as { ticketNumber: string }).ticketNumber;
    };
    const [real, busy] = [await boundPhone(), await boundPhone()];
    const first = await sent(real);
    const [early, late] = [await sent(busy), await sent(busy)];
    expect(await told()).toEqual({
      bar: [late, first],
      ringing: { total: 3, lesser: 0 },
      list: [late, early, first],
    });
    // Another number typed on the same phone is the same sender still.
    await query`update report set number_key = 'another' where ticket_number = ${late}`;
    expect((await told()).bar).toEqual([late, first]);
    // Signed in, a sender is the number, wherever the account was opened.
    await query`update report set owner_slot = 'session' where ticket_number in (${late}, ${early})`;
    expect((await told()).bar).toEqual([late, early, first]);
    // A landslide that rings for less comes after every life at risk, and is never the place of one who told both.
    await query`update report set emergency = null, emergency_victims = null, alarm = 'gps' where ticket_number = ${late}`;
    expect(await told()).toEqual({
      bar: [early, first, late],
      ringing: { total: 3, lesser: 1 },
      list: [early, first, late],
    });
    await query`update report set owner_slot = (select owner_slot from report where ticket_number = ${first})
      where ticket_number = ${late}`;
    expect((await told()).bar).toEqual([early, first]);
    // News of a life at risk brings it to the front, by the time of the news.
    await query`update report set news_alarm_at = ${new Date(clock.now())} where ticket_number = ${late}`;
    expect(await told()).toEqual({ bar: [late, early], ringing: { total: 3, lesser: 0 }, list: [late, early, first] });
    // Opened, it is in neither, and its sender's other one takes the place.
    await query`update report set news_alarm_at = null where ticket_number = ${late}`;
    await query`update ticket set status = 'seen' where ticket_number = ${late}`;
    expect(await told()).toEqual({ bar: [early, first], ringing: { total: 2, lesser: 0 }, list: [early, first] });
  });

  test("shows 20 at most, the newest, and counts the rest", async () => {
    await query`update ticket set status = 'seen'`;
    const phone = await boundPhone();
    const tickets: string[] = [];
    for (let one = 0; one < 21; one += 1) {
      clock.advance(9 * 3_600_000);
      tickets.unshift(((await tap(phone)).json as { ticketNumber: string }).ticketNumber);
      await query`update report set owner_slot = ${`phone-${one}`} where ticket_number = ${tickets[0]}`;
    }
    const answer = deskEmergenciesSchema.parse((await desk().call("GET", "/desk/emergencies")).json);
    expect(answer.emergencies.map((one) => one.ticketNumber)).toEqual(tickets.slice(0, 20));
    expect(answer.ringing).toEqual({ total: 21, lesser: 0 });
  });

  test("gives each village a place before any village gets a second", async () => {
    await query`update ticket set status = 'seen'`;
    const phone = await boundPhone();
    const tickets: string[] = [];
    for (let one = 0; one < 22; one += 1) {
      clock.advance(9 * 3_600_000);
      tickets.unshift(((await tap(phone)).json as { ticketNumber: string }).ticketNumber);
      await query`update report set owner_slot = ${`village-${one}`} where ticket_number = ${tickets[0]}`;
    }
    // The oldest two come from villages of their own.
    const [second, first] = [tickets[20] as string, tickets[21] as string];
    await query`update report set village_code = '11.01.01.0001' where ticket_number = ${second}`;
    await query`update report set village_code = '11.01.01.0002' where ticket_number = ${first}`;
    const answer = deskEmergenciesSchema.parse((await desk().call("GET", "/desk/emergencies")).json);
    expect(answer.emergencies.map((one) => one.ticketNumber)).toEqual([...tickets.slice(0, 18), second, first]);
    expect(answer.ringing).toEqual({ total: 22, lesser: 0 });
  });

  test("is read by staff alone, 400 times an hour", async () => {
    expect((await browser(fetchApi).call("GET", "/desk/emergencies")).status).toBe(401);
    const key = await hmacKey(bindings.settings.keyHmacSecret, "subject", "staff:staff-desk-1");
    const window = new Date(windowStart("clockHour", clock.now())).toISOString();
    await query`insert into rate_counter (limit_id, subject_key, window_start, count) values ('desk.alarm', ${key}, ${window}, 400)
      on conflict (limit_id, subject_key, window_start) do update set count = excluded.count`;
    expect((await desk().call("GET", "/desk/emergencies")).error.error.code).toBe("limit.desk.alarm");
    await query`delete from rate_counter where subject_key = ${key}`;
  });
});
