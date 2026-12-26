import { describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import { type DeskReport, deskReportSchema } from "../../contract/desk";
import type { DraftBody } from "../../contract/draft";
import { ownReportDetailSchema } from "../../contract/ownReport";
import type { Database } from "../../platform/database";
import { browser, freshNumber, manualClock, query, testBindings, testDatabase } from "../../testing/api";
import { pdfText } from "../../testing/documents";
import { exifDateTime } from "../../testing/jpegs";
import { cameraJpeg } from "../../testing/photoBase";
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
const followUpOf = (draft: DraftBody) => (draft.card.kind === "summary" ? draft.card.followUp : null);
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

describe("the steps a draft tells", () => {
  test("a report counts its six steps from the place on, never going back while it moves forward", async () => {
    db = testDatabase();
    const phone = browser(fetchApi);
    const started = await startDraft(phone, freshNumber().typed);
    const seen: (DraftBody["step"] & object)["n"][] = [];
    const { draft } = await walkTo(phone, started, VILLAGE, {
      tick,
      stopAt: (one) => {
        expect([one.flow, one.step?.total]).toEqual(["report", 6]);
        seen.push(one.step?.n ?? 0);
        return one.card.kind === "summary";
      },
    });
    expect(seen[0]).toBe(2);
    expect(seen.at(-1)).toBe(6);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(new Set(seen)).toEqual(new Set([2, 3, 4, 5, 6]));
    expect(draft.step).toEqual({ key: "send", n: 6, total: 6 });
  });
});

describe("what stands in the way of news", () => {
  test("a report's page names its number's open draft: none, its own news, or another draft", async () => {
    const { phone, ticket } = await sentReport();
    const open = async () => {
      const detail = await own(phone, ticket);
      return detail.followUp.state === "open" ? detail.followUp.openDraft : "closed";
    };
    const first = await own(phone, ticket);
    expect(first.maskedNumber).toMatch(/^0\d{3}\*{4}\d{4}$/);
    expect(await open()).toBeNull();
    const news = await opened(phone, ticket);
    expect(await open()).toMatchObject({ draftId: news.draftId, kind: "news", followUpOf: ticket });
    // The same number's report draft, and its kind on the device's list too.
    tick();
    const me = (await phone.call("GET", "/me")).json as { knownReporters: { profileId: string }[] };
    const other = await phone.call("POST", "/drafts", {
      profileId: me.knownReporters[0]?.profileId,
      replaceOpenDraft: true,
    });
    expect(await open()).toMatchObject({ draftId: other.draft.draftId, kind: "report", followUpOf: null });
    const listed = (await phone.call("GET", "/me")).json as { knownReporters: { openDraft: { kind: string } }[] };
    expect(listed.knownReporters[0]?.openDraft.kind).toBe("report");
    // Past its 24 hours it stands in nobody's way.
    clock.advance(25 * 3_600_000);
    expect(await open()).toBeNull();
  });
});

describe("news for a sent report", () => {
  test("told in words it becomes version 2 with its quote, its change listed and the first version unchanged", async () => {
    const { phone, ticket } = await sentReport();
    const before = await versions(ticket);
    const draft = await opened(phone, ticket);
    // News opens on its review and comes back to it: no step count.
    expect(draft).toMatchObject({ state: "summary", followUpOf: ticket, canGoBack: false, flow: "news", step: null });
    expect(draft.card).toMatchObject({
      titleKey: "card.followUp.title",
      params: { ticketNumber: ticket },
      followUp: { ticketNumber: ticket, changes: [], mayAddPhotos: true },
    });
    const told = await say(phone, draft, "dua orang meninggal");
    expect(followUpOf(told)?.changes).toMatchObject([
      { fieldId: "dead", from: null, to: { state: "value", value: { count: 2 } } },
    ]);

    const sent = await send(phone, told);
    expect(sent.status, JSON.stringify(sent.json)).toBe(201);
    expect(sent.json).toMatchObject({ ticketNumber: ticket });
    const after = await versions(ticket);
    expect(after.map((one) => one.version)).toEqual([1, 2]);
    expect(after[0]).toEqual(before[0]);
    expect(after[1]?.fields.dead).toMatchObject({ value: 2, quote: "dua orang meninggal" });

    const report = await read(ticket);
    const row = report.history.at(-1);
    expect(row).toMatchObject({ status: "new", actor: null, event: "followUp", detail: { version: 2 } });
    expect(report.history).toHaveLength(2);
    expect(report.reporterWords.at(-1)?.text).toBe("dua orang meninggal");
    expect(report.impact.dead).toBe(2);
    const pdf = pdfText((await phone.file(`/reports/${ticket}/documents/2/pdf`)).bytes);
    expect(pdf).toContain("Isian Semula Menjadi Meninggal belum didata 2 orang Bencana");
    expect((await own(phone, ticket)).versions[0]).toMatchObject({ version: 2, madeBy: "reporter" });

    // The draft is over: it tells of its report, and a retry makes nothing more.
    const ended = await phone.call("GET", `/drafts/${draft.draftId}`);
    expect(ended.draft.card).toMatchObject({ kind: "followUpEnded", outcome: "sent", ticketNumber: ticket });
    expect((await send(phone, told)).status).toBe(200);
    expect(await versions(ticket)).toHaveLength(2);
  });

  test("a group of BPBD's their own words told is listed, to put right before it is sent", async () => {
    const { phone, ticket } = await sentReport();
    let draft = await say(phone, await opened(phone, ticket), "ada 40 orang mengungsi");
    const listed = draft.card.kind === "summary" ? draft.card.groups.map((group) => group.groupId) : [];
    expect(listed).toEqual(["event", "victims", "rescue", "displacement", "needs"]);
    draft = await taken(phone, draft, { kind: "editGroup", groupId: "displacement" });
    expect(draft.card).toMatchObject({ kind: "numberForm" });
  });

  test("a group picked asks only what may change, never the hazard, the place or the time", async () => {
    const { phone, ticket } = await sentReport();
    let draft = await opened(phone, ticket);
    const groups = draft.card.kind === "summary" ? draft.card.groups : [];
    expect(groups.find((group) => group.groupId === "event")?.rows.map((row) => row.fieldId)).toEqual(["chronology"]);
    draft = await taken(phone, draft, { kind: "editGroup", groupId: "event" });
    expect(draft.card.kind).toBe("chronologyStep");
    draft = await taken(phone, draft, { kind: "back" });
    // BPBD's groups are not the reporter's to pick.
    expect(groups.map((group) => group.groupId)).toEqual(["event", "victims", "rescue", "needs"]);
    draft = await taken(phone, draft, { kind: "editGroup", groupId: "needs" });
    expect(draft.card).toMatchObject({ kind: "multiChoice", fieldId: "urgentNeeds" });
    draft = await taken(phone, draft, { optionIds: ["drinkingWater"] });
    expect(followUpOf(draft)?.changes.map((change) => change.fieldId)).toEqual(["urgentNeeds"]);
    expect((await send(phone, draft)).status).toBe(201);
    const [, second] = await versions(ticket);
    expect(second?.fields).toMatchObject({ urgentNeeds: { value: { optionIds: ["drinkingWater"] } } });
  });

  test("a correction an officer made meanwhile is kept; a check on the older values is refused", async () => {
    const { phone, ticket } = await sentReport();
    const draft = await say(phone, await opened(phone, ticket), "30 orang mengungsi");
    await onDesk(ticket, "view");
    await onDesk(ticket, "checks", { result: "partly", note: "Dicek ke desa", boxes: { dead: "1" } });
    const stale = await read(ticket);
    expect((await send(phone, draft)).status).toBe(201);
    const [, , third] = await versions(ticket);
    expect(third?.fields).toMatchObject({ dead: { value: 1, origin: "officer" }, displacedPeople: { value: 30 } });
    const late = await desk().call("POST", `/desk/reports/${ticket}/checks`, {
      result: "partly",
      note: "Dicek lagi",
      boxes: { dead: "4" },
      revision: stale.revision,
    });
    expect(late.status).toBe(409);
    expect(await versions(ticket)).toHaveLength(3);
  });

  test("some of the missing found leave the figure sent unsure at the desk, unless an officer checked it", async () => {
    const { phone, ticket } = await sentReport();
    const news = async (text: string) => {
      const draft = await say(phone, await opened(phone, ticket), text);
      expect((await send(phone, draft)).status).toBe(201);
      return draft;
    };
    await news("3 orang hilang");
    expect((await read(ticket)).impact.missing).toBe(3);
    const found = await news("1 dari 3 yang hilang sudah ketemu");
    expect(followUpOf(found)?.changes.find((one) => one.fieldId === "missing")).toMatchObject({
      from: { value: { count: 3 } },
      to: { state: "confirmedUnknown", value: null },
    });
    const report = await read(ticket);
    expect(report.impact.missing).toBeNull();
    expect((await versions(ticket)).at(-1)?.fields).toMatchObject({
      victims: { value: "yes" },
      missing: { state: "confirmedUnknown", quote: "1 dari 3 yang hilang sudah ketemu" },
    });
    await news("4 orang hilang");
    await onDesk(ticket, "view");
    await onDesk(ticket, "checks", { result: "partly", note: "Dicek ke desa", boxes: { missing: "2" } });
    expect(followUpOf(await news("1 yang hilang sudah ketemu"))?.changes.map((one) => one.fieldId)).toEqual([
      "chronology",
    ]);
    expect((await read(ticket)).impact.missing).toBe(2);
  });

  test("photos join the report, counted with the version they came with", async () => {
    const { phone, ticket } = await sentReport();
    let draft = await opened(phone, ticket);
    draft = await taken(phone, draft, { kind: "editGroup", groupId: "photos" });
    expect(draft).toMatchObject({ state: "photos", card: { kind: "photos", max: 10 } });
    const form = new FormData();
    const photo = cameraJpeg({ make: "Uji", model: "Kamera", dateTime: exifDateTime(clock.now() - 20_000, 420) });
    form.set("photo", new File([new Uint8Array(photo)], "foto.jpg", { type: "image/jpeg" }));
    form.set("revision", String(draft.revision));
    form.set("turnKey", crypto.randomUUID());
    for (const name of ["lat", "lon", "accuracy", "readAt"]) form.set(name, "");
    draft = (await phone.upload(`/drafts/${draft.draftId}/photos`, form)).draft;
    draft = await taken(phone, draft, { optionIds: ["continue"] });
    expect(draft.card).toMatchObject({ kind: "summary", photos: { count: 1 }, followUp: { changes: [] } });
    expect((await send(phone, draft)).status).toBe(201);
    const report = await read(ticket);
    expect([report.photos.length, report.photoCount]).toEqual([1, 1]);
    expect((await desk().file(`/desk/photos/${report.photos[0]?.photoId}`)).status).toBe(200);
    const first = pdfText((await phone.file(`/reports/${ticket}/documents/1/pdf`)).bytes);
    expect(first).toContain("Pelapor tidak mengirim foto.");
    const second = pdfText((await phone.file(`/reports/${ticket}/documents/2/pdf`)).bytes);
    expect(second).toContain("Tidak ada isian yang berubah. 1 foto baru.");
    expect(second).toContain("Foto 1.");
  });

  test("a report holds twenty photos at most", async () => {
    const { phone, ticket } = await sentReport();
    const [report] = await query<{ draft_id: string }>`select draft_id from report where ticket_number = ${ticket}`;
    const add = async (n: number) => {
      for (let i = 0; i < n; i += 1)
        await query`insert into draft_photo (id, draft_id, store_key, bytes, badge, far, taken_at, time_source, received_at)
          values (${crypto.randomUUID()}, ${report?.draft_id}, ${crypto.randomUUID()}, 1000, 'none', false,
            ${new Date(clock.now())}, 'upload', ${new Date(clock.now())})`;
    };
    await add(19);
    let draft = await opened(phone, ticket);
    draft = await taken(phone, draft, { kind: "editGroup", groupId: "photos" });
    expect(draft.card).toMatchObject({ kind: "photos", max: 1 });
    const upload = async () => {
      tick();
      const form = new FormData();
      const photo = cameraJpeg({ make: "Uji", model: "Kamera", dateTime: exifDateTime(clock.now() - 20_000, 420) });
      form.set("photo", new File([new Uint8Array(photo)], "foto.jpg", { type: "image/jpeg" }));
      form.set("revision", String(draft.revision));
      form.set("turnKey", crypto.randomUUID());
      for (const name of ["lat", "lon", "accuracy", "readAt"]) form.set(name, "");
      return phone.upload(`/drafts/${draft.draftId}/photos`, form);
    };
    const kept = await upload();
    expect(kept.status).toBe(200);
    draft = kept.draft;
    const refused = await upload();
    expect([refused.status, refused.error.fields[0]?.copyKey]).toEqual([422, "fieldError.photo.tooMany"]);
    draft = await taken(phone, draft, { optionIds: ["continue"] });
    expect(followUpOf(draft)?.mayAddPhotos).toBe(false);
  });

  test("words that change no answer are news of their own: Sigap says they are kept, and they are sent and shown", async () => {
    const { phone, ticket } = await sentReport();
    const draft = await say(phone, await opened(phone, ticket), "air sudah mulai surut, tetapi listrik masih padam");
    expect(draft.transcript.filter((line) => line.speaker === "assistant").at(-2)).toMatchObject({
      copyKey: "reply.kept",
    });
    const added = "air sudah mulai surut, tetapi listrik masih padam.";
    expect(followUpOf(draft)?.changes.map(({ fieldId }) => fieldId)).toEqual(["chronology"]);
    expect(JSON.stringify(followUpOf(draft)?.changes[0]?.to)).toContain(added);
    expect((await send(phone, draft)).status).toBe(201);
    expect(await versions(ticket)).toHaveLength(2);
    expect(JSON.stringify((await read(ticket)).versions)).toContain(added);
    // Told again once sent, words are told again: the officers read when.
    expect((await send(phone, await say(phone, await opened(phone, ticket), "listrik masih padam"))).status).toBe(201);
    expect(await versions(ticket)).toHaveLength(3);
  });

  test("what is wrong with the sent report, or that it is over, is news in the shortest words", async () => {
    const { phone, ticket } = await sentReport();
    let draft = await opened(phone, ticket);
    const answered = () => draft.transcript.at(-2);
    draft = await say(phone, draft, "ok");
    expect(answered()).toMatchObject({ copyKey: "error.followUp.nothingNew" });
    for (const text of ["lokasinya salah", "belum selesai"]) draft = await say(phone, draft, text);
    expect(followUpOf(draft)?.changes.map(({ fieldId }) => fieldId)).toEqual(["chronology"]);
    draft = await say(phone, draft, "kirim");
    expect(answered()).toMatchObject({ copyKey: "reply.pressSendNews", params: { button: "card.followUp.send" } });
    expect((await send(phone, draft)).status).toBe(201);
    expect(JSON.stringify((await versions(ticket)).at(-1)?.fields.chronology)).toContain(
      "lokasinya salah. belum selesai.",
    );
  });

  test("a line that tells of people and of a photo to come is news in words, then opens the photos", async () => {
    const { phone, ticket } = await sentReport();
    let draft = await say(phone, await opened(phone, ticket), "Ada 2 orang tertimbun di sini, saya kirim foto");
    while (draft.card.kind === "choice") draft = await taken(phone, draft, { optionIds: ["unknown"] });
    expect(draft.card.kind).toBe("photos");
    draft = await taken(phone, draft, { optionIds: ["cannotSend"] });
    expect((await send(phone, draft)).status).toBe(201);
    expect(JSON.stringify((await read(ticket)).versions)).toContain("Ada 2 orang tertimbun di sini, saya kirim foto.");
  });

  test("nothing new is nothing sent: an empty box changes nothing", async () => {
    const { phone, ticket } = await sentReport();
    let draft = await say(phone, await opened(phone, ticket), "dua orang meninggal");
    expect((await send(phone, draft)).status).toBe(201);
    draft = await opened(phone, ticket);
    draft = await taken(phone, draft, { kind: "editGroup", groupId: "victims" });
    draft = await taken(phone, draft, { optionIds: ["yes"] });
    // The figure the words told comes back to be put right; left empty it takes nothing back.
    expect(draft.card).toMatchObject({ kind: "numberForm", groupId: "victims" });
    draft = await taken(phone, draft, { values: { dead: "" } });
    expect(followUpOf(draft)?.changes).toEqual([]);
    const answer = await send(phone, draft);
    expect([answer.status, answer.error.error.code]).toEqual([422, "followUp.nothingNew"]);
    expect(answer.error.draft?.draftId).toBe(draft.draftId);
    expect(await versions(ticket)).toHaveLength(2);
  });

  test("news an officer has already put right the same way is nothing new", async () => {
    const { phone, ticket } = await sentReport();
    const draft = await say(phone, await opened(phone, ticket), "dua orang meninggal");
    await onDesk(ticket, "view");
    await onDesk(ticket, "checks", { result: "partly", note: "Dicek ke desa", boxes: { dead: "2" } });
    expect((await send(phone, draft)).error.error.code).toBe("followUp.nothingNew");
    expect(await versions(ticket)).toHaveLength(2);
  });

  test("a one-tap report may still be told its hazard, which the desk then shows", async () => {
    const { phone } = await sentReport();
    const tap = await phone.call("POST", "/emergencies", { lat: 5.14705, lon: 97.0482, accuracyM: 20 });
    expect(tap.status, JSON.stringify(tap.json)).toBe(201);
    const { ticketNumber: ticket } = tap.json as { ticketNumber: string };
    // Words of someone dead answer "Ada korban?" and ask who is trapped and who needs help.
    let draft = await say(phone, await opened(phone, ticket), "dua orang meninggal");
    expect(draft.card).toMatchObject({ kind: "choice", fieldId: "trapped" });
    ({ draft } = await walkTo(phone, draft, VILLAGE, { tick }));
    expect((await send(phone, draft)).status).toBe(201);
    expect((await read(ticket)).hazardType).toBe("other");
    draft = await opened(phone, ticket);
    draft = await taken(phone, draft, { kind: "editGroup", groupId: "event" });
    expect(draft.card).toMatchObject({ kind: "choice", fieldId: "hazardType" });
    draft = await taken(phone, draft, { optionIds: ["flood"] });
    expect(draft.card).toMatchObject({ kind: "choice", fieldId: "hazardSubtype" });
    ({ draft } = await walkTo(phone, draft, VILLAGE, { tick }));
    expect(
      followUpOf(draft)
        ?.changes.map((change) => change.fieldId)
        .slice(0, 3),
    ).toEqual(["hazardType", "hazardSubtype", "chronology"]);
    expect((await send(phone, draft)).status).toBe(201);
    const report = await read(ticket);
    expect([report.hazardType, report.emergency?.kind]).toEqual(["flood", "oneTap"]);
    expect((await own(phone, ticket)).tracking.hazardType).toBe("flood");
  });

  test("a story told of a one-tap report that names no kind of disaster opens at the desk and on the reporter's page", async () => {
    const phone = (await sentReport()).phone;
    const tap = await phone.call("POST", "/emergencies", { lat: 5.14705, lon: 97.0482, accuracyM: 20 });
    const { ticketNumber: ticket } = tap.json as { ticketNumber: string };
    const words = "warga berkumpul di lapangan depan masjid";
    let draft = await say(phone, await opened(phone, ticket), words);
    ({ draft } = await walkTo(phone, draft, VILLAGE, { tick }));
    expect((await send(phone, draft)).status).toBe(201);
    const chronology = { value: { kind: "chronology", hazardType: null, text: `${words}.` } };
    const event = (await read(ticket)).groups.find((group) => group.groupId === "event");
    expect(event?.rows.find((row) => row.fieldId === "chronology")).toMatchObject(chronology);
    expect((await own(phone, ticket)).versions[0]?.changes[0]).toMatchObject({ fieldId: "chronology", to: chronology });
  });

  test("news is dropped after a confirm that names its report, which stays as it was", async () => {
    const { phone, ticket } = await sentReport();
    let draft = await say(phone, await opened(phone, ticket), "dua orang meninggal");
    draft = await taken(phone, draft, { kind: "cancel" });
    expect(draft.card).toMatchObject({
      kind: "confirm",
      confirmId: "cancelFollowUp",
      params: { ticketNumber: ticket },
    });
    draft = await taken(phone, draft, { kind: "confirm" });
    expect(draft.card).toMatchObject({ kind: "followUpEnded", outcome: "cancelled" });
    expect(await versions(ticket)).toHaveLength(1);
    // It may be started again.
    expect((await opened(phone, ticket)).draftId).not.toBe(draft.draftId);
  });
});
