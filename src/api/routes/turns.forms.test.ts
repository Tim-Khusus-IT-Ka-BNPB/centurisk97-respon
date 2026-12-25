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
const row = (card: Card, fieldId: string) => rows(card).find((entry) => entry.fieldId === fieldId);

async function storedFields(draftId: string) {
  const [stored] = await query<{
    fields: { states: Record<string, unknown> } | null;
  }>`select fields from report_draft where id = ${draftId}`;
  return stored?.fields?.states ?? null;
}

// A figure the reporter's words told, as a story read by the model leaves it.
async function toldFigures(draft: DraftBody, figures: Record<string, number>) {
  for (const [fieldId, value] of Object.entries(figures)) {
    const state = JSON.stringify({ state: "value", value, origin: "quote", quote: `${value} orang` });
    await query`update report_draft set fields = jsonb_set(fields, ${`{states,${fieldId}}`}::text[], ${state}::jsonb)
      where id = ${draft.draftId}`;
  }
}

describe("number forms", () => {
  // At the summary of the default walk, with figures told in words: Ubah on Korban asks the Ya again,
  // then the figures to put right. BPBD's figures are never asked otherwise.
  async function figuresForm(figures: Record<string, number>) {
    const { phone, draft } = await start();
    const { draft: summary } = await walkTo(phone, draft, village, { tick });
    await toldFigures(summary, figures);
    const fresh = (await phone.call("GET", `/drafts/${draft.draftId}`)).draft;
    const edit = await post(phone, fresh, { kind: "editGroup", groupId: "victims" });
    expect(edit.draft.card).toMatchObject({ kind: "choice", fieldId: "victims" });
    const yes = await post(phone, edit.draft, { optionIds: ["yes"] });
    expect(yes.draft.card).toMatchObject({ kind: "numberForm", groupId: "victims" });
    return { phone, draft: yes.draft };
  }

  test("a 0 is a none, a box left empty is not yet known and never asked again, and no 0 is stored for it", async () => {
    const { phone, draft } = await figuresForm({ dead: 2, missing: 1 });
    expect(draft.card.kind === "numberForm" && draft.card.fields.map((field) => [field.id, field.value])).toEqual([
      ["dead", 2],
      ["missing", 1],
    ]);
    const saved = await post(phone, draft, { values: { dead: "0", missing: "" } });
    expect(saved.draft.card.kind).toBe("summary");
    expect(row(saved.draft.card, "dead")).toMatchObject({ state: "none", value: null, origin: "boxEntry" });
    expect(row(saved.draft.card, "missing")).toMatchObject({ state: "notYetKnown", value: null });
    expect((await storedFields(draft.draftId))?.missing).toEqual({ state: "notYetKnown" });
  });

  test("a box saying ada is refused asking for the number, and nothing is stored", async () => {
    const { phone, draft } = await figuresForm({ dead: 2 });
    const refused = await post(phone, draft, { values: { dead: "ada" } });
    expect(refused.status).toBe(422);
    expect(refused.error.fields).toEqual([
      { fieldId: "dead", copyKey: "fieldError.countNeeded", params: { label: "field.dead.label", max: 100_000 } },
    ]);
    expect((await storedFields(draft.draftId))?.dead).toMatchObject({ value: 2 });
  });

  test("Ubah on Korban reopens it and an answer returns to the summary with the others unchanged", async () => {
    const { phone, draft } = await start();
    const { draft: summary } = await walkTo(phone, draft, village, { tick });
    const others = (card: Card) =>
      card.kind === "summary" ? card.groups.filter((group) => group.groupId !== "victims") : [];
    const before = others(summary.card);
    const edit = await post(phone, summary, { kind: "editGroup", groupId: "victims" });
    expect(edit.draft.card).toMatchObject({ kind: "choice", fieldId: "victims" });
    const saved = await post(phone, edit.draft, { optionIds: ["noVictims"] });
    expect(saved.draft.card.kind).toBe("summary");
    expect(row(saved.draft.card, "victims")).toMatchObject({ state: "none" });
    expect(others(saved.draft.card)).toEqual(before);
  });

  test("an exclusive option with others is refused naming both, and nothing is stored", async () => {
    const { phone, draft } = await start();
    const { draft: needs } = await walkTo(phone, draft, village, {
      tick,
      stopAt: isCard("multiChoice", "urgentNeeds"),
    });
    const refused = await post(phone, needs, { optionIds: ["drinkingWater", "noUrgentNeed"] });
    expect(refused.status).toBe(422);
    expect(refused.error.fields).toEqual([
      {
        fieldId: "urgentNeeds",
        copyKey: "fieldError.exclusiveWithOthers",
        params: { label: "field.urgentNeeds.label", option: "option.urgentNeeds.noUrgentNeed.label" },
      },
    ]);
    expect((await storedFields(draft.draftId))?.urgentNeeds).toBeUndefined();
  });
});

describe("event time", () => {
  const timeCard = isCard("timeCard");
  test("exactly 10 minutes ahead and 30 days back pass; 11 minutes ahead and 30 days and 1 minute back are refused at the date", async () => {
    const { phone, draft } = await start();
    const { draft: card } = await walkTo(phone, draft, village, { tick, stopAt: timeCard });
    const now = clock.now();
    const local = (ms: number) => new Date(ms + 7 * 3_600_000).toISOString();
    const at = (ms: number) => ({
      optionIds: ["otherDate"],
      values: { date: local(ms).slice(0, 10), hour: local(ms).slice(11, 16) },
    });
    const minute = 60_000;
    const ahead = await post(phone, card, at(now + 11 * minute));
    expect(ahead.error.fields).toEqual([
      { fieldId: "date", copyKey: "fieldError.time.inFuture", params: { label: "card.timeCard.date" } },
    ]);
    const old = await post(phone, card, at(now - 30 * 86_400_000 - minute - 60_000));
    expect(old.error.fields?.[0]?.copyKey).toBe("fieldError.time.tooOld");
    const backed = await post(phone, card, at(now - 30 * 86_400_000 + minute));
    expect(backed.status).toBe(200);
    const back = await post(phone, backed.draft, { kind: "back" });
    expect((await post(phone, back.draft, at(now + 10 * minute - (now % minute)))).status).toBe(200);
  });

  test("Hari ini with Tidak tahu jamnya stores the date only; older than 30 days is stored as that choice", async () => {
    const { phone, draft } = await start();
    const { draft: card } = await walkTo(phone, draft, village, { tick, stopAt: timeCard });
    const dateOnly = await post(phone, card, { optionIds: ["today", "hourUnknown"], values: { hour: "09.00" } });
    expect((await storedFields(draft.draftId))?.eventTime).toEqual({
      state: "value",
      value: { kind: "dateOnly", localDate: "2026-11-23", zone: "WIB" },
      origin: "tappedOption",
    });
    const back = await post(phone, dateOnly.draft, { kind: "back" });
    await post(phone, back.draft, { optionIds: ["olderThan30Days"], values: { date: "2026-01-01" } });
    expect((await storedFields(draft.draftId))?.eventTime).toEqual({
      state: "value",
      value: { kind: "olderThan30Days" },
      origin: "tappedOption",
    });
  });

  test("Hari ini pressed just past midnight is the day its card was drawn on", async () => {
    const late = manualClock("2026-11-22T16:55:00.000Z");
    const night = testBindings({}, { clock: late }).bindings;
    const phone = browser((request) => api.app.fetch(request, night));
    const { draft } = await phone.call("POST", "/consent", {
      role: "citizen",
      name: "Uji Satu",
      number: freshNumber().typed,
      privacyVersion: PRIVACY.version,
      agree: true,
    });
    const { draft: card } = await walkTo(phone, draft, village, { tick: () => late.advance(4000), stopAt: timeCard });
    late.advance(Date.parse("2026-11-22T17:01:00.000Z") - late.now());
    await post(phone, card, { optionIds: ["today", "hourUnknown"] });
    expect((await storedFields(draft.draftId))?.eventTime).toMatchObject({ value: { localDate: "2026-11-22" } });
  });

  test("no date picked, or an hour that cannot be read, is refused at that field", async () => {
    const { phone, draft } = await start();
    const { draft: card } = await walkTo(phone, draft, village, { tick, stopAt: timeCard });
    expect(
      (await post(phone, card, { optionIds: ["otherDate"], values: { date: "" } })).error.fields?.[0]?.copyKey,
    ).toBe("fieldError.time.dateRequired");
    expect(
      (await post(phone, card, { optionIds: ["today"], values: { hour: "25.00" } })).error.fields?.[0],
    ).toMatchObject({ fieldId: "hour", copyKey: "fieldError.time.hourFormat" });
  });
});

describe("notices after the redirect", () => {
  const codes = (draft: DraftBody) => draft.notices.map((notice) => notice.copyKey);

  test("a new draft's first read shows the 112 line once; coming back later adds the resumed signal", async () => {
    const { phone, draft } = await start();
    expect(codes((await phone.call("GET", `/drafts/${draft.draftId}`)).draft)).toEqual(["notice.lifeLine"]);
    expect(codes((await phone.call("GET", `/drafts/${draft.draftId}`)).draft)).toEqual([
      "notice.lifeLine",
      "notice.resumed",
    ]);
  });

  test("the danger warning of a dangerous option is shown by the next read, once", async () => {
    const { phone, draft } = await start();
    const dangerous = (body: DraftBody) =>
      body.card.kind === "chronologyStep" && body.card.options.some((option) => option.danger);
    const { draft: step } = await walkTo(phone, draft, village, { tick, stopAt: dangerous });
    const option = step.card.kind === "chronologyStep" ? step.card.options.find((entry) => entry.danger) : undefined;
    tick();
    const answered = await post(phone, step, { optionIds: [option?.id] });
    expect(answered.status).toBe(200);
    const warning = answered.draft.notices.find((notice) => notice.kind === "danger");
    expect(warning?.copyKey).toMatch(/^chronology\..+\.warning$/);
    const first = (await phone.call("GET", `/drafts/${draft.draftId}`)).draft;
    expect(first.notices.filter((notice) => notice.kind === "danger")).toEqual([warning]);
    const again = (await phone.call("GET", `/drafts/${draft.draftId}`)).draft;
    expect(again.notices.some((notice) => notice.kind === "danger")).toBe(false);
  });

  test("the summary's 112 line comes with the read after the last answer", async () => {
    const { phone, draft } = await start();
    await walkTo(phone, draft, village, { tick });
    expect(codes((await phone.call("GET", `/drafts/${draft.draftId}`)).draft)).toEqual(["notice.lifeLine"]);
  });
});

describe("the history", () => {
  type Line = DraftBody["transcript"][number];
  const cardLines = (lines: readonly Line[]) =>
    lines.map((line, index) => ({ line, index })).filter(({ line }) => line.speaker === "assistant" && line.cardKind);

  test("a guided step's line keeps its question beside its progress heading", async () => {
    const { phone, draft } = await start();
    const { draft: step } = await walkTo(phone, draft, village, { tick, stopAt: isCard("chronologyStep") });
    tick();
    const answered = await post(phone, step, {
      optionIds: [step.card.kind === "chronologyStep" ? step.card.options[0]?.id : ""],
    });
    const guided = answered.draft.transcript.filter(
      (line) => line.speaker === "assistant" && line.cardKind === "chronologyStep",
    );
    expect(guided.length).toBeGreaterThan(1);
    for (const line of guided)
      expect(line.speaker === "assistant" && line).toMatchObject({
        copyKey: "card.chronologyStep.progress",
        promptKey: expect.stringMatching(/^chronology\.[a-zA-Z]+\.step\d+\.question$/),
      });
  });

  test("after several kembali every question but the live one still has its answer", async () => {
    const { phone, draft } = await start();
    let { draft: current } = await walkTo(phone, draft, village, { tick, stopAt: isCard("chronologyStep") });
    const before = current.transcript.length;
    for (let undo = 0; undo < 3; undo += 1) {
      tick();
      const back = await post(phone, current, { kind: "back" });
      expect(back.status).toBe(200);
      current = back.draft;
    }
    tick();
    const typed = await post(phone, current, { kind: "freeText", text: "kembali" });
    expect(typed.status).toBe(200);
    const lines = typed.draft.transcript;
    expect(lines.length).toBeLessThan(before);
    const questions = cardLines(lines);
    for (const { index } of questions.slice(0, -1)) expect(lines[index + 1]?.speaker).toBe("reporter");
    expect(questions.at(-1)?.index).toBe(lines.length - 1);
    expect(questions.at(-1)?.line).toMatchObject({ cardKind: typed.draft.card.kind });
  });
});

describe("the history of a step stored before it was marked", () => {
  test("going back over it keeps its lines and adds the restored question", async () => {
    const { phone, draft } = await start();
    const { draft: current } = await walkTo(phone, draft, village, { tick, stopAt: isCard("choice", "hazardType") });
    await query`update report_draft set back_stack = (
      select coalesce(jsonb_agg(entry.value - 'transcriptSeq' order by entry.n), '[]') from jsonb_array_elements(back_stack) with ordinality as entry (value, n))
      where id = ${draft.draftId}`;
    tick();
    const back = await post(phone, current, { kind: "back" });
    expect(back.status).toBe(200);
    expect(back.draft.transcript.length).toBe(current.transcript.length + 1);
  });
});
