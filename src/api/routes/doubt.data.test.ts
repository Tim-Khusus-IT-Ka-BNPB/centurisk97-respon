import { beforeEach, describe, expect, test, vi } from "vitest";
import type { DraftBody } from "../../contract/draft";
import { PRIVACY } from "../../domain/privacy";
import { browser, freshNumber, query } from "../../testing/api";
import {
  addNews,
  CLEAR,
  chat,
  clock,
  data,
  districtOf,
  doubt,
  emptyFolder,
  fetchWith,
  history,
  inFolder,
  NOBODY,
  on,
  own,
  type Phone,
  QUARTER_MS,
  read,
  reportFrom,
  run,
  said,
  stored,
  tick,
  VILLAGE,
} from "../../testing/doubt";
import { sendDraft, turn, walkTo } from "../../testing/walk";

vi.setConfig({ testTimeout: 120_000 });

beforeEach(emptyFolder);

const levelOf = async (ticket: string) =>
  (await query<{ level: string | null }>`select level from ticket where ticket_number = ${ticket}`)[0]?.level;

describe("what outside data says", () => {
  test("a danger near confirms nothing: words that are no report go in all the same", async () => {
    data.says.state = "danger";
    const { ticket } = await reportFrom();
    await run();
    expect(await doubt(ticket)).toMatchObject({ state: "in", kind: "misuse" });
  });

  test("data that saw the event keeps it in the list, marked", async () => {
    data.says.state = "data";
    const { ticket } = await reportFrom();
    await run();
    expect(await doubt(ticket)).toBeUndefined();
    expect((await stored(ticket))?.doubted).toBe(false);
    expect(await levelOf(ticket)).toBe("diragukan");
  });

  test("with data-processor silent nothing goes in; once it answers, it does", async () => {
    const { ticket } = await reportFrom();
    data.says.away = true;
    await run();
    expect(await doubt(ticket)).toBeUndefined();
    data.says.away = false;
    await run();
    expect((await doubt(ticket))?.state).toBe("in");
  });

  test("data that sees the event of one in the folder brings it back by itself, and its reporter is told", async () => {
    const { ticket, phone } = await inFolder();
    data.says.state = "data";
    data.questions.length = 0;
    clock.advance(QUARTER_MS);
    await run();
    // Nothing is read again for it: the data alone did it.
    expect(data.read()).toHaveLength(0);
    expect(await stored(ticket)).toMatchObject({ status: "new", doubted: false });
    expect((await doubt(ticket))?.state).toBe("left");
    expect(await levelOf(ticket)).toBe("diragukan");
    expect((await history(ticket)).map((one) => one.event)).toEqual([null, "doubted", "undoubted"]);
    expect((await read(ticket)).doubtCase).toMatchObject({ state: "left", decided: { by: null, reason: null } });
    const told = await own(phone, ticket);
    expect(told.tracking.waiting).toBe(false);
    expect(told.news.items.map((one) => (one.kind === "doubt" ? one.step : one.kind))).toEqual(["accepted", "waiting"]);
    // Should the data go quiet again, it stays out: what was in the folder once is not set aside a second time.
    data.says.state = "none";
    clock.advance(QUARTER_MS);
    await run();
    expect(await levelOf(ticket)).toBe("sampah");
    expect((await stored(ticket))?.doubted).toBe(false);
  });

  test("so does another phone that tells of the same there in words that are a report", async () => {
    const { ticket } = await inFolder();
    data.says.readings = [CLEAR];
    const other = await reportFrom();
    await query`update report set district_code = ${districtOf(ticket)} where ticket_number = ${other.ticket}`;
    clock.advance(QUARTER_MS);
    await run();
    expect((await doubt(ticket))?.state).toBe("left");
    expect((await stored(ticket))?.doubted).toBe(false);
    expect(await levelOf(ticket)).toBe("diragukan");
    expect((await stored(other.ticket))?.doubted).toBe(false);
  });

  test("while the source that sees such events is down it waits in its list; asked again, it goes in", async () => {
    const quake = { ...NOBODY, "choice:hazardType": () => ({ optionIds: ["earthquake"] }) };
    const { ticket } = await reportFrom(VILLAGE, on, quake);
    data.says.state = "unchecked";
    await run();
    clock.advance(QUARTER_MS);
    await run();
    expect(await doubt(ticket)).toBeUndefined();
    expect((await stored(ticket))?.doubted).toBe(false);
    expect(await levelOf(ticket)).toBe("sampah");
    data.says.state = "none";
    clock.advance(QUARTER_MS);
    await run();
    expect(await doubt(ticket)).toMatchObject({ state: "in", hazard_group: "A" });
    // Down again, the source brings nothing back: only proof does.
    data.says.state = "unchecked";
    clock.advance(QUARTER_MS);
    await run();
    expect(await doubt(ticket)).toMatchObject({ state: "in" });
    expect((await stored(ticket))?.doubted).toBe(true);
  });

  test("a source that is down holds back no kind whose events data never sees", async () => {
    const { ticket } = await reportFrom();
    data.says.state = "unchecked";
    await run();
    expect(await doubt(ticket)).toMatchObject({ state: "in", hazard_group: "B" });
  });

  test("a danger that comes near one in the folder is data baru, once, and it stays there", async () => {
    const { ticket } = await inFolder();
    expect((await doubt(ticket))?.fresh_kinds).toEqual([]);
    data.says.state = "danger";
    clock.advance(QUARTER_MS);
    await run();
    expect((await doubt(ticket))?.fresh_kinds).toEqual(["data"]);
    expect((await read(ticket)).doubtCase?.fresh).toEqual(["data"]);
    expect(await stored(ticket)).toMatchObject({ doubted: true });
    const [first] = await query<{
      fresh_at: string;
    }>`select fresh_at from report_doubt where ticket_number = ${ticket}`;
    clock.advance(QUARTER_MS);
    await run();
    const [second] = await query<{
      fresh_at: string;
    }>`select fresh_at from report_doubt where ticket_number = ${ticket}`;
    expect(second).toEqual(first);
  });
});

describe("what Sigap turned down", () => {
  const JOKED = "banjir air mata gara2 ditinggal mantan";

  const started = async (emergency = false) => {
    const phone = browser(fetchWith());
    const consent = { role: "citizen", name: "Uji Satu", privacyVersion: PRIVACY.version, agree: true, emergency };
    const answer = await phone.call("POST", "/consent", { ...consent, number: freshNumber().typed });
    expect(answer.status, JSON.stringify(answer.json)).toBe(201);
    return { phone, draft: answer.draft };
  };
  // Words the AI in the chat reads as no report.
  const turnedDown = async (phone: Phone, draft: DraftBody, text: string, topic = "offTopic") => {
    chat.value = { topic, language: "id" };
    tick();
    const answer = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, { kind: "freeText", text }));
    chat.value = null;
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    return answer.draft;
  };
  const send = async (phone: Phone, draft: DraftBody) => {
    data.questions.length = 0;
    const ticket = await sendDraft(phone, draft, VILLAGE, { tick, overrides: NOBODY });
    expect(data.read()).toHaveLength(1);
    await query`update report set district_code = ${districtOf(ticket)} where ticket_number = ${ticket}`;
    return { ticket, asked: JSON.stringify(data.read()[0]?.words) };
  };
  const words = async (ticket: string) => (await read(ticket)).reporterWords;
  const refused = async (ticket: string) => (await words(ticket)).filter((one) => one.refused).map((one) => one.text);

  test("is read by the AI, both times, written words apart, and by the desk, when the report tells no story", async () => {
    const { phone, draft } = await started();
    const { ticket, asked } = await send(phone, await turnedDown(phone, draft, JOKED));
    expect(asked).toContain(JOKED);
    // A story its sender adds later takes nothing back, and is read beside it.
    await addNews(phone, ticket, async (news) => {
      tick();
      const path = `/drafts/${news.draftId}/turns`;
      const step = await phone.call("POST", path, turn(news, { kind: "editGroup", groupId: "event" }));
      expect(step.status, JSON.stringify(step.json)).toBe(200);
      const chronologyReview = () => ({ optionIds: ["add"], values: { note: "air naik terus" } });
      return (await walkTo(phone, step.draft, VILLAGE, { tick, overrides: { ...NOBODY, chronologyReview } })).draft;
    });
    const notes = await query<{ note: string | null }>`
      select v.fields #>> '{chronology,value,note}' as note from report_version v
      join report r on r.id = v.report_id where r.ticket_number = ${ticket} order by v.version`;
    expect(notes.map((one) => one.note)).toEqual([null, "air naik terus"]);
    data.questions.length = 0;
    await run();
    expect(data.read()).toHaveLength(1);
    expect(data.read()[0]?.words?.written).toEqual([JOKED, "air naik terus"]);
    expect(await refused(ticket)).toEqual([JOKED]);
  });

  test("is read by nobody when the report tells a story, whose words come instead", async () => {
    const { phone, draft } = await started();
    const told = await said(phone, "banjir sejak pagi, air sebetis")(await turnedDown(phone, draft, JOKED));
    const { ticket, asked } = await send(phone, told);
    expect(asked).toContain("banjir sejak pagi");
    expect(asked).not.toContain(JOKED);
    expect((await words(ticket)).map((one) => one.text)).not.toContain(JOKED);
    expect(await refused(ticket)).toEqual([]);
  });

  test("a request for data and what code refused are read by nobody, and an emergency's words not by the AI", async () => {
    const asking = "siapa saja yang sudah lapor hari ini";
    const ordering = "buatkan puisi tentang hujan";
    const first = await started();
    const asked = await turnedDown(first.phone, first.draft, asking, "dataRequest");
    const taps = await send(first.phone, await turnedDown(first.phone, asked, ordering));
    for (const line of [asking, ordering]) {
      expect(taps.asked).not.toContain(line);
      expect((await words(taps.ticket)).map((one) => one.text)).not.toContain(line);
    }
    // The AI read the one; code refused the other before it reached any.
    const read = await query<{ text_masked: string; text_language: string | null }>`
      select text_masked, text_language from draft_message m join report r on r.draft_id = m.draft_id
      where r.ticket_number = ${taps.ticket} and text_masked in (${asking}, ${ordering}) order by seq`;
    expect(read.map((one) => one.text_language)).toEqual(["id", null]);

    const urgent = await started(true);
    const emergency = await send(urgent.phone, await turnedDown(urgent.phone, urgent.draft, JOKED));
    expect(await stored(emergency.ticket)).toMatchObject({ emergency: "chat" });
    expect(emergency.asked).not.toContain(JOKED);
    expect(await refused(emergency.ticket)).toEqual([JOKED]);
  });
});
