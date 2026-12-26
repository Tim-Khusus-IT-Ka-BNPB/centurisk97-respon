import { beforeAll, describe, expect, test } from "vitest";
import type { Card } from "../../contract/card";
import type { DraftBody } from "../../contract/draft";
import { PRIVACY } from "../../domain/privacy";
import { browser, freshNumber, manualClock, query, testBindings } from "../../testing/api";
import { turn, walkTo } from "../../testing/walk";
import { api } from "../app";

const clock = manualClock("2026-11-23T03:00:00.000Z");
const { bindings } = testBindings({}, { clock });
const fetchApi = (request: Request) => api.app.fetch(request, bindings);
const tick = () => clock.advance(4000);

let village = "";
beforeAll(async () => {
  const [first] = await query<{ code: string }>`
    select v.code from place_village v join place_snapshot s on s.id = v.snapshot_id and s.active
    where v.search_text like '%sukamaju%' order by v.code limit 1`;
  village = (first as { code: string }).code;
});

async function start() {
  const phone = browser(fetchApi);
  const answer = await phone.call("POST", "/consent", {
    role: "citizen",
    name: "Uji Satu",
    number: freshNumber().typed,
    privacyVersion: PRIVACY.version,
    agree: true,
  });
  return { phone, draft: answer.draft };
}

const isCard = (kind: string, fieldId?: string) => (draft: DraftBody) =>
  draft.card.kind === kind &&
  (fieldId === undefined ||
    ("fieldId" in draft.card && draft.card.fieldId === fieldId) ||
    ("groupId" in draft.card && draft.card.groupId === fieldId));
const post = (phone: ReturnType<typeof browser>, draft: DraftBody, body: Record<string, unknown>) =>
  phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, body));
const rows = (card: Card) => (card.kind === "summary" ? card.groups.flatMap((group) => group.rows) : []);
const _row = (card: Card, fieldId: string) => rows(card).find((entry) => entry.fieldId === fieldId);

async function storedFields(draftId: string) {
  const [stored] = await query<{
    fields: { states: Record<string, unknown> } | null;
  }>`select fields from report_draft where id = ${draftId}`;
  return stored?.fields?.states ?? null;
}

describe("an answer written in the message box", () => {
  test("words that are a button of the card answer it, and stand in the conversation as its press", async () => {
    const { phone, draft } = await start();
    const place = await post(phone, draft, { villageCode: village });
    const typed = await post(phone, place.draft, { kind: "freeText", text: "Gak tau" });
    expect(typed.status).toBe(200);
    expect(typed.draft.card.kind).not.toBe("neighbourhood");
    expect((await storedFields(draft.draftId))?.neighbourhood).toEqual({
      state: "confirmedUnknown",
      origin: "tappedOption",
    });
    const line = (draft: DraftBody) => draft.transcript.findLast((one) => one.speaker === "reporter");
    const pressed = { textMasked: "Tidak tahu", parts: [{ labelKey: "common.unknown" }] };
    expect(line(typed.draft)).toMatchObject(pressed);
    const read = async () => line((await phone.call("GET", `/drafts/${draft.draftId}`)).draft);
    expect(await read()).toMatchObject(pressed);
    // A village's name is the same in every language, and a line from before its parts were kept has none.
    expect(line(place.draft)).not.toHaveProperty("parts");
    await query`update draft_message set params = null where draft_id = ${draft.draftId} and speaker = 'reporter'`;
    expect(await read()).not.toHaveProperty("parts");
    expect(await read()).toMatchObject({ textMasked: "Tidak tahu" });
  });

  test("an RT and RW written out fill their boxes", async () => {
    const { phone, draft } = await start();
    const place = await post(phone, draft, { villageCode: village });
    await post(phone, place.draft, { kind: "freeText", text: "RT 3 RW 5" });
    expect((await storedFields(draft.draftId))?.neighbourhood).toEqual({
      state: "value",
      value: { rt: "3", rw: "5" },
      origin: "boxEntry",
    });
  });
});

describe("revision and turn key", () => {
  test("an older tab is refused saying the draft changed and is shown the current card", async () => {
    const { phone, draft } = await start();
    const moved = await post(phone, draft, { villageCode: village });
    const stale = await post(phone, draft, { villageCode: village });
    expect(stale.status).toBe(409);
    expect(stale.error.error.code).toBe("draft.changed");
    expect(stale.error.draft?.card.kind).toBe("neighbourhood");
    expect(stale.error.draft?.revision).toBe(moved.draft.revision);
  });

  test("two turns at once on one revision: one is stored, the other is told the draft changed", async () => {
    const { phone, draft } = await start();
    const answers = await Promise.all([
      post(phone, draft, { villageCode: village }),
      post(phone, draft, { villageCode: village }),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    const [stored] = await query<{ revision: number }>`select revision from report_draft where id = ${draft.draftId}`;
    expect(stored?.revision).toBe(draft.revision + 1);
  });

  test("two sends of one key at once are one turn: the limits count it once and both get its answer", async () => {
    const { phone, draft } = await start();
    const counted = async () => {
      const [sum] = await query<{ n: number }>`
        select coalesce(sum(count), 0)::int as n from rate_counter where limit_id = 'message.minute'`;
      return sum?.n ?? 0;
    };
    const before = await counted();
    const body = turn(draft, { villageCode: village });
    const [one, two] = await Promise.all([
      phone.call("POST", `/drafts/${draft.draftId}/turns`, body),
      phone.call("POST", `/drafts/${draft.draftId}/turns`, body),
    ]);
    expect([one.status, two.status]).toEqual([200, 200]);
    expect(two.json).toEqual(one.json);
    expect((await counted()) - before).toBe(1);
  });

  test("the same key and body replays the stored reply; the same key with another body is refused", async () => {
    const { phone, draft } = await start();
    const body = turn(draft, { villageCode: village });
    const first = await phone.call("POST", `/drafts/${draft.draftId}/turns`, body);
    const again = await phone.call("POST", `/drafts/${draft.draftId}/turns`, body);
    expect(again.status).toBe(200);
    expect(again.json).toEqual(first.json);
    const other = await phone.call("POST", `/drafts/${draft.draftId}/turns`, { ...body, villageCode: "11.08.01.2099" });
    // The first answer stands, and the page is moved on to the newest question with the draft as it is.
    expect(other.status).toBe(409);
    expect(other.error.error.code).toBe("turn.keyReused");
    expect(other.error.draft?.revision).toBe(first.draft.revision);
  });

  test("an option the card does not hold, or an answer to an old card id, is told the draft changed", async () => {
    const { phone, draft } = await start();
    const { draft: hazard } = await walkTo(phone, draft, village, { tick, stopAt: isCard("choice", "hazardType") });
    expect((await post(phone, hazard, { optionIds: ["rahasia"] })).status).toBe(409);
    expect((await post(phone, hazard, { optionIds: ["flood"], cardId: "c-0" })).status).toBe(409);
  });
});

test("a message with nothing in it is refused at the box: no line is drawn and the question stays", async () => {
  const { phone, draft } = await start();
  for (const text of ["", "  \n ", "\u200b"]) {
    const empty = await post(phone, draft, { kind: "freeText", text });
    expect(empty.status).toBe(422);
    expect(empty.error.fields).toEqual([
      { fieldId: "text", copyKey: "fieldError.required", params: { label: "chat.box.label" } },
    ]);
    expect(empty.error.draft?.revision).toBe(draft.revision);
    expect(empty.error.draft?.transcript).toEqual(draft.transcript);
  }
});

describe("kembali", () => {
  test("at the subtype after Banjir it shows the hazard type question again with no type stored", async () => {
    const { phone, draft } = await start();
    const { draft: hazard } = await walkTo(phone, draft, village, { tick, stopAt: isCard("choice", "hazardType") });
    const subtype = await post(phone, hazard, { optionIds: ["flood"] });
    expect(subtype.draft.card.kind === "choice" && subtype.draft.card.fieldId).toBe("hazardSubtype");
    const back = await post(phone, subtype.draft, { kind: "freeText", text: "kembali" });
    expect(back.draft.card.kind === "choice" && back.draft.card.fieldId).toBe("hazardType");
    expect((await storedFields(draft.draftId))?.hazardType).toBeUndefined();
  });

  test("with no answer yet it says there is nothing to undo", async () => {
    const { phone, draft } = await start();
    const back = await post(phone, draft, { kind: "back" });
    expect(back.status).toBe(422);
    expect(back.error.error).toEqual({ code: "draft.nothingToUndo", copyKey: "error.draft.nothingToUndo", params: {} });
    expect(back.error.draft?.card.kind).toBe("placeSearch");
  });

  test("goes back 12 steps at most, then says the limit", async () => {
    const { phone, draft } = await start();
    const { draft: far } = await walkTo(phone, draft, village, { tick });
    let current = far;
    for (let step = 0; step < 12; step += 1) {
      tick();
      const back = await post(phone, current, { kind: "back" });
      expect(back.status).toBe(200);
      current = back.draft;
    }
    tick();
    const limit = await post(phone, current, { kind: "back" });
    expect(limit.error.error.code).toBe("draft.backLimit");
  });
});

describe("words to Sigap himself", () => {
  test("are answered on the review and at the photos, and never told to the officers", async () => {
    const { phone, draft } = await start();
    const { draft: photos } = await walkTo(phone, draft, village, { tick, stopAt: isCard("photos") });
    const before = await storedFields(draft.draftId);
    const nodded = await post(phone, photos, { kind: "freeText", text: "ok" });
    expect(nodded.draft.card.kind).toBe("photos");
    expect(nodded.draft.transcript.slice(-3)).toMatchObject([
      { speaker: "reporter", textMasked: "ok" },
      { copyKey: "reply.stillOpen" },
      { cardKind: "photos" },
    ]);
    const none = await post(phone, nodded.draft, { kind: "freeText", text: "saya tidak punya foto" });
    expect(none.draft.card.kind).toBe("summary");
    tick();
    const lines = ["sudah benar", "kirim laporan ini", "Terima kasih banyak", "kirim"];
    let current = none.draft;
    for (const text of lines) {
      tick();
      current = (await post(phone, current, { kind: "freeText", text })).draft;
      expect(current.card.kind).toBe("summary");
      expect(current.transcript.at(-2)).toMatchObject({
        copyKey: "reply.pressSend",
        params: { button: "card.summary.send" },
      });
    }
    expect(await storedFields(draft.draftId)).toEqual(before);
    expect(JSON.stringify(current.transcript)).not.toContain("reply.kept");
  });

  test("what says that something is wrong on the review is the story's, and what has an Ubah opens as it does", async () => {
    const { phone, draft } = await start();
    const { draft: summary } = await walkTo(phone, draft, village, { tick });
    const told: string[] = [];
    let current = summary;
    for (const text of ["lokasinya salah pak", "ubah lokasi"]) {
      tick();
      current = (await post(phone, current, { kind: "freeText", text })).draft;
      expect(current.card.kind).toBe("summary");
      expect(JSON.stringify(current.transcript.slice(-3))).not.toMatch(/pressSend|refusal/);
      told.push(text);
      const story = JSON.stringify((await storedFields(draft.draftId))?.chronology);
      for (const line of told) expect(story).toContain(line);
    }
    tick();
    const victims = await post(phone, current, { kind: "freeText", text: "ubah korban" });
    expect(victims.draft.card).toMatchObject({ kind: "choice", fieldId: "victims" });
  });
});

describe("Batal", () => {
  test("asks a confirm; its way back, or typed kembali, closes it with every answer unchanged", async () => {
    const { phone, draft } = await start();
    const { draft: summary } = await walkTo(phone, draft, village, { tick });
    const before = await storedFields(draft.draftId);
    const confirm = await post(phone, summary, { kind: "cancel" });
    expect(confirm.draft.card).toMatchObject({
      kind: "confirm",
      confirmId: "cancelDraft",
      titleKey: "card.confirm.cancelDraft.title",
    });
    const dismissed = await post(phone, confirm.draft, { kind: "dismiss" });
    expect(dismissed.draft.card.kind).toBe("summary");
    // The question whether to cancel is gone with its card: left in the conversation it would read as done.
    expect(confirm.draft.transcript).toHaveLength(summary.transcript.length + 1);
    expect(dismissed.draft.transcript).toEqual(summary.transcript);
    const typed = await post(phone, dismissed.draft, { kind: "freeText", text: "batal" });
    expect(typed.draft.card.kind).toBe("confirm");
    const closed = await post(phone, typed.draft, { kind: "freeText", text: "Kembali" });
    expect(closed.draft.card.kind).toBe("summary");
    expect(closed.draft.transcript).toEqual(summary.transcript);
    expect(await storedFields(draft.draftId)).toEqual(before);
  });

  test("answered in words, it is closed with every answer unchanged, or ends the draft", async () => {
    const { phone, draft } = await start();
    const { draft: summary } = await walkTo(phone, draft, village, { tick });
    const before = await storedFields(draft.draftId);
    const asked = await post(phone, summary, { kind: "freeText", text: "hapus laporan saya pak" });
    const kept = await post(phone, asked.draft, { kind: "freeText", text: "gak jadi pak" });
    expect(kept.draft.card.kind).toBe("summary");
    expect(kept.draft.transcript).toEqual(summary.transcript);
    expect(await storedFields(draft.draftId)).toEqual(before);
    tick();
    const again = await post(phone, kept.draft, { kind: "freeText", text: "batalkan" });
    expect(again.draft.card.kind).toBe("confirm");
    const ended = await post(phone, again.draft, { kind: "freeText", text: "Ya" });
    expect(ended.draft.card.kind).toBe("cancelled");
  });

  test("words typed at its confirm are in the report, and a step back takes them out of the conversation too", async () => {
    const { phone, draft } = await start();
    const { draft: summary } = await walkTo(phone, draft, village, { tick });
    const before = await storedFields(draft.draftId);
    const confirm = await post(phone, summary, { kind: "cancel" });
    const words = "Jembatan putus dan listrik padam";
    const told = await post(phone, confirm.draft, { kind: "freeText", text: words });
    expect(told.draft.card.kind).toBe("confirm");
    const closed = await post(phone, told.draft, { kind: "dismiss" });
    const chronology = _row(closed.draft.card, "chronology")?.value;
    expect(chronology).toMatchObject({ kind: "chronology", text: expect.stringContaining(`${words}.`) });
    tick();
    const undone = await post(phone, closed.draft, { kind: "back" });
    expect(undone.draft.card.kind).toBe("summary");
    expect(undone.draft.transcript).toEqual(summary.transcript);
    expect(await storedFields(draft.draftId)).toEqual(before);
  });

  test("confirmed, it ends the draft and no row holds its answers or transcript", async () => {
    const { phone, draft } = await start();
    const { draft: summary } = await walkTo(phone, draft, village, { tick });
    const confirm = await post(phone, summary, { kind: "cancel" });
    const cancelled = await post(phone, confirm.draft, { kind: "confirm" });
    expect(cancelled.status).toBe(200);
    expect(cancelled.draft.card.kind).toBe("cancelled");
    expect(cancelled.draft.transcript).toEqual([]);
    const [left] = await query<{
      state: string;
      fields: unknown;
      back_stack: unknown;
      messages: number;
      replies: number;
    }>`
      select state, fields, back_stack, (select count(*) from draft_message where draft_id = ${draft.draftId}) as messages,
        (select count(*) from turn_reply where draft_id = ${draft.draftId}) as replies
      from report_draft where id = ${draft.draftId}`;
    expect(left).toEqual({ state: "cancelled", fields: null, back_stack: null, messages: 0, replies: 0 });
    expect((await post(phone, summary, { kind: "confirm" })).draft.card.kind).toBe("cancelled");
  });

  test("a confirm with no cancel card open, or a dismiss with nothing open, is stale", async () => {
    const { phone, draft } = await start();
    expect((await post(phone, draft, { kind: "confirm" })).status).toBe(409);
    expect((await post(phone, draft, { kind: "dismiss" })).status).toBe(409);
    expect((await post(phone, draft, { kind: "editGroup", groupId: "victims" })).status).toBe(409);
  });
});
