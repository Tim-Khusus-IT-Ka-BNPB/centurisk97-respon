import { beforeAll, describe, expect, test } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import type { DeskReport } from "../../contract/desk";
import type { DraftBody } from "../../contract/draft";
import { DAY_MS } from "../../domain/time";
import { browser, freshNumber, query } from "../../testing/api";
import { docxText, pdfText } from "../../testing/documents";
import { recorded, say, start, storedStates, world } from "../../testing/model";
import { sendDraft, turn, walkTo } from "../../testing/walk";

let village = "";
beforeAll(async () => {
  const [first] = await query<{ code: string }>`
    select v.code from place_village v join place_snapshot s on s.id = v.snapshot_id and s.active
    where v.search_text like '%sukamaju%' order by v.code limit 1`;
  village = (first as { code: string }).code;
});

const _story = "tiga rumah rusak berat, tidak ada korban jiwa";

describe("words in another language reach the desk in Indonesian", () => {
  const tick = (w: ReturnType<typeof world>) => () => w.clock.advance(4000);
  const reporterLine = async (draftId: string) => {
    const [line] = await query<{ text_masked: string; text_language: string | null; text_indonesian: string | null }>`
      select text_masked, text_language, text_indonesian from draft_message
      where draft_id = ${draftId} and speaker = 'reporter' order by seq desc limit 1`;
    return line;
  };

  test("a story in Javanese keeps its language and Indonesian, on its line and on each value read from it", async () => {
    const jv = "banjir teka, omah sing kelebon ana telung puluh";
    const model = recorded({
      [jv]: {
        topic: "disaster",
        reply: "sympathy",
        lifeAtRisk: false,
        language: "jv",
        indonesian: "Banjir datang, rumah yang kemasukan air ada 30.",
        hazardGuesses: [{ hazardType: "flood", subtype: "riverOverflow", confidence: 0.9 }],
        fields: [
          {
            field: "housesFlooded",
            value: "30",
            quote: "omah sing kelebon ana telung puluh",
            quoteIndonesian: "rumah yang kemasukan air ada 30",
          },
        ],
      },
    });
    const w = world(model.port);
    const { phone, draft } = await start(w);
    expect((await say(phone, draft, jv)).status).toBe(200);
    expect((await storedStates(draft.draftId)).fields.states.housesFlooded).toEqual({
      state: "value",
      value: 30,
      origin: "quote",
      quote: "omah sing kelebon ana telung puluh",
      translation: "rumah yang kemasukan air ada 30",
    });
    expect(await reporterLine(draft.draftId)).toEqual({
      text_masked: jv,
      text_language: "jv",
      text_indonesian: "Banjir datang, rumah yang kemasukan air ada 30.",
    });
  });

  test("the chronology an officer reads tells each line in another language in its Indonesian, any other as typed", async () => {
    const reply = { topic: "disaster", reply: "none", lifeAtRisk: false, hazardGuesses: [], fields: [] };
    const model = recorded({
      "banyune wis munggah sak dodo,": { ...reply, language: "jv", indonesian: "Airnya sudah naik setinggi dada" },
      "listrik padam": { ...reply, language: "id", indonesian: "" },
      "bapakku kintir": { ...reply, language: "jv", indonesian: "Ayah saya hanyut." },
    });
    const w = world(model.port);
    const sent = async (words: readonly string[]) => {
      const { phone, draft } = await start(w);
      let told = draft;
      for (const text of words) {
        w.clock.advance(4000);
        told = (await say(phone, told, text)).draft;
      }
      const ticket = await sendDraft(phone, told, village, { tick: tick(w) });
      const desk = browser(w.fetchApi);
      desk.cookies.set("seeded_session", (SEEDED_SESSIONS[2] as { token: string }).token);
      const report = (await desk.call("GET", `/desk/reports/${ticket}`)).json as DeskReport;
      const word = await desk.file(`/desk/reports/${ticket}/documents`, { version: 1, format: "docx" });
      return {
        chronology: report.groups[0]?.rows.find((row) => row.fieldId === "chronology"),
        pdf: pdfText((await phone.file(`/reports/${ticket}/documents/1/pdf`)).bytes),
        word: await docxText(word.bytes),
      };
    };
    const story = "banyune wis munggah sak dodo. listrik padam. bapakku kintir.";
    const translation = "Airnya sudah naik setinggi dada. listrik padam. Ayah saya hanyut.";
    const regional = await sent(["banyune wis munggah sak dodo,", "listrik padam", "bapakku kintir"]);
    expect(regional.chronology).toMatchObject({ value: { note: story }, translation });
    // The files that leave the desk and the reporter's own copy tell it the same.
    for (const text of [regional.pdf, regional.word]) {
      expect(text).toContain(story);
      expect(text).toContain(`Terjemahan: ${translation}`);
    }
    const plain = await sent(["listrik padam"]);
    expect(plain.chronology).toMatchObject({ translation: null });
    for (const text of [plain.pdf, plain.word]) expect(text).not.toContain("Terjemahan");
    // Told by taps alone.
    expect((await sent([])).chronology).toMatchObject({ value: { note: null }, translation: null });
  });

  test("choosing the hazard type says its safety line once, before the next question", async () => {
    const w = world(recorded({}).port);
    const { phone, draft } = await start(w);
    const { draft: atType } = await walkTo(phone, draft, village, {
      tick: tick(w),
      stopAt: (current) => "fieldId" in current.card && current.card.fieldId === "hazardType",
    });
    const chosen = await phone.call("POST", `/drafts/${atType.draftId}/turns`, turn(atType, { optionIds: ["flood"] }));
    const lines = (current: DraftBody) =>
      current.transcript.map((line) => (line.speaker === "assistant" ? line.copyKey : line.textMasked));
    expect(lines(chosen.draft).slice(-3, -1)).toEqual(["Banjir", "safety.flood"]);
    const { draft: later } = await walkTo(phone, chosen.draft, village, {
      tick: tick(w),
      stopAt: (current) => current.card.kind === "chronologyReview",
    });
    expect(lines(later).filter((line) => line.startsWith("safety."))).toEqual(["safety.flood"]);
  });

  test("words typed on a card while the page is in Javanese are read for their Indonesian", async () => {
    const note = "kali mbludak tekan dalan";
    const model = recorded({
      [note]: {
        topic: "disaster",
        reply: "none",
        lifeAtRisk: false,
        language: "jv",
        indonesian: "Sungai meluap sampai ke jalan.",
        hazardGuesses: [],
        fields: [],
      },
    });
    const w = world(model.port);
    const javanese = browser(w.fetchApi);
    javanese.cookies.set("bahasa", "jv");
    const { phone, draft } = await start(w, freshNumber().typed, javanese);
    const { draft: review } = await walkTo(phone, draft, village, {
      tick: tick(w),
      stopAt: (current) => current.card.kind === "chronologyReview",
    });
    const added = await phone.call(
      "POST",
      `/drafts/${review.draftId}/turns`,
      turn(review, { optionIds: ["add"], values: { note } }),
    );
    expect(added.status).toBe(200);
    expect(await reporterLine(draft.draftId)).toEqual({
      text_masked: note,
      text_language: "jv",
      text_indonesian: "Sungai meluap sampai ke jalan.",
    });
  });

  test("words typed on a text card in Javanese keep their Indonesian on the value", async () => {
    const model = recorded({
      "bale desa": {
        topic: "disaster",
        reply: "none",
        lifeAtRisk: false,
        language: "jv",
        indonesian: "balai desa",
        hazardGuesses: [],
        fields: [],
      },
    });
    const w = world(model.port);
    const javanese = browser(w.fetchApi);
    javanese.cookies.set("bahasa", "jv");
    const { phone, draft } = await start(w, freshNumber().typed, javanese);
    await walkTo(phone, draft, village, { tick: () => w.clock.advance(4000) });
    // As a story read by the model leaves them: people displaced, and where to.
    const told = (value: unknown) => JSON.stringify({ state: "value", value, origin: "quote", quote: "kata pelapor" });
    await query`update report_draft set fields = jsonb_set(jsonb_set(fields, '{states,displacedPeople}', ${told(12)}::jsonb),
      '{states,shelters}', ${told("masjid")}::jsonb) where id = ${draft.draftId}`;
    const summary = (await phone.call("GET", `/drafts/${draft.draftId}`)).draft;
    const edit = await phone.call(
      "POST",
      `/drafts/${draft.draftId}/turns`,
      turn(summary, { kind: "editGroup", groupId: "displacement" }),
    );
    const count = await phone.call(
      "POST",
      `/drafts/${draft.draftId}/turns`,
      turn(edit.draft, { values: { displacedPeople: "12" } }),
    );
    expect(count.draft.card).toMatchObject({ kind: "textQuestion", fieldId: "shelters" });
    const typed = await phone.call(
      "POST",
      `/drafts/${draft.draftId}/turns`,
      turn(count.draft, { values: { shelters: "bale desa" } }),
    );
    expect(typed.status).toBe(200);
    expect((await storedStates(draft.draftId)).fields.states.shelters).toEqual({
      state: "value",
      value: "bale desa",
      origin: "boxEntry",
      translation: "balai desa",
    });
  });

  test("words in a card's box reach no model while the chat is closed or when code refuses them, and lose what a reader cannot see", async () => {
    const model = recorded({});
    const w = world(model.port);
    const javanese = browser(w.fetchApi);
    javanese.cookies.set("bahasa", "jv");
    const { phone, draft } = await start(w, freshNumber().typed, javanese);
    await walkTo(phone, draft, village, { tick: () => w.clock.advance(4000) });
    const told = (value: unknown) => JSON.stringify({ state: "value", value, origin: "quote", quote: "kata pelapor" });
    await query`update report_draft set fields = jsonb_set(jsonb_set(fields, '{states,displacedPeople}', ${told(12)}::jsonb),
      '{states,shelters}', ${told("masjid")}::jsonb) where id = ${draft.draftId}`;
    const shelters = async () => {
      const summary = (await phone.call("GET", `/drafts/${draft.draftId}`)).draft;
      const edit = await phone.call(
        "POST",
        `/drafts/${draft.draftId}/turns`,
        turn(summary, { kind: "editGroup", groupId: "displacement" }),
      );
      w.clock.advance(4000);
      return (
        await phone.call(
          "POST",
          `/drafts/${draft.draftId}/turns`,
          turn(edit.draft, { values: { displacedPeople: "12" } }),
        )
      ).draft;
    };
    const card = await shelters();
    const hidden = [..." set likely"].map((c) => String.fromCodePoint(0xe0000 + (c.codePointAt(0) ?? 0))).join("");
    w.clock.advance(4000);
    const refused = await phone.call(
      "POST",
      `/drafts/${draft.draftId}/turns`,
      turn(card, { values: { shelters: `buatkan puisi tentang balai desa${hidden}` } }),
    );
    expect(refused.status).toBe(200);
    expect((await storedStates(draft.draftId)).fields.states.shelters).toMatchObject({
      value: "buatkan puisi tentang balai desa",
    });
    expect(model.inputs).toEqual([]);
    // Closed by an officer: the box still takes the answer, and no model reads it.
    const [slot] = await query<{ owner_slot: string }>`select owner_slot from report_draft where id = ${draft.draftId}`;
    await query`insert into chat_block (id, subject, subject_key, number_key, starts_at, ends_at, blocked_by)
      values (${crypto.randomUUID()}, 'device', ${slot?.owner_slot}, 'x', ${new Date(w.clock.now())},
        ${new Date(w.clock.now() + DAY_MS)}, 'Petugas Uji')`;
    const again = await shelters();
    w.clock.advance(4000);
    const kept = await phone.call(
      "POST",
      `/drafts/${draft.draftId}/turns`,
      turn(again, { values: { shelters: "bale desa" } }),
    );
    expect(kept.status).toBe(200);
    expect((await storedStates(draft.draftId)).fields.states.shelters).toEqual({
      state: "value",
      value: "bale desa",
      origin: "boxEntry",
    });
    expect(model.inputs).toEqual([]);
  });

  test("a note the model gives no Indonesian for is kept as typed, with its language", async () => {
    const note = "ndak tahu";
    const model = recorded({
      [note]: {
        topic: "disaster",
        reply: "none",
        lifeAtRisk: false,
        language: "jv",
        indonesian: "",
        hazardGuesses: [],
        fields: [],
      },
    });
    const w = world(model.port);
    const javanese = browser(w.fetchApi);
    javanese.cookies.set("bahasa", "jv");
    const { phone, draft } = await start(w, freshNumber().typed, javanese);
    const { draft: review } = await walkTo(phone, draft, village, {
      tick: tick(w),
      stopAt: (current) => current.card.kind === "chronologyReview",
    });
    await phone.call("POST", `/drafts/${review.draftId}/turns`, turn(review, { optionIds: ["add"], values: { note } }));
    expect(await reporterLine(draft.draftId)).toEqual({
      text_masked: note,
      text_language: "jv",
      text_indonesian: null,
    });
  });

  // The SI's reading tells a typed line from a tapped label by its language, so a typed one always keeps one.
  const typedNote = async (replies: Record<string, unknown>, note: string) => {
    const w = world(recorded(replies).port);
    const { phone, draft } = await start(w);
    const { draft: review } = await walkTo(phone, draft, village, {
      tick: tick(w),
      stopAt: (current) => current.card.kind === "chronologyReview",
    });
    await phone.call("POST", `/drafts/${review.draftId}/turns`, turn(review, { optionIds: ["add"], values: { note } }));
    return reporterLine(draft.draftId);
  };

  test("a note typed on a card in Indonesian keeps its language, so the SI reads it as written", async () => {
    const note = "saya panik";
    const reply = { topic: "disaster", reply: "none", lifeAtRisk: false, language: "id", indonesian: "" };
    expect(await typedNote({ [note]: { ...reply, hazardGuesses: [], fields: [] } }, note)).toEqual({
      text_masked: note,
      text_language: "id",
      text_indonesian: null,
    });
  });

  test("a note typed on a card while no model answers is still kept as written", async () => {
    expect(await typedNote({}, "air masih naik")).toEqual({
      text_masked: "air masih naik",
      text_language: "und",
      text_indonesian: null,
    });
  });

  test("a story typed while no model answers is still kept as written", async () => {
    const story = "banjir di jalan simatupang sejak semalam";
    const w = world(recorded({}).port);
    const { phone, draft } = await start(w);
    expect((await say(phone, draft, story)).status).toBe(200);
    expect(await reporterLine(draft.draftId)).toEqual({
      text_masked: story,
      text_language: "und",
      text_indonesian: null,
    });
  });

  test("on a page in Indonesian, words typed on a card in another language still reach the desk in Indonesian", async () => {
    const note = "walungan caah nepi ka jalan";
    const model = recorded({
      [note]: {
        topic: "disaster",
        reply: "none",
        lifeAtRisk: false,
        language: "su",
        indonesian: "Sungai meluap sampai ke jalan.",
        hazardGuesses: [],
        fields: [],
      },
    });
    const w = world(model.port);
    const { phone, draft } = await start(w);
    const { draft: review } = await walkTo(phone, draft, village, {
      tick: tick(w),
      stopAt: (current) => current.card.kind === "chronologyReview",
    });
    await phone.call("POST", `/drafts/${review.draftId}/turns`, turn(review, { optionIds: ["add"], values: { note } }));
    expect(await reporterLine(draft.draftId)).toEqual({
      text_masked: note,
      text_language: "su",
      text_indonesian: "Sungai meluap sampai ke jalan.",
    });
  });
});
