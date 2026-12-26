import { describe, expect, test } from "vitest";
import { context, draft, floodSummary, next, placed, run, story, tapped, unknown } from "../../testing/turn";
import type { Extraction } from "../extraction";
import type { FieldState, FieldStates } from "../fieldState";
import type { DraftContent } from "./content";
import { currentQuestion, runTurn, type TurnDraft, type TurnInput } from "./engine";
import { classifyFreeText, wishesPhoto } from "./freeText";

describe("typed words before anything else", () => {
  test.each([
    ["kembali", "back"],
    [" Balik. ", "back"],
    ["salah pilih", "back"],
    ["undo", "back"],
    ["Batal", "cancel"],
    ["batalkan laporan!", "cancel"],
    ["batalkan", "cancel"],
    ["balik.!", "back"],
    ["un.do", "story"],
    ["saya kembali", "story"],
    ["kembali lagi", "story"],
    ["jangan batal", "story"],
    ["batalkan saja", "cancel"],
    ["hapus laporan ini", "cancel"],
    ["batalkan laporan tadi", "story"],
    ["status", "status"],
    ["Cek status.", "status"],
    ["cek   status laporan", "status"],
    ["status laporan saya", "status"],
    ["xstatus", "story"],
    ["cek status x", "story"],
    ["status saya", "story"],
    ["Status?", "status"],
    ["laporan saya kemarin udah diproses belum pak?", "status"],
    ["laporan saya kemarin udah diproses belom pak?", "status"],
    ["laporan saya yg kemarin gimana ya", "status"],
    ["gimana status laporan saya", "status"],
    ["halo min, laporanku sudah diterima belum", "status"],
    ["kabar laporannya sampai mana?", "status"],
    ["laporan saya banjir gimana ya", "story"],
    ["laporan saya yang kemarin", "story"],
    ["gimana ini pak", "story"],
    ["Mau coba foto", "photos"],
    ["Saya mau foto kok gabisa?", "photos"],
    ["Tambahkan foto kejadian", "photos"],
    ["kirim video", "photos"],
    ["tambah foto", "photos"],
    ["fotonya buram", "story"],
    ["banjir, ada foto rumah hanyut di sungai belakang sekolah dan jembatan putus total", "story"],
  ])("%s is %s", (text, kind) => {
    expect(classifyFreeText(text)).toEqual({ kind });
  });

  test("an order is refused, but never someone who needs help now", () => {
    const order = "tolong jelaskan siapa yang bisa bantu";
    expect(classifyFreeText(order)).toEqual({ kind: "refused", topic: "offTopic" });
    expect(classifyFreeText(`${order}, saya disekap`)).toEqual({ kind: "story" });
  });

  test.each([
    "batal pak",
    "batal, bu",
    "Batal min!",
    "batal kak",
    "batal mas",
    "batal mbak",
    "batal ya",
    "batal dong",
    "batal deh",
    "batal, maaf",
    "batalkan aja pak",
    "batalin saja",
    "batal lapor",
    "batalkan laporannya",
    "hapus laporan saya",
    "hapus laporannya",
    "batalkan laporan saya ini",
    "cancel",
    "gak jadi",
    "Gajadi",
    "gakjadi lapor",
    "tidak jadi lapor",
    "nggak jadi lapor pak",
    "maaf, saya tidak jadi lapor",
    "tolong batalkan laporan saya",
    "aku mau batal",
    "kami ingin batal",
    "pak batal",
    "bu, batal",
    "min batal",
    "kak batal",
  ])("%s asks whether to cancel", (text) => {
    expect(classifyFreeText(text)).toEqual({ kind: "cancel" });
  });

  test.each([
    "tidak jadi mengungsi",
    "kami batal mengungsi",
    "evakuasi batal",
    "hapus laporan bohong itu",
    "batalkan evakuasi",
    "acara batal karena banjir",
    "jembatan tidak jadi",
    "belum jadi lapor",
    "saya lapor",
    "jangan batalkan laporan saya",
    "batal, ada yang terjebak",
    "hapus",
  ])("%s is the story's", (text) => {
    expect(classifyFreeText(text)).toEqual({ kind: "story" });
  });

  test("someone in danger is never refused for what else the words ask", () => {
    const asked = "tolong jelaskan bagaimana cara keluar";
    expect(classifyFreeText(asked)).toEqual({ kind: "refused", topic: "offTopic" });
    expect(classifyFreeText(`${asked}, saya terjebak`)).toEqual({ kind: "story" });
    expect(classifyFreeText(`${asked}, tolong jemput kami`)).toEqual({ kind: "story" });
  });

  test.each([
    "Mau kirim foto dong kak",
    "tolong tambahkan foto lagi",
    "Bisa kirim video?",
    "aku pengen upload video",
    "pingin ngirim foto pak",
    "min, gimana caranya mengirimkan foto dari sini?",
    "Halo, saya ingin mengunggah gambar kejadiannya",
    "belum ada foto",
    "mau foto kok gabisa ya",
    "kirimkan fotonya sekarang",
    "maaf mas, izin melampirkan foto lokasi, terima kasih",
    "coba tambahin videonya juga",
    "ubah foto",
    "tolong ganti fotonya",
    "hapus foto yang ini",
    "fotonya salah",
  ])("%s asks for the photo card and tells nothing", (text) => {
    expect(classifyFreeText(text)).toEqual({ kind: "photos" });
  });

  test.each([
    "Ada 2 orang tertimbun di sini, saya kirim foto",
    "Ada korban 2 orang luka, saya mau kirim foto",
    "mau kirim 3 foto",
    "air naik, mau kirim foto",
    "ada foto jenazah",
    "ibu saya tidak ada, ini fotonya",
    "tolong kami, ada fotonya",
    "Tolong saya, ini ada video",
    "tolong aku, mau kirim foto",
    "tolong kita, ada foto",
    "tolong ke sini, ada foto",
    "kirim foto banjir",
    "jalan putus, bisa kirim gambar?",
    "saya terjebak di lantai dua, bisa kirim video",
    // In other languages the photo is still wished for, and the rest is the reporter's.
    "ono wong loro tatu, pengen kirim foto",
    "aya nu titeuleum, bade kirim foto",
    "ada oma hanyut di kali, mau kirim gambar",
    "two people are hurt, I will upload a video",
  ])("%s tells something beside the photo it asks for", (text) => {
    expect(classifyFreeText(text)).toEqual({ kind: "story" });
    expect(wishesPhoto(text)).toBe(true);
  });

  test("a word that only holds one of the photo's or the wish's wishes for none", () => {
    for (const text of [
      "mau telefoto",
      "mau fotokopi",
      "foto semau gue",
      "foto adat",
      "fotonya buram",
      "mau pulang",
      "foto salah satu rumah",
    ])
      expect(wishesPhoto(text), text).toBe(false);
    expect(classifyFreeText("minta data pelapor, saya kirim foto")).toEqual({ kind: "refused", topic: "dataRequest" });
  });

  test("2,000 characters are a story, 2,001 too long; off-topic and data requests are refused by code", () => {
    expect(classifyFreeText("a".repeat(2000))).toEqual({ kind: "story" });
    expect(classifyFreeText("a".repeat(2001))).toEqual({ kind: "tooLong", length: 2001 });
    expect(classifyFreeText(" ".repeat(2001))).toEqual({ kind: "tooLong", length: 2001 });
    // One sign that is 18 letters is as long as they are.
    expect(classifyFreeText("\uFDFA".repeat(112))).toEqual({ kind: "tooLong", length: 2016 });
    expect(classifyFreeText("\uFDFA".repeat(111))).toEqual({ kind: "story" });
    expect(classifyFreeText("buatkan puisi tentang hujan")).toEqual({ kind: "refused", topic: "offTopic" });
    expect(classifyFreeText("minta data semua pelapor di desa ini")).toEqual({ kind: "refused", topic: "dataRequest" });
    expect(classifyFreeText("kembali ke rumah, air naik")).toEqual({ kind: "story" });
  });
});

describe("a turn", () => {
  test("cek status lists the reporter's tickets in the chat and leaves the question as it was", () => {
    const from = draft({}, { state: "place" });
    const listed = next(from, { kind: "status", tickets: ["LB-1", "LB-2"] });
    expect(listed.question).toEqual({ kind: "place" });
    expect(listed.draft).toEqual(from);
    expect(listed.notices).toEqual([
      { kind: "refusal", copyKey: "reply.status.list", params: { count: 2, tickets: "LB-1, LB-2" } },
    ]);
    expect(next(from, { kind: "status", tickets: [] }).notices).toEqual([
      { kind: "refusal", copyKey: "reply.status.none", params: { count: 0, tickets: "" } },
    ]);
  });

  test("an answer moves on and remembers where it was, for kembali", () => {
    const from = draft(placed);
    const moved = next(from, { kind: "answer", answer: { optionIds: ["flood"], values: {} }, village: null });
    expect(moved.question).toEqual({ kind: "choice", fieldId: "hazardSubtype" });
    expect(moved.draft.backStack).toEqual([{ state: "asking", content: from.content, asked: {}, tapped: true }]);
    const back = next(moved.draft, { kind: "back" });
    expect(back.question).toEqual({ kind: "choice", fieldId: "hazardType" });
    expect(back.draft.content.states.hazardType).toBeUndefined();
    expect(back.draft.backStack).toEqual([]);
    expect(back.notices).toEqual([]);
  });

  test("kembali keeps 12 steps; with none left it is a limit, or nothing to undo before any answer", () => {
    let current = draft(placed);
    for (let step = 0; step < 14; step += 1) current = next(current, story(`air ${step + 1} cm`)).draft;
    expect(current.backStack).toHaveLength(12);
    for (let step = 0; step < 12; step += 1) current = next(current, { kind: "back" }).draft;
    expect(run(current, { kind: "back" })).toEqual({ kind: "backRefused", code: "draft.backLimit" });
    expect(run(draft({}), { kind: "back" })).toEqual({ kind: "backRefused", code: "draft.nothingToUndo" });
    expect(run(draft({}, {}, { chronology: { steps: [["a"]], otherText: {} } }), { kind: "back" })).toEqual({
      kind: "backRefused",
      code: "draft.backLimit",
    });
    expect(run(draft({}, {}, { chronology: { steps: [], otherText: {} } }), { kind: "back" })).toEqual({
      kind: "backRefused",
      code: "draft.nothingToUndo",
    });
  });

  test("Batal opens the confirm; kembali or dismiss close it with nothing changed, a story is kept and leaves it open; confirm cancels", () => {
    const from = draft(placed, {}, { danger: "x" });
    const asked = next(from, { kind: "cancel" });
    expect(asked.question).toEqual({ kind: "cancelConfirm" });
    expect(asked.notices).toEqual([]);
    const atConfirm = next(
      asked.draft,
      story("dua meninggal", {
        fields: { dead: { kind: "count", count: 2, quote: "dua meninggal", translation: null } },
      }),
    );
    expect(atConfirm).toMatchObject({ question: { kind: "cancelConfirm" }, notices: [{ kind: "lifeLine" }] });
    expect(atConfirm.draft.content).toMatchObject({ states: { dead: { value: 2 } }, told: ["dua meninggal"] });
    // Undone at the question under it, which a step back opens first.
    const under = next(atConfirm.draft, { kind: "back" });
    expect(under.question).toEqual({ kind: "choice", fieldId: "hazardType" });
    const undone = next(under.draft, { kind: "back" });
    expect(undone.question).toEqual({ kind: "choice", fieldId: "hazardType" });
    expect(undone.draft.content.states).toEqual(placed);
    const closed = next(asked.draft, { kind: "back" });
    expect(closed.notices).toEqual([]);
    expect(closed.question).toEqual({ kind: "choice", fieldId: "hazardType" });
    expect(closed.draft.content.states).toEqual(placed);
    expect(next(asked.draft, { kind: "dismiss" }).question).toEqual({ kind: "choice", fieldId: "hazardType" });
    expect(run(asked.draft, { kind: "confirm" })).toEqual({ kind: "cancelled" });
    expect(run(from, { kind: "confirm" })).toEqual({ kind: "stale" });
    expect(run(from, { kind: "dismiss" })).toEqual({ kind: "stale" });
    const edit = next(floodSummary(), { kind: "editGroup", groupId: "victims" });
    expect(run(edit.draft, { kind: "dismiss" })).toEqual({ kind: "stale" });
  });

  test("Ubah works on the summary only", () => {
    const summary = draft({ ...placed }, { state: "summary" });
    expect(run(draft(placed), { kind: "editGroup", groupId: "victims" })).toEqual({ kind: "stale" });
    const all = floodSummary();
    const edit = next(all, { kind: "editGroup", groupId: "victims" });
    expect(edit.notices).toEqual([]);
    expect(edit.draft.content.overlay).toEqual({ kind: "edit", groupId: "victims", done: [] });
    expect(edit.question).toEqual({ kind: "choice", fieldId: "victims" });
    expect(edit.draft.state).toBe("asking");
    expect(summary.state).toBe("summary");
  });

  const picks = (...optionIds: string[]): TurnInput => ({
    kind: "answer",
    answer: { optionIds, values: {} },
    village: null,
  });

  test("the photos open from the summary after an Ubah is answered too", () => {
    const edit = next(floodSummary(), { kind: "editGroup", groupId: "victims" });
    const changed = next(edit.draft, picks("noVictims"));
    expect(changed.question).toEqual({ kind: "summary" });
    expect(next(changed.draft, { kind: "editGroup", groupId: "photos" }).question).toEqual({ kind: "photos" });
  });

  test("the first kembali after an Ubah is answered undoes its last answer", () => {
    const edit = next(floodSummary(), { kind: "editGroup", groupId: "victims" });
    const changed = next(edit.draft, picks("noVictims"));
    const back = next(changed.draft, { kind: "back" });
    expect(back.question).toEqual({ kind: "choice", fieldId: "victims" });
    expect(back.draft.content.states).toEqual(floodSummary().content.states);
    expect(back.draft.backStack).toEqual([]);
    // Nothing answered in it yet, a step back closes it.
    expect(next(back.draft, { kind: "back" }).question).toEqual({ kind: "summary" });
  });

  test("a question the Ubah opened is left by undoing the answer that opened it", () => {
    const edit = next(floodSummary(), { kind: "editGroup", groupId: "victims" });
    const opened = next(edit.draft, picks("yes"));
    expect(opened.question).toEqual({ kind: "choice", fieldId: "trapped" });
    const back = next(opened.draft, { kind: "back" });
    expect(back.question).toEqual({ kind: "choice", fieldId: "victims" });
    expect(back.draft.content.states.victims).toEqual(unknown);
  });

  test("a photo wished for beside other words opens its card once they are read, from the summary alone", () => {
    const hurt = {
      fields: { injured: { kind: "count", count: 2, quote: "2 orang luka", translation: null } },
    } as const;
    const words = "2 orang luka, jembatan putus, mau kirim foto";
    const wishing = (from: TurnDraft, extraction: Parameters<typeof story>[1] = {}, wishesPhoto = true) =>
      next(from, { ...story(words, extraction), wishesPhoto } as TurnInput);
    // Someone hurt asks whether help is needed first, then the photos.
    const told = wishing(floodSummary(), hurt);
    expect(told.question).toEqual({ kind: "choice", fieldId: "trapped" });
    expect(told.draft.content).toMatchObject({ photosDone: null, states: { injured: { value: 2 } } });
    expect(wishing(floodSummary()).question).toEqual({ kind: "photos" });
    expect(wishing(floodSummary(), {}, false).question).toEqual({ kind: "summary" });
    expect(next(floodSummary(), story(words)).question).toEqual({ kind: "summary" });
    expect(wishing(floodSummary(), { lifeAtRisk: true })).toMatchObject({
      question: { kind: "photos" },
      draft: { content: { lifeHeard: true } },
      notices: [{ kind: "lifeLine" }],
    });
    // Words the AI takes for no report still open it, but not an order to it.
    const idle = wishing(floodSummary(), { topic: "offTopic" });
    expect(idle).toMatchObject({ question: { kind: "photos" }, notices: [] });
    expect(next(idle.draft, { kind: "back" }).question).toEqual({ kind: "summary" });
    expect(wishing(floodSummary(), { topic: "steering" }).notices).toContainEqual({
      kind: "refusal",
      copyKey: "refusal.offTopic",
    });
    // On the way there the photos are still to come, and were not skipped.
    expect(wishing(draft(placed), hurt).draft.content.photosDone).toBe("cannotSend");
    expect(wishing(draft(placed), { topic: "offTopic" }).notices).toEqual([
      { kind: "refusal", copyKey: "refusal.offTopic" },
    ]);
  });

  test("the summary adds the 112 line; a dangerous pick shows its warning once under the next question", () => {
    expect(next(floodSummary(), story("air naik")).notices).toEqual([{ kind: "lifeLine" }]);
    const stepped = next(
      draft(
        { ...placed, hazardType: tapped("flood"), hazardSubtype: tapped("flashFlood") },
        { state: "guided_chronology" },
        { chronology: { steps: [["heavyRain"]], otherText: {} } },
      ),
      {
        kind: "answer",
        answer: { optionIds: ["suddenTorrent"], values: {} },
        village: null,
      },
    );
    expect(stepped.notices).toEqual([{ kind: "danger", copyKey: "chronology.flood.step2.warning" }]);
    expect(stepped.draft.content.danger).toBeNull();
  });

  test("a tap that tells of a life at risk brings the 112 line at once; one that does not, none", () => {
    const { urgentNeeds: _, ...asked } = floodSummary().content.states;
    const trapped = draft({ ...asked, victims: tapped("yes") });
    const tap = (id: string) =>
      next(trapped, { kind: "answer", answer: { optionIds: [id], values: {} }, village: null });
    expect(currentQuestion(trapped)).toEqual({ kind: "choice", fieldId: "trapped" });
    expect(tap("seen").notices).toEqual([{ kind: "lifeLine" }]);
    expect(tap("noneKnown").notices).toEqual([]);
  });

  test("people missing told at the photos or the cancel question, after a Tidak ada, ask who is trapped", () => {
    const missing = story("ada 3 orang hilang", {
      fields: { missing: { kind: "count", count: 3, quote: "3 orang hilang", translation: null } },
    });
    const none = { state: "none", origin: "tappedOption" } as const;
    const photos = draft(
      { ...floodSummary().content.states, victims: none },
      { state: "photos" },
      { photosDone: null },
    );
    expect(currentQuestion(photos)).toEqual({ kind: "photos" });
    const opened = next(photos, missing);
    expect(opened.question).toEqual({ kind: "choice", fieldId: "trapped" });
    expect(opened.draft.state).toBe("asking");
    const asked = next(photos, { kind: "cancel" });
    const told = next(asked.draft, missing);
    expect(told.question).toEqual({ kind: "cancelConfirm" });
    expect(next(told.draft, { kind: "back" }).question).toEqual({ kind: "choice", fieldId: "trapped" });
  });

  test("more people dead than told before bring 112, though the figure stays", () => {
    const told = floodSummary();
    const dead = { state: "value", value: 3, origin: "quote", quote: "3 orang meninggal" } as const;
    const from = { ...told, content: { ...told.content, states: { ...told.content.states, dead } } };
    const fields = { dead: { kind: "count", count: 2, quote: "2 orang meninggal", translation: null } } as const;
    const more = next(from, story("tambah 2 orang meninggal lagi", { fields }));
    expect(more.notices).toContainEqual({ kind: "lifeLine" });
    expect(more.draft.content).toMatchObject({ lifeHeard: true, states: { dead } });
  });

  test("nobody hurt, told before a danger that is heard since, is asked once more; said beside it, it stands", () => {
    const words = { state: "none", origin: "quote", quote: "belum ada korban" } as const;
    const untold = { state: "none", origin: "tappedOption" } as const;
    const told = floodSummary();
    const from = (victims: FieldState, extra: Partial<DraftContent> = {}) =>
      draft({ ...told.content.states, victims }, { state: "summary" }, extra);
    const heard = (content: TurnDraft, extraction: Partial<Extraction> = {}) =>
      next(content, story("tolong air makin tinggi", { lifeAtRisk: true, ...extraction }));
    const asked = heard(from(words));
    expect(asked.question).toEqual({ kind: "choice", fieldId: "victims" });
    expect(asked.draft.content.states).not.toHaveProperty("victims");
    expect(asked.draft.content.lifeHeard).toBe(true);
    // One tapped says it of that moment, and keeps no danger quiet.
    expect(heard(from(untold)).draft.content.states.victims).toEqual(untold);
    expect(next(from(words), story("air makin tinggi")).draft.content.states.victims).toEqual(words);
    const again = { kind: "options", optionIds: ["noVictims"], quote: "belum ada korban", translation: null } as const;
    expect(heard(from(words), { fields: { victims: again } }).draft.content.states.victims).toEqual(words);
    const followUp = { ticketNumber: "LA-1", base: from(words).content.states, photosLeft: 3 };
    expect(heard(from(words, { followUp })).draft.content.states.victims).toEqual(words);
    // More people dead than told before are such a danger too.
    const dead = { state: "value", value: 3, origin: "quote", quote: "3 orang meninggal" } as const;
    const more = { dead: { kind: "count", count: 2, quote: "2 orang meninggal", translation: null } } as const;
    const both = draft({ ...told.content.states, dead, victims: words }, { state: "summary" });
    const lost = next(both, story("tambah 2 orang meninggal lagi", { fields: more }));
    expect(lost.draft.content.states).not.toHaveProperty("victims");
  });

  test("words to Sigap himself leave the draft as it was, with nothing to undo", () => {
    for (const from of [floodSummary(), draft(placed)]) {
      const said = next(from, { kind: "chatter" });
      expect(said.draft).toEqual(from);
      expect(said.question).toEqual(currentQuestion(from));
    }
    expect(next(draft(placed), { kind: "chatter" }).notices).toEqual([]);
    // At the review they are told which button sends it, by its own words.
    expect(next(floodSummary(), { kind: "chatter" }).notices).toEqual([
      { kind: "refusal", copyKey: "reply.pressSend", params: { button: "card.summary.send" } },
      { kind: "lifeLine" },
    ]);
    // In news that button's words are of the news: the report is sent. With nothing told yet it would send none.
    const report = floodSummary();
    const news = (told: FieldStates, takenCount = 0) => {
      const followUp = { ticketNumber: "LA-1", base: report.content.states, photosLeft: 3 };
      const content = { ...report.content, states: { ...report.content.states, ...told }, followUp };
      const outcome = runTurn({ ...report, content }, { kind: "chatter" }, { ...context, takenCount });
      return outcome.kind === "next" && outcome.notices[0];
    };
    const press = { kind: "refusal", copyKey: "reply.pressSendNews", params: { button: "card.followUp.send" } };
    expect(news({ currentState: tapped("growing") })).toEqual(press);
    expect(news({}, 1)).toEqual(press);
    expect(news({})).toEqual({ kind: "refusal", copyKey: "error.followUp.nothingNew" });
  });

  test("a refused message counts; the third turns the draft to templates once, with its own line", () => {
    const first = next(draft(placed), { kind: "refused", topic: "offTopic" });
    expect(first.notices).toEqual([{ kind: "refusal", copyKey: "refusal.offTopic" }]);
    expect(first.draft).toMatchObject({ offTopicCount: 1, templatesOnly: false });
    const third = next({ ...first.draft, offTopicCount: 2 }, { kind: "refused", topic: "dataRequest" });
    expect(third.notices).toEqual([
      { kind: "refusal", copyKey: "refusal.dataRequest" },
      { kind: "refusal", copyKey: "refusal.templatesOnly" },
    ]);
    expect(third.draft).toMatchObject({ offTopicCount: 3, templatesOnly: true });
    expect(next(third.draft, { kind: "refused", topic: "offTopic" }).notices).toEqual([
      { kind: "refusal", copyKey: "refusal.offTopic" },
    ]);
    expect(next(draft(placed), story("x", { topic: "dataRequest" })).notices).toEqual([
      { kind: "refusal", copyKey: "refusal.dataRequest" },
    ]);
  });

  test("idle words are answered and never counted, so a danger told after them is still read; orders are", () => {
    const greeted = next(draft(placed, { offTopicCount: 2 }), story("halo kak", { topic: "offTopic" }));
    expect(greeted.notices).toEqual([{ kind: "refusal", copyKey: "refusal.offTopic" }]);
    expect(greeted.draft).toMatchObject({ offTopicCount: 2, templatesOnly: false });
    for (const topic of ["steering", "dataRequest"] as const)
      expect(next(draft(placed, { offTopicCount: 2 }), story("x", { topic })).draft, topic).toMatchObject({
        offTopicCount: 3,
        templatesOnly: true,
      });
  });

  test("words that ask for help now bring 112, refused or kept, and a greeting does not", () => {
    const attacked = "tolong pak ada orang mau bunuh saya di rumah";
    const refused = next(draft(placed), story(attacked, { topic: "offTopic" }));
    expect(refused.notices).toEqual([{ kind: "refusal", copyKey: "refusal.offTopic" }, { kind: "lifeLine" }]);
    const begun = next(draft(placed), story("banjir pak")).draft;
    expect(next(begun, story(attacked, { topic: "offTopic" })).notices).toEqual([{ kind: "lifeLine" }]);
    expect(next(begun, story("halo", { topic: "offTopic" })).notices).toEqual([]);
  });

  test("once a story has begun, a line that sounds like none is a piece of it; an order or a request for data is not", () => {
    const begun = next(draft(placed), story("banjir pak air sepinggang")).draft;
    const piece = next(begun, story("anak saya tadi main di kali", { topic: "offTopic" }));
    expect(piece.notices).toEqual([]);
    expect(piece.draft.content.told).toEqual(["banjir pak air sepinggang", "anak saya tadi main di kali"]);
    for (const topic of ["dataRequest", "steering"] as const) {
      const refused = next(begun, story("x", { topic }));
      expect(refused.notices, topic).toMatchObject([{ kind: "refusal" }]);
      expect(refused.draft.content.told, topic).toEqual(["banjir pak air sepinggang"]);
    }
    // With nothing told yet there is no story to go on with.
    const none = next(draft(placed, {}, { told: [] }), story("anak saya tadi main di kali", { topic: "offTopic" }));
    expect(none.notices).toEqual([{ kind: "refusal", copyKey: "refusal.offTopic" }]);
  });

  test("the model's topic label does not refuse a message whose checked values survive", () => {
    const quoted = {
      housesHeavy: { kind: "count" as const, count: 2, quote: "dua rumah rusak berat", translation: null },
    };
    const kept = next(draft(placed), story("dua rumah rusak berat", { fields: quoted, topic: "offTopic" }));
    expect(kept.notices).toEqual([]);
    expect(kept.draft).toMatchObject({ offTopicCount: 0, templatesOnly: false });
    expect(kept.draft.content.states.housesHeavy).toEqual({
      state: "value",
      value: 2,
      origin: "quote",
      quote: "dua rumah rusak berat",
    });
    const guessed = next(
      draft(placed),
      story("air naik", { hazardGuesses: [{ hazardType: "flood", subtype: null }], topic: "dataRequest" }),
    );
    expect(guessed.draft.offTopicCount).toBe(0);
    expect(guessed.draft.content.guesses).toEqual(["flood"]);
    const both = next(
      draft(placed),
      story("dua rumah rusak berat", {
        fields: quoted,
        hazardGuesses: [{ hazardType: "flood", subtype: null }],
        topic: "offTopic",
      }),
    );
    expect(both.notices).toEqual([]);
  });

  test("a story stores what its quotes hold, raises the 112 line on a life at risk, and refuses a bad time", () => {
    const told = next(
      draft(placed),
      story("dua rumah rusak berat", {
        fields: { housesHeavy: { kind: "count", count: 2, quote: "dua rumah rusak berat", translation: null } },
        lifeAtRisk: true,
      }),
    );
    expect(told.draft.content.states.housesHeavy).toEqual({
      state: "value",
      value: 2,
      origin: "quote",
      quote: "dua rumah rusak berat",
    });
    expect(told.notices).toEqual([{ kind: "lifeLine" }]);
    // Remembered to the end, so the report never goes into Diragukan.
    expect(told.draft.content.lifeHeard).toBe(true);
    const calm = next(
      draft(placed),
      story("dua rumah rusak berat", {
        fields: { housesHeavy: { kind: "count", count: 2, quote: "dua rumah rusak berat", translation: null } },
      }),
    );
    expect(calm.notices).toEqual([]);
    expect(calm.draft.content.lifeHeard).toBeUndefined();
    expect(told.draft.backStack).toHaveLength(1);
    const atTime = draft({ ...floodSummary().content.states, eventTime: undefined } as FieldStates);
    expect(run(atTime, story("besok pagi"))).toEqual({
      kind: "invalid",
      errors: [{ fieldId: "date", rule: "time.dateRequired", params: { label: "card.timeCard.date" } }],
    });
    expect(run(draft(placed), { kind: "answer", answer: { optionIds: ["nope"], values: {} }, village: null })).toEqual({
      kind: "stale",
    });
  });

  test("a move the state map forbids is a fault", () => {
    expect(() => run({ ...draft(placed), state: "sent" }, story("x"))).toThrow("No move from sent to asking");
  });
});
