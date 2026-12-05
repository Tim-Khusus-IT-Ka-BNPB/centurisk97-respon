import { beforeEach, describe, expect, test, vi } from "vitest";
import type { DraftBody } from "../../contract/draft";
import { PRIVACY } from "../../domain/privacy";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../../domain/time";
import { runBacking } from "../../services/backing";
import { browser, freshNumber, query } from "../../testing/api";
import {
  addNews,
  chat,
  clock,
  data,
  districtOf,
  doubt,
  emptyFolder,
  fetchWith,
  inFolder,
  JOKE,
  NOBODY,
  on,
  type Phone,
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

describe("what outside data says", () => {
  test("a doubted report with a danger near stays in the list, and the AI is not asked again", async () => {
    const { ticket } = await reportFrom();
    data.says.state = "danger";
    data.questions.length = 0;
    await run();
    clock.advance(HOUR_MS);
    await run();
    expect(data.read()).toHaveLength(0);
    expect(await doubt(ticket)).toBeUndefined();
    expect((await stored(ticket))?.doubted).toBe(false);
  });

  test("data that comes while it waits keeps it in the list too", async () => {
    const { ticket } = await reportFrom();
    data.says.state = "unchecked";
    await run();
    expect((await doubt(ticket))?.state).toBe("waiting");
    data.says.state = "danger";
    await run();
    expect((await doubt(ticket))?.state).toBe("stayed");
  });

  test("while a source that could see it is away it waits, and stays in the list after a day", async () => {
    const { ticket } = await reportFrom();
    data.says.state = "unchecked";
    await run();
    clock.advance(HOUR_MS);
    await run();
    expect((await doubt(ticket))?.state).toBe("waiting");
    expect((await stored(ticket))?.doubted).toBe(false);
    clock.advance(DAY_MS);
    await run();
    expect((await doubt(ticket))?.state).toBe("stayed");
  });

  test("once the source can be asked again, it goes in", async () => {
    const { ticket } = await reportFrom();
    data.says.state = "unchecked";
    await run();
    clock.advance(HOUR_MS);
    await run();
    data.says.state = "none";
    await run();
    expect((await doubt(ticket))?.state).toBe("in");
  });

  test("with data-processor silent nothing goes in, and nothing is settled", async () => {
    const first = await reportFrom();
    data.says.state = "unchecked";
    await run();
    expect((await doubt(first.ticket))?.state).toBe("waiting");
    const second = await reportFrom();
    Object.assign(data.says, { state: "none", away: true });
    await run();
    expect((await doubt(first.ticket))?.state).toBe("waiting");
    expect(await doubt(second.ticket)).toBeUndefined();
    data.says.away = false;
    await run();
    expect((await doubt(first.ticket))?.state).toBe("in");
    expect((await doubt(second.ticket))?.state).toBe("in");
  });

  test("a plain joke, abuse or test goes in whatever danger is near", async () => {
    for (const concern of ["joke", "abuse", "test"] as const) {
      data.says.judgements = [{ plausible: "unsure", concerns: [concern] }];
      const { ticket } = await reportFrom();
      data.says.state = "danger";
      await run();
      clock.advance(HOUR_MS);
      await run();
      expect(await doubt(ticket), concern).toMatchObject({ state: "in", kind: "misuse" });
    }
  });

  test("data that comes to a report in the folder is data baru, once", async () => {
    const { ticket } = await inFolder();
    const minutely = () => runBacking(on);
    await minutely();
    expect((await doubt(ticket))?.fresh_kinds).toEqual([]);
    data.says.state = "danger";
    clock.advance(16 * MINUTE_MS);
    await minutely();
    expect((await doubt(ticket))?.fresh_kinds).toEqual(["data"]);
    expect((await read(ticket)).doubtCase?.fresh).toEqual(["data"]);
    expect(await stored(ticket)).toMatchObject({ doubted: true });
    const [first] = await query<{
      fresh_at: string;
    }>`select fresh_at from report_doubt where ticket_number = ${ticket}`;
    clock.advance(16 * MINUTE_MS);
    await minutely();
    const [second] = await query<{
      fresh_at: string;
    }>`select fresh_at from report_doubt where ticket_number = ${ticket}`;
    expect(second).toEqual(first);
  });

  test("so is data that now sees the event of a joke in the folder, where only a danger was near", async () => {
    data.says.judgements = [JOKE];
    const { ticket } = await reportFrom();
    data.says.state = "danger";
    await run();
    clock.advance(HOUR_MS);
    await run();
    expect(await doubt(ticket)).toMatchObject({ state: "in", fresh_kinds: [] });
    data.says.state = "data";
    clock.advance(16 * MINUTE_MS);
    await runBacking(on);
    expect((await doubt(ticket))?.fresh_kinds).toEqual(["data"]);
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

  test("is read by the AI, both times, and by the desk, when the report tells no story", async () => {
    const { phone, draft } = await started();
    const { ticket, asked } = await send(phone, await turnedDown(phone, draft, JOKED));
    expect(asked).toContain(JOKED);
    // A story its sender adds later takes nothing back.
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
    expect(JSON.stringify(data.read()[0]?.words)).toContain(JOKED);
    expect(await refused(ticket)).toEqual([JOKED]);
  });

  test("is read by nobody when the report tells a story, whose words come instead", async () => {
    const { phone, draft } = await started();
    const told = await said(phone, "banjir sejak pagi, air sebetis")(await turnedDown(phone, draft, JOKED));
    const { ticket, asked } = await send(phone, told);
    expect(asked).toContain("banjir sejak pagi");
    expect(asked).not.toContain(JOKED);
    data.questions.length = 0;
    await run();
    expect(data.read()).toHaveLength(1);
    expect(JSON.stringify(data.read()[0]?.words)).not.toContain(JOKED);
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
