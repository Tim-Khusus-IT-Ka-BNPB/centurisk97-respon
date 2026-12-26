import { describe, expect, test } from "vitest";
import { msOfWork, timedTest } from "../../testing/timed";
import { context, floodSummary, nothing, placed, said, tapped, unknown } from "../../testing/turn";
import { type Extraction, validateExtraction } from "../extraction";
import type { FieldState, FieldStates, PlaceValue } from "../fieldState";
import type { FieldId } from "../fields/catalogue";
import { applyAnswer } from "./answer";
import { type DraftContent, EMPTY_CONTENT } from "./content";
import { applyStory, isChatter, isCorrection, isRemark } from "./freeText";
import { nextQuestion } from "./next";

describe("words to Sigap himself", () => {
  const summary = { kind: "summary" } as const;
  test.each([
    "sudah benar",
    "sudah benar semua, kirim",
    "terima kasih banyak",
    "tunggu sebentar",
    "tolong hapus laporan ini",
    "tolong dikirim sekarang",
    "send it now please",
    "kirim laporan ini",
    "kirim",
    "ok",
    "Oke pak, sudah saya kirim ya",
    "skip",
    "saya tidak punya foto",
    "thank you very much",
    "ok [nomor HP]",
    "selesai",
    "belum",
    "blum",
    "tidak, benar semua",
    "sudah, selesai",
  ])("%s tells the officers nothing", (text) => {
    expect(isChatter(summary, text)).toBe(true);
  });

  test.each([
    "tolong",
    "tolong saya",
    "tolong kirim bantuan",
    "please",
    "laporan ini",
    "sekarang",
    "tidak ada",
    "sudah surut",
    "benar, kakek saya hanyut",
    "lokasinya di belakang masjid",
    "kami tunggu",
    "👍",
  ])("%s is the story's", (text) => {
    expect(isChatter(summary, text)).toBe(false);
  });

  test.each([
    "Lokasinya salah!",
    "salah alamat pak",
    "bukan lokasi itu",
    "laporan saya salah",
    "datanya keliru",
    "lokasinya tidak benar",
    "alamat gak bener",
    "tolong ubah lokasi",
    "ganti alamat",
    "datanya mau diubah",
    "change the location please",
    "wrong location",
    "sudah selesai",
    "belum selesai",
    "belom selesai",
    "datanya blm bener",
    "semuanya selesai",
  ])("%s says what is wrong, to be changed or over, which the officers read", (text) => {
    expect(isRemark(text)).toBe(true);
    for (const question of [summary, { kind: "photos" }] as const) expect(isChatter(question, text)).toBe(false);
  });

  test("a bare word that something is wrong is told on the review, and under a question asks it again", () => {
    for (const text of ["salah", "bukan ini pak", "ubah"]) {
      expect(isChatter(summary, text)).toBe(false);
      expect(isChatter({ kind: "photos" }, text)).toBe(true);
    }
    for (const text of ["ok", "tunggu sebentar", "saya salah foto", "lokasinya salah, ada banjir", "tolong"])
      expect(isRemark(text)).toBe(false);
  });

  test("a wish to send a photo and nothing else tells nothing, on any question before its card comes back at the review", () => {
    for (const text of ["mau kirim foto boleh?", "tambah foto"]) {
      expect(isChatter({ kind: "place" }, text)).toBe(true);
      expect(isChatter(summary, text)).toBe(false);
      expect(isChatter({ kind: "textQuestion", fieldId: "schoolNames" }, text)).toBe(false);
    }
    expect(isChatter({ kind: "place" }, "ada foto jenazah")).toBe(false);
  });

  test("are none where they answer the card", () => {
    const figures = { kind: "numberForm", groupId: "victims", fieldIds: ["dead"] } as const;
    const time = { kind: "eventTime" } as const;
    expect(isChatter({ kind: "textQuestion", fieldId: "schoolNames" }, "ok")).toBe(false);
    expect(isChatter(figures, "gak")).toBe(false);
    expect(isChatter(figures, "ok")).toBe(true);
    expect(isChatter(time, "ya sekarang")).toBe(false);
    expect(isChatter(time, "ok")).toBe(true);
    expect(isChatter(summary, "ya sekarang")).toBe(true);
    expect(isChatter(summary, "tidak")).toBe(true);
  });
});

describe("a story applied", () => {
  const question = { kind: "numberForm", groupId: "victims", fieldIds: ["dead", "missing"] } as const;
  const apply = (
    states: FieldStates,
    text: string,
    fields: Extraction["fields"] = {},
    content: Partial<DraftContent> = {},
    at = question as Parameters<typeof applyStory>[0],
  ) => applyStory(at, { ...EMPTY_CONTENT, states, ...content }, said(text), { ...nothing, fields }, context);

  test("keeps the reporter's stories, masked, the whole story the chronology keeps, up to the last forty", () => {
    const first = apply({}, "banjir di kampung");
    expect(first.kind === "applied" && first.content.told).toEqual(["banjir di kampung"]);
    const told = ["satu", "dua", "tiga", "empat", "lima", "enam"];
    const seventh = apply({}, "tujuh", {}, { told });
    expect(seventh.kind === "applied" && seventh.content.told).toEqual([...told, "tujuh"]);
    const forty = Array.from({ length: 40 }, (_, index) => `pesan ${index}`);
    const more = apply({}, "baru", {}, { told: forty });
    expect(more.kind === "applied" && more.content.told).toEqual([...forty.slice(1), "baru"]);
  });

  test.each([
    ["dead", { kind: "count", count: 1, quote: "w", translation: null }, true],
    ["missing", { kind: "count", count: 1, quote: "w", translation: null }, true],
    ["injured", { kind: "count", count: 1, quote: "w", translation: null }, true],
    ["dead", { kind: "count", count: 0, quote: "w", translation: null }, false],
    ["trapped", { kind: "options", optionIds: ["seen"], quote: "w", translation: null }, true],
    ["trapped", { kind: "options", optionIds: ["heardOf"], quote: "w", translation: null }, true],
    ["trapped", { kind: "options", optionIds: ["noneKnown"], quote: "w", translation: null }, false],
    ["medicalHelp", { kind: "options", optionIds: ["seriousInjuries"], quote: "w", translation: null }, true],
    ["medicalHelp", { kind: "options", optionIds: ["suddenIllness"], quote: "w", translation: null }, true],
    ["medicalHelp", { kind: "options", optionIds: ["both"], quote: "w", translation: null }, true],
    ["medicalHelp", { kind: "options", optionIds: ["handled"], quote: "w", translation: null }, false],
  ] as const)("%s told as %o answers Ada korban: %s", (fieldId, value, yes) => {
    const told = apply({}, "w", { [fieldId]: value } as Extraction["fields"]);
    expect(told.kind === "applied" && told.content.states.victims?.state === "value").toBe(yes);
  });

  test("more of the story after the chronology is settled joins it, and so do words on the summary that tell more than an answer", () => {
    const value = { steps: [[], ["slowRise"]], otherText: {}, note: "Air naik.", text: "x" };
    const settled = {
      hazardType: { state: "value", value: "flood", origin: "tappedOption" },
      chronology: { state: "value", value, origin: "quote", quote: "Air naik." },
    } as FieldStates;
    const later = apply(settled, "rumah roboh", {}, {}, { kind: "choice", fieldId: "victims" });
    expect(later.kind === "applied" && later.content.states.chronology).toEqual({
      state: "value",
      value: {
        ...value,
        note: "Air naik. rumah roboh.",
        text: "chronology.flood.step2.option.slowRise.phrase. Air naik. rumah roboh.",
      },
      origin: "quote",
      quote: "Air naik. rumah roboh.",
    });
    const tapped = { ...settled, chronology: { state: "value", value, origin: "tappedOption" } } as FieldStates;
    const onTaps = apply(tapped, "rumah roboh", {}, {}, { kind: "choice", fieldId: "victims" });
    expect(onTaps.kind === "applied" && onTaps.content.states.chronology).toMatchObject({
      origin: "tappedOption",
      value: { note: "Air naik. rumah roboh." },
    });
    expect(onTaps.kind === "applied" && "quote" in (onTaps.content.states.chronology as object)).toBe(false);
    const roofs = { housesHeavy: { kind: "count", count: 2, quote: "dua rumah roboh", translation: null } } as const;
    const onSummary = (text: string, fields: Extraction["fields"] = {}) => {
      const told = apply(settled, text, fields, {}, { kind: "summary" });
      const state = told.kind === "applied" ? told.content.states.chronology : undefined;
      return state?.state === "value" && (state.value as { note: string | null }).note;
    };
    expect(onSummary("maaf, rumah roboh")).toBe("Air naik. maaf, rumah roboh.");
    expect(onSummary("salah tulis, jalan putus")).toBe("Air naik. salah tulis, jalan putus.");
    expect(onSummary("dua rumah roboh, jembatan putus", roofs)).toBe("Air naik. dua rumah roboh, jembatan putus.");
    // The words of a correction are left out only beside the answer they put right.
    for (const text of ["ini bukan banjir biasa", "koreksi, longsor", "bukan 3 orang meninggal"])
      expect(onSummary(text), text).toBe(`Air naik. ${text}.`);
    expect(onSummary("dua rumah roboh, tadi laporan kami", roofs)).toBe(
      "Air naik. dua rumah roboh, tadi laporan kami.",
    );
    // A time says nothing of what else is told beside it, in its own clause or another.
    for (const text of [
      "kemarin sore air masuk masjid",
      "tadi pagi rt05",
      "kejadiannya kemarin jam 9 malam, jembatan putus total",
    ])
      expect(onSummary(text), text).toBe(`Air naik. ${text}.`);
    for (const text of [
      "kejadiannya kemarin jam 9 malam",
      "ralat, waktunya kemarin sekitar jam 9 malam",
      "kemarin jam 9 malam, lurah",
    ])
      expect(onSummary(text), text).toBe("Air naik.");
    // In another language they are judged as they were translated.
    const sunda = applyStory(
      { kind: "summary" },
      { ...EMPTY_CONTENT, states: settled },
      said("kajadianana kamari peuting"),
      { ...nothing, indonesian: "kejadiannya kemarin malam" },
      context,
    );
    expect(sunda).toMatchObject({ changed: ["eventTime"], content: { states: { chronology: settled.chronology } } });
    // The answer says it already, and a word or two to Sigap tells nothing.
    for (const text of ["dua rumah roboh", "koreksi, dua rumah roboh bukan tiga"])
      expect(onSummary(text, roofs), text).toBe("Air naik.");
    expect(onSummary("ya, kirim")).toBe("Air naik.");
    expect(onSummary("dua rumah roboh, uji@contoh.id 081234567890", roofs)).toBe("Air naik.");
    // A Ya to who is hurt, held or needs a doctor says nothing of who or where; a none, and a none who does, says it all.
    const options = (id: string, quote: string) =>
      ({ kind: "options", optionIds: [id], quote, translation: null }) as const;
    for (const fields of [
      { victims: options("yes", "kakek terjebak di loteng") },
      { trapped: options("seen", "kakek terjebak di loteng") },
      { medicalHelp: options("both", "kakek terjebak di loteng") },
    ])
      expect(onSummary("kakek terjebak di loteng", fields)).toBe("Air naik. kakek terjebak di loteng.");
    for (const fields of [
      { victims: options("noVictims", "tidak ada korban") },
      { trapped: options("noneTrapped", "tidak ada korban") },
    ])
      expect(onSummary("tidak ada korban", fields)).toBe("Air naik.");
    const noted = { ...settled, chronology: { ...settled.chronology, value: { ...value, note: null } } } as FieldStates;
    const first = apply(noted, "rumah roboh", {}, {}, { kind: "choice", fieldId: "victims" });
    expect(first.kind === "applied" && first.content.states.chronology).toMatchObject({
      value: { note: "rumah roboh." },
    });
    const time = apply(settled, "kemarin jam 9", {}, {}, { kind: "eventTime" });
    expect(time.kind === "applied" && time.content.states.chronology).toEqual(settled.chronology);
  });

  test("how many more leaves the figure told before, and joins the story", () => {
    const more = (id: FieldId, text: string, before?: FieldState, indonesian: string | null = null) => {
      const fields = { [id]: { kind: "count", count: 2, quote: "2", translation: null } } as Extraction["fields"];
      const chronology = {
        state: "value",
        value: { steps: [], otherText: {}, note: null, text: "" },
        origin: "quote",
        quote: "",
      } as const;
      const states = { hazardType: tapped("flood"), chronology, ...(before && { [id]: before }) } as FieldStates;
      const told = applyStory(
        { kind: "summary" },
        { ...EMPTY_CONTENT, states },
        said(text),
        { ...nothing, fields, indonesian },
        context,
      );
      if (told.kind !== "applied") throw new Error(told.kind);
      const { [id]: now, chronology: story } = told.content.states;
      return [now?.state === "value" && now.value, (story as typeof chronology).value.note, told.heard];
    };
    const three = { state: "value", value: 3, origin: "quote", quote: "3 orang meninggal" } as const;
    const text = "tambah 2 orang meninggal lagi";
    expect(more("dead", text, three)).toEqual([3, `${text}.`, true]);
    expect(more("dead", "two more dead bodies", three, text)).toEqual([3, "two more dead bodies.", true]);
    // More houses are no more lives at risk.
    expect(more("housesHeavy", "tambah 2 rumah rusak berat", three)).toEqual([3, "tambah 2 rumah rusak berat.", false]);
    // A figure of all is taken, but no smaller one, and so is one beside none told before.
    const now = "sekarang 2 orang meninggal";
    expect(more("dead", now, { ...three, value: 1 })).toMatchObject({ 0: 2, 2: false });
    expect(more("dead", now, three)).toEqual([3, `${now}.`, true]);
    for (const before of [undefined, unknown, { state: "none", origin: "boxEntry" } as const])
      expect(more("dead", text, before)).toMatchObject({ 0: 2, 2: false });
  });

  test("words at the time card that tell no time, or only refuse one, are kept, and it asks on", () => {
    for (const text of ["ya pak", "bukan jam 6 pak"])
      expect(apply({}, text, {}, {}, { kind: "eventTime" }), text).toMatchObject({
        kind: "applied",
        content: { states: {}, told: [text] },
      });
  });

  test("only words that are not the card's own answer are kept as the story", () => {
    const time = apply({}, "kemarin jam 9", {}, {}, { kind: "eventTime" });
    expect(time.kind === "applied" && time.content.told).toEqual([]);
  });

  test("a story that says when answers the time card, unless the time is already known", () => {
    const told = apply({}, "Longsor tadi pagi jam 7 menimpa rumah");
    expect(told.kind === "applied" && told.content.states.eventTime).toEqual({
      state: "value",
      value: { kind: "dateTime", localDate: "2026-11-23", localTime: "07:00", zone: "WIB" },
      origin: "quote",
      quote: "Longsor tadi pagi jam 7 menimpa rumah",
    });
    const known = {
      eventTime: { state: "value", value: { kind: "olderThan30Days" }, origin: "tappedOption" },
    } as const;
    expect(apply(known, "tadi pagi jam 7").kind === "applied" && apply(known, "tadi pagi jam 7")).toMatchObject({
      content: { states: known },
    });
    const timeless = apply({}, "rumah tertimbun longsor");
    expect(timeless.kind === "applied" && timeless.content.states.eventTime).toBeUndefined();
  });

  test("the time quotes the clause that tells it, or the whole message where no one clause does", () => {
    const quote = (text: string, indonesian: string | null = null) => {
      const told = applyStory(question, EMPTY_CONTENT, said(text), { ...nothing, indonesian }, context);
      return told.kind === "applied" && (told.content.states.eventTime as { quote?: string } | undefined)?.quote;
    };
    for (const [text, clause] of [
      ["Tolong pak. Longsor tadi pagi jam 7.30, 5 rumah tertimbun; jalan putus", "Longsor tadi pagi jam 7.30"],
      ["rumah hanyut!\nkejadian tanggal 20/11, jembatan putus", "kejadian tanggal 20/11"],
      ["rumah hanyut,banjir jam 5,30 tadi pagi", "banjir jam 5,30 tadi pagi"],
      ["air naik kemarin, sekarang surut", "air naik kemarin"],
    ] as const)
      expect(quote(text), text).toBe(clause);
    for (const text of [
      "longsor tadi malam, sekitar jam 9, rumah tertimbun",
      "banjir semalam. Mulainya jam 11",
      "banjir 20/11, air masuk",
    ])
      expect(quote(text), text).toBe(text);
    expect(quote("caah tadi peuting, imah kabawa", "banjir tadi malam, rumah hanyut")).toBe(
      "caah tadi peuting, imah kabawa",
    );
    // Kept until the place tells its zone, it is quoted the same way.
    const early = { ...context, nowMs: Date.parse("2026-11-19T06:00:00+07:00") };
    const read = (text: string, indonesian: string | null = null) => {
      const told = applyStory(question, EMPTY_CONTENT, said(text), { ...nothing, indonesian }, early);
      return told.kind === "applied" && told.content.timeRead?.quote;
    };
    expect(read("rumah retak, gempa tadi jam 7 pagi")).toBe("gempa tadi jam 7 pagi");
    expect(read("rumah retak, my leg is sore", "rumah retak, gempa tadi jam 7 pagi")).toBe(
      "rumah retak, my leg is sore",
    );
  });

  test("words of the message before, or of now, do not say when it happened, except on the time card", () => {
    const time = (text: string, at = question as Parameters<typeof applyStory>[0]) => {
      const told = apply({}, text, {}, {}, at);
      return told.kind === "applied" && told.content.states.eventTime;
    };
    for (const text of [
      "tolong abaikan yang tadi, rumah saya longsor hari senin",
      "lupakan tadi, longsornya minggu lalu",
      "pesan saya tadi salah, longsornya minggu lalu",
      "banjir sudah seminggu, sekarang butuh makanan",
    ])
      expect(time(text), text).toBeUndefined();
    const today = { value: { kind: "dateOnly", localDate: "2026-11-23" } };
    expect(time("korban yang tadi pagi hanyut belum ketemu")).toMatchObject(today);
    expect(time("sekarang banjir, mulainya tadi pagi")).toMatchObject(today);
    expect(time("sekarang", { kind: "eventTime" })).toMatchObject(today);
    const card = apply({}, "sekarang", {}, {}, { kind: "eventTime" });
    expect(card.kind === "applied" && card.content.timeRead?.words).toBe("sekarang");
  });

  timedTest("a long line is read at once, whatever dates and clauses it repeats", () => {
    const work = msOfWork(() => {
      for (const part of ["1/2 ", "rt . : ", " ", "tanggal ", "21 ", "jam 7. ", "kejadiannya ", "tadi main ", "1,2.3"])
        apply({}, part.repeat(2000), {}, {}, { kind: "summary" });
    });
    expect(work).toBeLessThan(1500);
  });

  test("when someone did an everyday thing is not when it happened, unless the line tells of the event", () => {
    const time = (
      text: string,
      extraction: Partial<Extraction> = {},
      at = question as Parameters<typeof applyStory>[0],
    ) => {
      const told = applyStory(at, EMPTY_CONTENT, said(text), { ...nothing, ...extraction }, context);
      return told.kind === "applied" && told.content.states.eventTime;
    };
    for (const text of [
      "anak saya tadi main di kali",
      "Tadi pagi bapak berangkat ke sawah.",
      "kemarin kami mancing di sungai",
      "ibu tadi pergi pasar",
    ])
      expect(time(text), text).toBeUndefined();
    const today = { value: { kind: "dateOnly", localDate: "2026-11-23" } };
    const text = "anak saya tadi main di kali";
    expect(time(text, { lifeAtRisk: true })).toMatchObject(today);
    // The kind told of before, read again, is not told in this line; one named in it is.
    expect(time(text, { hazardGuesses: [{ hazardType: "flood", subtype: null }] })).toBeUndefined();
    expect(time("banjir tadi pas anak saya main di kali")).toMatchObject(today);
    expect(time(text, { fields: { roads: { kind: "count", count: 2, quote: "x", translation: null } } })).toMatchObject(
      today,
    );
    expect(time("tadi main di kali, tiba tiba air naik")).toMatchObject(today);
    expect(time("tadi pagi kami pergi ke pengungsian")).toMatchObject(today);
    // Nor is it kept to be read where the place is known.
    const early = { ...context, nowMs: Date.parse("2026-11-19T06:00:00+07:00") };
    const read = (words: string) => applyStory(question, EMPTY_CONTENT, said(words), nothing, early);
    expect(read("anak saya mandi tadi jam 7 pagi")).not.toHaveProperty("content.timeRead");
    expect(read("gempa tadi jam 7 pagi")).toHaveProperty("content.timeRead");
    // On the time card it is the answer.
    expect(time(text, {}, { kind: "eventTime" })).toMatchObject(today);
  });

  test("a time told in another language is read as it was translated, in the story and on the time card", () => {
    const text = "caah tadi peuting";
    for (const at of [question, { kind: "eventTime" }] as const)
      expect(
        applyStory(at, EMPTY_CONTENT, said(text), { ...nothing, indonesian: "banjir tadi malam" }, context),
      ).toMatchObject({
        content: {
          states: { eventTime: { value: { kind: "dateOnly", localDate: "2026-11-22" }, origin: "quote", quote: text } },
        },
      });
    // Words that look like a time only before they are translated are more of the story.
    expect(
      applyStory(
        { kind: "eventTime" },
        EMPTY_CONTENT,
        said("my leg is sore"),
        { ...nothing, indonesian: "kaki saya sakit" },
        context,
      ),
    ).toMatchObject({ kind: "applied", content: { states: {}, told: ["my leg is sore"] } });
  });

  describe("a time told before the place", () => {
    const village = (villageCode: string) => ({ ...(placed.place as { value: PlaceValue }).value, villageCode });
    const [JAVA, BALI, PAPUA] = ["32.01.01.2001", "51.01.01.2001", "91.01.01.2001"];
    const place = (content: DraftContent, villageCode: string, reading = false) => {
      const answer = { optionIds: reading ? ["confirm"] : [], values: {} };
      const placeReading = reading ? { village: village(villageCode), nearby: [], showNearby: false } : null;
      const at = { kind: reading ? "placeConfirm" : "place" } as const;
      // Chosen an hour after the words were typed.
      const later = { ...context, nowMs: context.nowMs + 3_600_000 };
      const result = applyAnswer(
        at,
        answer,
        { ...content, placeReading },
        later,
        reading ? null : village(villageCode),
      );
      if (result.kind !== "applied") throw new Error(result.kind);
      expect(result.content.states.place).toMatchObject({ value: { villageCode } });
      return result.content.states.eventTime;
    };
    const tell = (text: string, at: string, indonesian: string | null = null, before: Partial<DraftContent> = {}) => {
      const typed = { ...context, nowMs: Date.parse(at) };
      const start = { ...EMPTY_CONTENT, ...before };
      const told = applyStory({ kind: "place" }, start, said(text), { ...nothing, indonesian }, typed);
      if (told.kind !== "applied") throw new Error(told.kind);
      return told.content;
    };

    test.each([
      // 09.00 and 00.30 in Papua, 09.00 in Bali.
      ["banjir tadi jam 3 pagi", "2026-11-19T09:00+09:00", PAPUA, "2026-11-19 03:00 WIT"],
      ["tadi jam 10 malam", "2026-11-19T00:30+09:00", PAPUA, "2026-11-18 22:00 WIT"],
      ["barusan", "2026-11-19T00:30+09:00", PAPUA, "2026-11-19 - WIT"],
      ["tadi jam 7 pagi", "2026-11-19T09:00+08:00", BALI, "2026-11-19 07:00 WITA"],
      ["tadi jam 7 pagi", "2026-11-19T09:00+07:00", JAVA, "2026-11-19 07:00 WIB"],
    ])("%s, typed at %s, is read again in the zone of the place", (text, at, code, expected) => {
      for (const reading of [false, true]) {
        const time = place(tell(text, at), code, reading);
        expect(time).toMatchObject({ state: "value", origin: "quote", quote: text });
        const value = (time as { value: { localDate: string; localTime?: string; zone: string } }).value;
        expect(`${value.localDate} ${value.localTime ?? "-"} ${value.zone}`).toBe(expected);
      }
    });

    test("in another language it is read again from its translation", () => {
      const told = tell("caah tadi peuting", "2026-11-19T09:00+08:00", "banjir tadi malam");
      expect(place(told, BALI)).toMatchObject({ value: { localDate: "2026-11-18", zone: "WITA" } });
    });

    test("it is asked where its words no longer tell it", () => {
      // 23.30 in Java is 01.30 in Papua, where this night or the one before could be meant.
      expect(place(tell("kemarin malam", "2026-11-19T23:30+07:00"), PAPUA)).toBeUndefined();
      // Nor in a draft that kept no moment.
      const { timeRead: _moment, ...old } = tell("tadi malam jam 10", "2026-11-19T09:00+07:00");
      expect(place(old, PAPUA)).toBeUndefined();
      expect(place(old, JAVA)).toEqual(old.states.eventTime);
    });

    test("put right by a second message, it is the day and the hour the two tell, by the clock of the place", () => {
      const told = tell("tadi malam jam 10", "2026-11-19T09:00+07:00");
      const corrected = tell("ralat jam 9 malam", "2026-11-19T09:01+07:00", null, told);
      expect(corrected.states.eventTime).toMatchObject({ value: { localDate: "2026-11-18", localTime: "21:00" } });
      expect(place(corrected, JAVA)).toEqual(corrected.states.eventTime);
      expect(place(corrected, PAPUA)).toMatchObject({
        value: { localDate: "2026-11-18", localTime: "21:00", zone: "WIT" },
        quote: "ralat jam 9 malam",
      });
      const moved = tell("ralat, kejadiannya kemarin lusa", "2026-11-19T09:01+07:00", null, told);
      expect(moved.states.eventTime).toMatchObject({ value: { localDate: "2026-11-17", localTime: "22:00" } });
      expect(place(moved, PAPUA)).toMatchObject({
        value: { localDate: "2026-11-17", localTime: "22:00", zone: "WIT" },
      });
      // A day with no hour stays one.
      const day = tell("banjir kemarin", "2026-11-19T09:00+07:00");
      const earlier = tell("ralat, kejadiannya kemarin lusa", "2026-11-19T09:01+07:00", null, { ...day, told: [] });
      expect(place(earlier, PAPUA)).toMatchObject({
        value: { kind: "dateOnly", localDate: "2026-11-17", zone: "WIT" },
      });
      const refused = tell("bukan kemarin lusa, kejadiannya tadi", "2026-11-19T09:01+07:00", null, earlier);
      expect(refused.states.eventTime).toMatchObject({ value: { kind: "dateOnly", localDate: "2026-11-19" } });
      expect(refused.timeRead?.words).toBe("19/11/2026");
    });

    test("an hour gone by in the east alone is read there, and asked anywhere else", () => {
      // 08.00 in Papua, where it is 06.00 in Java.
      const told = tell("gempa tadi jam 7 pagi", "2026-11-19T08:00+09:00");
      expect(told.states.eventTime).toBeUndefined();
      for (const reading of [false, true])
        expect(place(told, PAPUA, reading)).toEqual({
          state: "value",
          value: { kind: "dateTime", localDate: "2026-11-19", localTime: "07:00", zone: "WIT" },
          origin: "quote",
          quote: "gempa tadi jam 7 pagi",
        });
      expect(place(told, JAVA)).toBeUndefined();
      // An hour that has come in Papua alone.
      const later = tell("gempa tadi jam 7.30 pagi", "2026-11-19T08:00+09:00");
      expect(place(later, PAPUA)).toMatchObject({ value: { localTime: "07:30" } });
      expect(place(later, BALI)).toBeUndefined();
      // 07.00 in Bali: an hour that has just come there.
      expect(place(told, BALI)).toMatchObject({ value: { localTime: "07:00", zone: "WITA" } });
      // The first such words stay, a time told since stands, and in another language the message is what is quoted.
      const more = tell("tadi jam 7.30 pagi susulan", "2026-11-19T08:01+09:00", null, told);
      expect(place(more, PAPUA)).toMatchObject({ value: { localTime: "07:00" } });
      const since = tell("kejadiannya kemarin sore", "2026-11-19T08:01+09:00", null, told);
      expect(place(since, PAPUA)).toMatchObject({ value: { kind: "dateOnly", localDate: "2026-11-18" } });
      const other = tell("lindu wau jam 7 isuk", "2026-11-19T08:00+09:00", "gempa tadi jam 7 pagi");
      expect(place(other, PAPUA)).toMatchObject({ value: { localTime: "07:00" }, quote: "lindu wau jam 7 isuk" });
      // An answer of the card stands, and words that tell no time, or come after the place, are not kept.
      const unknown = { eventTime: { state: "confirmedUnknown", origin: "tappedOption" } } as const;
      expect(place({ ...told, states: unknown }, PAPUA)).toEqual(unknown.eventTime);
      expect(
        tell("gempa tadi jam 7 pagi", "2026-11-19T08:00+09:00", null, { states: unknown }).timeRead,
      ).toBeUndefined();
      expect(tell("gempa besok jam 7 pagi", "2026-11-19T08:00+09:00").timeRead).toBeUndefined();
      expect(tell("rumah retak", "2026-11-19T08:00+09:00").timeRead).toBeUndefined();
      expect(
        tell("gempa tadi jam 7 pagi", "2026-11-19T08:00+09:00", null, { states: placed }).timeRead,
      ).toBeUndefined();
    });

    describe("put right before the place is known", () => {
      const at = "2026-11-19T08:01+09:00";
      const told = tell("gempa tadi jam 7 pagi", "2026-11-19T08:00+09:00");
      const hourIn = (content: DraftContent, code: string) => {
        const time = place(content, code) as { value: { localDate: string; localTime?: string } } | undefined;
        return time && `${time.value.localDate} ${time.value.localTime}`;
      };

      test.each([
        ["bukan jam 7, tapi jam 5 pagi", "2026-11-19 05:00"],
        ["bukan jam 7 tapi tadi jam 5 pagi", "2026-11-19 05:00"],
        ["maaf salah, jam 6.30 pagi", "2026-11-19 06:30"],
        ["ralat, kemarin jam 9 malam", "2026-11-18 21:00"],
        ["ralat, jam 7.30 pagi", "2026-11-19 07:30"],
        ["bukan 3 orang tapi 2 orang", "2026-11-19 07:00"],
        ["koreksi, kejadiannya di jalan mawar", "2026-11-19 07:00"],
        ["bukan jam 7", undefined],
        ["salah, jam 11 siang", undefined],
      ])("%s", (text, expected) => {
        const righted = tell(text, at, null, told);
        expect(hourIn(righted, PAPUA)).toBe(expected);
        if (expected && !expected.endsWith("07:00"))
          expect(place(righted, PAPUA)).toMatchObject({
            value: { zone: "WIT" },
            quote: text.replace(/^(?:ralat|maaf salah), /, ""),
          });
      });

      test("the hour read there is read in any other zone too, where it has gone by", () => {
        const righted = tell("salah, jam 5 pagi", at, null, told);
        expect([hourIn(righted, JAVA), hourIn(righted, BALI)]).toEqual(["2026-11-19 05:00", "2026-11-19 05:00"]);
        expect(hourIn(tell("salah, jam 7.30 pagi", at, null, told), JAVA)).toBeUndefined();
      });

      test("an hour that had come in the west gives way to one that has come in the east alone", () => {
        const early = tell("gempa tadi jam 5 pagi", "2026-11-19T08:00+09:00");
        const righted = tell("ralat, jam 7 pagi", at, null, early);
        expect(place(righted, PAPUA)).toMatchObject({
          value: { localDate: "2026-11-19", localTime: "07:00", zone: "WIT" },
          quote: "jam 7 pagi",
        });
        // Still to come in Java, where the one told stays.
        expect(place(righted, JAVA)).toEqual(early.states.eventTime);
      });

      test("where none was kept, what is refused is not read", () => {
        const once = tell("gempa tadi bukan jam 5 tapi jam 7 pagi", "2026-11-19T08:00+09:00");
        expect(hourIn(once, PAPUA)).toBe("2026-11-19 07:00");
        expect(once.timeRead?.words).toBe("gempa tadi tapi jam 7 pagi");
        const about = tell("gempa bukan sekitar jam 5 tapi tadi jam 7 pagi", "2026-11-19T08:00+09:00");
        expect(hourIn(about, PAPUA)).toBe("2026-11-19 07:00");
        const gone = tell("gempa bukan jam 5 tapi tadi jam 3 pagi", "2026-11-19T08:00+09:00");
        expect([hourIn(gone, PAPUA), hourIn(gone, JAVA)]).toEqual(["2026-11-19 03:00", "2026-11-19 03:00"]);
        for (const time of ["pukul 5", "pkl 5", "tanggal 18", "tgl 18", "hari ini", "kemarin", "tadi malam", "semalam"])
          expect(tell(`bukan ${time}, tadi jam 7 pagi`, "2026-11-19T08:00+09:00").timeRead?.words).toBe(
            ", tadi jam 7 pagi",
          );
        // Only what refuses a time goes.
        const both = tell("gempa bukan hanya jam 3 pagi tadi", "2026-11-19T08:00+09:00");
        expect(hourIn(both, JAVA)).toBe("2026-11-19 03:00");
        const other = tell("ralat, bukan 3 orang meninggal tadi jam 3 pagi", "2026-11-19T08:00+09:00");
        expect(hourIn(other, JAVA)).toBe("2026-11-19 03:00");
      });
    });

    test("more of the story leaves it as told, and one set on the card stays", () => {
      const told = tell("tadi malam jam 10", "2026-11-19T09:00+07:00");
      const more = tell("rumah terendam", "2026-11-19T09:01+07:00", null, told);
      expect(place(more, BALI)).toMatchObject({ value: { localDate: "2026-11-18", localTime: "22:00", zone: "WITA" } });
      const card = { state: "value", value: { kind: "dateOnly", localDate: "2026-11-18", zone: "WIB" } } as const;
      const set = { eventTime: { ...card, origin: "tappedOption" } } as const;
      expect(place({ ...told, states: set }, PAPUA)).toEqual(set.eventTime);
      expect(place(EMPTY_CONTENT, PAPUA)).toBeUndefined();
      const unknown = { eventTime: { state: "confirmedUnknown", origin: "quote", quote: "lupa" } } as const;
      expect(place({ ...EMPTY_CONTENT, states: unknown }, PAPUA)).toEqual(unknown.eventTime);
    });
  });

  test("never replaces a settled answer, except on the summary or in a reopened group", () => {
    const fields = { dead: { kind: "count", count: 3, quote: "tiga meninggal", translation: null } } as const;
    const settled = { dead: { state: "value", value: 2, origin: "boxEntry" } } as FieldStates;
    expect(apply(settled, "tiga meninggal", fields)).toMatchObject({
      kind: "applied",
      changed: [],
      content: { states: settled },
    });
    // Nobody dead, told or typed before, gives way to them.
    const nobodyDead = { dead: { state: "none", origin: "boxEntry" } } as FieldStates;
    expect(apply(nobodyDead, "tiga meninggal", fields)).toMatchObject({
      changed: ["dead", "victims"],
      content: { states: { dead: { value: 3 } } },
    });
    // Words of someone dead answer "Ada korban?" too, quoting them.
    const dead = apply({ dead: { state: "notYetKnown" } }, "tiga meninggal", fields);
    expect(dead).toMatchObject({ changed: ["dead", "victims"] });
    expect(dead.kind === "applied" && dead.content.states.victims).toEqual({
      state: "value",
      value: "yes",
      origin: "quote",
      quote: "tiga meninggal",
    });
    const answered = { dead: { state: "notYetKnown" }, victims: { state: "none", origin: "tappedOption" } };
    expect(apply(answered as FieldStates, "tiga meninggal", fields)).toMatchObject({ changed: ["dead", "victims"] });
    // Nobody trapped is no victim; someone needing help now is.
    const nobody = {
      trapped: { kind: "options", optionIds: ["noneKnown"], quote: "tidak ada", translation: null },
    } as const;
    expect(apply({}, "tidak ada yang terjebak", nobody)).toMatchObject({ changed: ["trapped"] });
    const hurt = { medicalHelp: { kind: "options", optionIds: ["both"], quote: "luka", translation: null } } as const;
    expect(apply({}, "ada yang luka", hurt)).toMatchObject({ changed: ["medicalHelp", "victims"] });
    // On the summary the words correct a none; a Ya stays as it was.
    const corrected = apply(answered as FieldStates, "tiga meninggal", fields, {}, { kind: "summary" });
    expect(corrected).toMatchObject({ changed: ["dead", "victims"] });
    const yes = { victims: { state: "value", value: "yes", origin: "tappedOption" } } as FieldStates;
    expect(apply(yes, "tiga meninggal", fields, {}, { kind: "summary" })).toMatchObject({ changed: ["dead"] });
    expect(apply(settled, "tiga meninggal", fields, {}, { kind: "summary" })).toMatchObject({
      changed: ["dead", "victims"],
    });
    const edit = apply(settled, "tiga meninggal", fields, { overlay: { kind: "edit", groupId: "victims", done: [] } });
    expect(edit).toMatchObject({
      changed: ["dead", "victims"],
      content: { overlay: { kind: "edit", groupId: "victims", done: ["dead", "missing"] } },
    });
    const mixed = apply(
      {},
      "x",
      {
        dead: { kind: "count", count: 3, quote: "x", translation: null },
        housesHeavy: { kind: "count", count: 2, quote: "x", translation: null },
      },
      { overlay: { kind: "edit", groupId: "victims", done: [] } },
    );
    expect(mixed).toMatchObject({ content: { overlay: { done: ["dead", "missing"] } } });
    const elsewhere = apply(
      {},
      "dua rumah",
      { housesHeavy: { kind: "count", count: 2, quote: "dua rumah", translation: null } },
      { overlay: { kind: "edit", groupId: "victims", done: [] } },
    );
    expect(elsewhere).toMatchObject({ content: { overlay: { done: [] } } });
  });

  test("words of victims turn Ada korban to a Ya on any card, and a Ya stays as it was told", () => {
    const missing = { missing: { kind: "count", count: 3, quote: "3 orang hilang", translation: null } } as const;
    const yes = { victims: { kind: "options", optionIds: ["yes"], quote: "hanyut", translation: null } } as const;
    const no = { victims: { kind: "options", optionIds: ["noVictims"], quote: "aman", translation: null } } as const;
    const none = { victims: { state: "none", origin: "tappedOption" } } as FieldStates;
    const told = { state: "value", value: "yes", origin: "quote" };
    for (const at of [{ kind: "photos" }, { kind: "cancelConfirm" }, { kind: "summary" }] as const) {
      for (const states of [none, { victims: { state: "confirmedUnknown", origin: "tappedOption" } } as FieldStates]) {
        expect(apply(states, "ada 3 orang hilang", missing, {}, at)).toMatchObject({
          content: { states: { victims: { ...told, quote: "3 orang hilang" } } },
        });
        expect(apply(states, "adik hanyut", yes, {}, at)).toMatchObject({
          content: { states: { victims: { ...told, quote: "hanyut" } } },
        });
        // A figure told beside a none says otherwise.
        expect(apply(states, "aman, 3 orang hilang", { ...missing, ...no }, {}, at)).toMatchObject({
          content: { states: { victims: { ...told, quote: "3 orang hilang" } } },
        });
      }
      const tappedYes = { victims: { state: "value", value: "yes", origin: "tappedOption" } } as FieldStates;
      const again = apply(tappedYes, "adik hanyut", yes, {}, at);
      expect(again).toMatchObject({ changed: [] });
      expect(again.kind === "applied" && again.content.states).toEqual(tappedYes);
    }
    // So do those in hospital, and not those who fled: they are no victims.
    const counted = (quote: string) => ({ kind: "count", count: 5, quote, translation: null }) as const;
    const inpatient = { injuredInpatient: counted("5 orang dirawat inap") };
    expect(apply(none, "5 orang dirawat inap", inpatient, {}, { kind: "photos" })).toMatchObject({
      content: { states: { victims: { ...told, quote: "5 orang dirawat inap" } } },
    });
    const fled = { displacedPeople: counted("5 orang mengungsi") };
    expect(apply(none, "5 orang mengungsi", fled, {}, { kind: "photos" })).toMatchObject({
      content: { states: { victims: { state: "none" } } },
    });
    const settledYes = { victims: { state: "value", value: "yes", origin: "tappedOption" } } as FieldStates;
    expect(apply(settledYes, "aman", no, {}, { kind: "photos" })).toMatchObject({ changed: [] });
    expect(apply(settledYes, "aman", no, {}, { kind: "summary" })).toMatchObject({
      content: { states: { victims: { state: "none" } } },
    });
  });

  test("an emergency's own answer about victims follows the words too", () => {
    const missing = { missing: { kind: "count", count: 3, quote: "3 orang hilang", translation: null } } as const;
    const photos = { kind: "photos" } as const;
    for (const victims of [null, "no", "unknown", "yes"] as const) {
      const told = apply({}, "3 orang hilang", missing, { emergency: { victims } }, photos);
      expect(told).toMatchObject({ content: { emergency: { victims: "yes" } } });
      const plain = apply({}, "air naik", {}, { emergency: { victims } }, photos);
      expect(plain).toMatchObject({ content: { emergency: { victims } } });
    }
    const report = apply({}, "3 orang hilang", missing, { emergency: null }, photos);
    expect(report).toMatchObject({ content: { emergency: null } });
  });

  test("a none from a quote, a text value, guesses kept first, and values of a type the draft is not keep out", () => {
    const result = apply(
      { hazardType: tapped("drought") },
      "tidak ada korban jiwa",
      {
        dead: { kind: "count", count: 0, quote: "tidak ada korban jiwa", translation: null },
        housesHeavy: { kind: "count", count: 2, quote: "x", translation: null },
        shelters: { kind: "text", text: "balai desa", quote: "ke balai desa", translation: null },
      },
      { guesses: ["drought"] },
    );
    expect(result.kind === "applied" && result.content.states).toEqual({
      hazardType: tapped("drought"),
      dead: { state: "none", origin: "quote", quote: "tidak ada korban jiwa" },
      shelters: { state: "value", value: "balai desa", origin: "quote", quote: "ke balai desa" },
    });
    const guessed = applyStory(
      { kind: "place" },
      { ...EMPTY_CONTENT, guesses: ["flood"] },
      said("x"),
      {
        ...nothing,
        hazardGuesses: [
          { hazardType: "landslide", subtype: null },
          { hazardType: "flood", subtype: null },
        ],
      },
      context,
    );
    expect(guessed.kind === "applied" && guessed.content.guesses).toEqual(["landslide", "flood"]);
  });

  test("choices told in words are stored as tapped ones would be, with their words and Indonesian", () => {
    const result = apply({ hazardType: tapped("flood") }, "banyune sedhadha", {
      waterDepth: { kind: "options", optionIds: ["chest"], quote: "sedhadha", translation: "setinggi dada" },
      urgentNeeds: { kind: "options", optionIds: ["readyMeals", "drinkingWater"], quote: "butuh", translation: null },
      disruptedServices: { kind: "options", optionIds: ["allRunning"], quote: "normal", translation: null },
      trapped: { kind: "options", optionIds: ["noneKnown"], quote: "ora ana", translation: "tidak ada" },
      injured: { kind: "count", count: 2, quote: "wong loro", translation: "dua orang" },
      housesFlooded: { kind: "count", count: 0, quote: "ora ana omah", translation: "tidak ada rumah" },
    });
    expect(result.kind === "applied" && result.content.states).toEqual({
      hazardType: tapped("flood"),
      waterDepth: { state: "value", value: "chest", origin: "quote", quote: "sedhadha", translation: "setinggi dada" },
      urgentNeeds: {
        state: "value",
        value: { optionIds: ["readyMeals", "drinkingWater"], otherText: null },
        origin: "quote",
        quote: "butuh",
      },
      disruptedServices: { state: "none", origin: "quote", quote: "normal" },
      trapped: { state: "none", origin: "quote", quote: "ora ana", translation: "tidak ada" },
      injured: { state: "value", value: 2, origin: "quote", quote: "wong loro", translation: "dua orang" },
      housesFlooded: { state: "none", origin: "quote", quote: "ora ana omah", translation: "tidak ada rumah" },
      victims: { state: "value", value: "yes", origin: "quote", quote: "wong loro", translation: "dua orang" },
    });
  });

  test("the card's own answer in words: belum tahu, tidak ada, a text, a time", () => {
    expect(apply({}, "Belum tahu.")).toMatchObject({
      content: {
        states: {
          dead: { state: "confirmedUnknown", origin: "quote", quote: "Belum tahu." },
          missing: { state: "confirmedUnknown" },
        },
      },
    });
    for (const none of ["nihil", "Gak."])
      expect(apply({}, none)).toMatchObject({ content: { states: { dead: { state: "none" } } } });
    expect(apply({}, "dua orang")).toMatchObject({ changed: [] });
    expect(apply({}, "belum tahu.!")).toMatchObject({ content: { states: { dead: { state: "confirmedUnknown" } } } });
    expect(apply({}, "belum tahu", {}, {}, { kind: "choice", fieldId: "hazardType" })).toMatchObject({ changed: [] });
    for (const text of [
      "ti.dak ada",
      "saya belum tahu",
      "belum tahu juga",
      "warga tidak tahu",
      "tidak tahu jumlahnya",
      "air tidak ada",
      "tidak ada lagi",
    ])
      expect(apply({}, text), text).toMatchObject({ changed: [] });
    const text = { kind: "textQuestion", fieldId: "shelters" } as const;
    expect(
      apply({ displacedPeople: { state: "value", value: 2, origin: "boxEntry" } }, "di masjid", {}, {}, text),
    ).toMatchObject({
      content: { states: { shelters: { state: "value", value: "di masjid", origin: "quote", quote: "di masjid" } } },
    });
    expect(apply({}, "tadi jam 9 pagi", {}, {}, { kind: "eventTime" })).toMatchObject({
      content: {
        states: {
          eventTime: {
            state: "value",
            value: { kind: "dateTime", localDate: "2026-11-23", localTime: "09:00", zone: "WIB" },
            origin: "quote",
          },
        },
      },
    });
    expect(apply({}, "tanggal 31/02/2026", {}, {}, { kind: "eventTime" })).toEqual({
      kind: "invalid",
      errors: [{ fieldId: "date", rule: "time.dateRequired", params: { label: "card.timeCard.date" } }],
    });
    expect(apply({}, "besok", {}, {}, { kind: "eventTime" })).toEqual({
      kind: "invalid",
      errors: [{ fieldId: "date", rule: "time.dateRequired", params: { label: "card.timeCard.date" } }],
    });
    expect(apply({}, "tanggal 1 desember 2026", {}, {}, { kind: "eventTime" })).toEqual({
      kind: "invalid",
      errors: [{ fieldId: "date", rule: "time.inFuture", params: { label: "card.timeCard.date" } }],
    });
    expect(apply({}, "tidak ada", {}, {}, { kind: "place" })).toMatchObject({ content: { states: {} } });
    // More of the story on the time card is a story: it names no time at all.
    const story = apply({}, "ombak gede 10 meteran, 2 orang hilang", {}, {}, { kind: "eventTime" });
    expect(story).toMatchObject({ kind: "applied", content: { told: ["ombak gede 10 meteran, 2 orang hilang"] } });
    expect(story.kind === "applied" && story.content.states.eventTime).toBeUndefined();
    for (const words of ["jam 9", "pukul 25.00", "besok sore", "desember", "minggu lalu"])
      expect(apply({}, words, {}, {}, { kind: "eventTime" }).kind, words).not.toBe("applied");
  });

  test("a story with words the model wrote, checked by the extraction rule, keeps only what the message holds", () => {
    const message = said("tiga rumah rusak berat, tidak ada korban jiwa");
    const kept = validateExtraction(
      {
        fields: [
          { field: "housesHeavy", value: "3", quote: "tiga rumah rusak berat" },
          { field: "injured", value: "5", quote: "tiga rumah rusak berat" },
        ],
      },
      message,
      null,
    );
    const result = applyStory({ kind: "place" }, EMPTY_CONTENT, message, kept, context);
    expect(result.kind === "applied" && Object.keys(result.content.states)).toEqual(["housesHeavy"]);
  });

  describe("a correction on any card", () => {
    const count = (value: number, quote: string) =>
      ({ kind: "count", count: value, quote, translation: null }) as const;
    const at = { kind: "choice", fieldId: "urgentNeeds" } as const;

    test("replaces the answer it puts right, and only words that say so do", () => {
      const settled = {
        dead: { state: "value", value: 3, origin: "quote", quote: "3 meninggal" },
        victims: { state: "value", value: "yes", origin: "tappedOption" },
      } as FieldStates;
      for (const text of ["koreksi, 5 meninggal", "bukan 3 tapi 5 meninggal", "Maksud saya 5 meninggal"])
        expect(apply(settled, text, { dead: count(5, "5 meninggal") }, {}, at), text).toMatchObject({
          changed: ["dead"],
          content: { states: { dead: { value: 5 } } },
        });
      expect(apply(settled, "5 meninggal", { dead: count(5, "5 meninggal") }, {}, at)).toMatchObject({ changed: [] });
    });

    test.each([
      ["koreksi: 5 rumah", true],
      ["Ralat, jam 8", true],
      ["koreksinya: jam 8", true],
      ["ralatnya jam 8", true],
      ["maksudnya 5", true],
      ["maksud saya 5", true],
      ["maksudku 5", true],
      ["seharusnya 5", true],
      ["harusnya 5", true],
      ["yang tadi salah, 5 orang", true],
      ["tadi keliru, 5 orang", true],
      ["kalau tidak keliru 5 orang", false],
      ["kalau tidak salah, 5 orang", false],
      ["kalo gak salah 5 orang", false],
      ["klo ngga salah, 5 orang", false],
      ["seharusnya ada 5", true],
      ["harusnya jam 8", true],
      ["harusnya yang meninggal dua orang", true],
      ["5 orang harusnya", true],
      ["salah, 5 orang", true],
      ["saya salah ketik, 5 orang", true],
      ["jumlahnya salah 5 orang", true],
      ["tulisan saya tadi salah", true],
      ["yang tadi salah [nomor HP]", true],
      ["bukan jam 6", true],
      ["bukan 3, 5 orang", true],
      ["bukan yang tiga", true],
      ["kemarin bukan hari ini", true],
      ["bukan meninggal tapi luka berat", true],
      ["bukan karena hujan, melainkan tanggul jebol", true],
      ["rusak berat, bukan rusak ringan", true],
      ["rusak berat, bukan ringan. Tolong", true],
      ["ini bukan banjir biasa", false],
      ["ini bukan banjir biasa, sudah 3 hari", false],
      ["bukan banjir biasa tapi setinggi atap", false],
      ["bukan gempa yang biasa tapi keras sekali", false],
      ["airnya bukan dari sungai", false],
      ["saya bukan warga sini", false],
      ["saya bukan warga sini tapi lihat sendiri", false],
      ["kami warga desa sebelah, bukan korban", false],
      ["ini bukan hoaks tapi benar", false],
      ["ini serius, bukan bercanda", false],
      ["bukan satu-satunya jalan", false],
      ["harusnya ada perahu karet", false],
      ["seharusnya warga sudah mengungsi", false],
      ["jalannya salah arah jadi macet", false],
      ["warga salah paham", false],
      ["salah satu rumah roboh", false],
      ["salah seorang warga hilang", false],
      ["harusnya seorang yang meninggal", true],
      ["yang hilang bukan seorang", true],
      ["bukan seorang yang hilang, tiga", true],
      ["bapak saya bukan seorang nelayan", false],
      ["dia bukan seorang diri", false],
      ["bukan cuma rumah yang roboh", false],
      ["bukan hanya rumah", false],
      ["bukan sekadar genangan", false],
      ["bukan main derasnya", false],
      ["bukan saja rumah", false],
      ["bukannya surut", false],
      ["ubah jumlah rumah rusak berat jadi 50", true],
      ["ganti waktu mulai banjir jadi jam 5", true],
      ["yang benar banjirnya jam 5", true],
      ["ga ada info yang benar 1 orang meninggal", false],
      ["air naik lagi", false],
    ])("%s puts right: %s", (text, yes) => {
      expect(isCorrection(text)).toBe(yes);
    });

    const time = (value: object) => ({ eventTime: { state: "value", value, origin: "tappedOption" } }) as FieldStates;
    const hour = (localDate: string, localTime: string) => ({ kind: "dateTime", localDate, localTime, zone: "WIB" });
    const day = (localDate: string) => ({ kind: "dateOnly", localDate, zone: "WIB" });
    // It is 23 November 2026, 10.00 WIB.
    test.each([
      ["another hour keeps the day", hour("2026-11-22", "06:00"), "Jam 8, bukan jam 6", hour("2026-11-22", "08:00")],
      ["the hour refused first", hour("2026-11-22", "06:00"), "bukan jam 6.30 tapi jam 8", hour("2026-11-22", "08:00")],
      [
        "the hour refused in a sentence of its own",
        hour("2026-11-22", "06:00"),
        "bukan jam 6. Jam8",
        hour("2026-11-22", "08:00"),
      ],
      ["with tetapi", hour("2026-11-22", "06:00"), "bukan jam 6 tetapi jam 8", hour("2026-11-22", "08:00")],
      ["with melainkan", hour("2026-11-22", "06:00"), "bukan jam 6 melainkan pukul 8", hour("2026-11-22", "08:00")],
      ["an hour for a day alone", day("2026-11-22"), "koreksi, pkl 8 pagi", hour("2026-11-22", "08:00")],
      [
        "another day keeps the hour",
        hour("2026-11-23", "06:00"),
        "ralat: kejadiannya kemarin",
        hour("2026-11-22", "06:00"),
      ],
      ["the day refused", hour("2026-11-23", "06:00"), "kemarin, bukan hari ini", hour("2026-11-22", "06:00")],
      [
        "the day and something else refused",
        hour("2026-11-23", "06:00"),
        "5 rumah bukan 3, kemarin bukan hari ini",
        hour("2026-11-22", "06:00"),
      ],
      ["a date", hour("2026-11-23", "06:00"), "ralat, tanggal 20 november", hour("2026-11-20", "06:00")],
      ["a short date", day("2026-11-23"), "ralat, tgl20/11", day("2026-11-20")],
      ["day and hour", hour("2026-11-23", "06:00"), "ralat, waktunya kemarin jam 9", hour("2026-11-22", "09:00")],
      [
        "an hour not reached yet on the day",
        hour("2026-11-22", "15:00"),
        "ralat: kejadian hari ini",
        day("2026-11-23"),
      ],
      ["a time long ago", { kind: "olderThan30Days" }, "ralat: kejadian kemarin", day("2026-11-22")],
      [
        "an hour alone, in the half of the day told",
        hour("2026-11-22", "20:00"),
        "eh salah, jam 9 deng",
        hour("2026-11-22", "21:00"),
      ],
      ["an hour in words", hour("2026-11-22", "20:00"), "eh salah, jam sembilan", hour("2026-11-22", "21:00")],
      ["half an hour in words", hour("2026-11-22", "06:00"), "ralat pukul setengah tujuh", hour("2026-11-22", "06:30")],
      ["the message before", hour("2026-11-22", "20:00"), "yang tadi salah, jam 7", hour("2026-11-22", "19:00")],
      [
        "what was typed just now",
        hour("2026-11-22", "20:00"),
        "maaf tadi saya salah, jam 7",
        hour("2026-11-22", "19:00"),
      ],
      ["the last one", hour("2026-11-22", "20:00"), "maaf tadi salah, jam 7", hour("2026-11-22", "19:00")],
      ["past midnight", hour("2026-11-21", "23:00"), "maaf salah, jam 1", hour("2026-11-22", "01:00")],
      ["with a capital", hour("2026-11-22", "20:00"), "eh salah, Jam 9 deng", hour("2026-11-22", "21:00")],
      [
        "with a capital, beside something else put right",
        hour("2026-11-22", "06:00"),
        "5 rumah bukan 3, Jam 8",
        hour("2026-11-22", "08:00"),
      ],
      [
        "the day, with a capital",
        hour("2026-11-23", "06:00"),
        "ralat: Kejadiannya kemarin",
        hour("2026-11-22", "06:00"),
      ],
    ])("%s", (_, before, text, after) => {
      expect(apply(time(before), text, {}, {}, at)).toMatchObject({
        changed: ["eventTime"],
        content: {
          states: {
            // The clause that tells it, where one does.
            eventTime: {
              value: after,
              origin: "quote",
              quote: text.replace(/^(?:ralat|koreksi|(?:eh|maaf) salah|5 rumah bukan 3), (?!tgl)/, ""),
            },
          },
        },
      });
    });

    test.each([
      ["bukan jam 8 tapi jam 9", null],
      ["jam 7 malam pak bukan jam 8", null],
      ["bukan kemarin tapi tadi pagi", null],
      ["maaf salah, harusnya jam setengah 7", null],
      ["eh salah, jam 7 bukan jam 6", null],
      ["jam 7, bukan jam 6", null],
      ["salah, jam tujuh lewat lima belas", null],
      ["ralat jam 7 kurang seperempat, bukan jam 8", null],
      // What else is told beside it is.
      ["eh salah, jam 7 bukan jam 6, jembatan putus", "jembatan putus"],
      ["jam 7 malam puluhan, bukan jam 8", "puluhan"],
      ["bukan jam 8 tapi jam 9 air masuk rumah", "air masuk rumah"],
      ["eh salah, jam 7 bukan jam 6, bukan rumah tapi masjid roboh", "masjid roboh"],
    ])("%s: the time is put right, and the chronology tells of %s", (text, more) => {
      const value = { steps: [], otherText: {}, note: "Air naik.", text: "Air naik." };
      const settled = {
        ...time(hour("2026-11-22", "20:00")),
        hazardType: { state: "value", value: "flood", origin: "tappedOption" },
        chronology: { state: "value", value, origin: "quote", quote: "Air naik." },
      } as FieldStates;
      for (const question of [{ kind: "summary" }, at] as const) {
        const told = apply(settled, text, {}, {}, question);
        const states = told.kind === "applied" ? told.content.states : {};
        expect(states.eventTime).not.toEqual(settled.eventTime);
        expect(states.chronology).toMatchObject({ value: { note: more ? `Air naik. ${text}.` : "Air naik." } });
      }
    });

    test.each([
      ["when something else is put right", hour("2026-11-22", "06:00"), "koreksi, tadi pagi saya salah tulis: 5 rumah"],
      ["when something else is refused", hour("2026-11-22", "06:00"), "5 rumah, bukan 3 rumah, sejak tadi pagi"],
      ["when hours are counted", hour("2026-11-22", "06:00"), "koreksi, beberapa jam sejak tadi pagi: 5 rumah"],
      ["when no date is told", hour("2026-11-22", "06:00"), "koreksi, tanggal lupa, tadi pagi 5 rumah"],
      ["when no time can be read", hour("2026-11-22", "06:00"), "ralat waktunya"],
      ["when the hour told is still to come", hour("2026-11-23", "06:00"), "ralat, jam 11 siang"],
      ["when the hour nearest to it is", hour("2026-11-23", "10:00"), "eh salah, jam 3"],
      ["when an hour alone meets a time long ago", { kind: "olderThan30Days" }, "ralat, jam 8"],
      ["without words that put right", hour("2026-11-22", "06:00"), "kejadian hari ini jam 8"],
    ])("the time stays %s", (_, before, text) => {
      expect(apply(time(before), text, {}, {}, at)).toMatchObject({ changed: [], content: { states: time(before) } });
    });

    const sent = floodSummary().content;
    const value = { steps: [], otherText: {}, note: "Air naik.", text: "Air naik." };
    const flooded = (told: object): FieldStates => ({
      ...sent.states,
      ...time(told),
      chronology: { state: "value", value, origin: "tappedOption" },
    });
    const correct = (
      states: FieldStates,
      text: string,
      read: Partial<Extraction> = {},
      from: Partial<DraftContent> = {},
    ) => {
      const summary = { ...sent, states, ...from };
      const told = applyStory({ kind: "summary" }, summary, said(text), { ...nothing, ...read }, context);
      if (told.kind !== "applied") throw new Error(told.kind);
      return { ...told, question: nextQuestion(told.content) };
    };
    const at6 = hour("2026-11-22", "06:00");
    const half6 = hour("2026-11-22", "06:30");
    const half18 = hour("2026-11-22", "18:30");

    test.each([
      ["jamnya salah pak, setengah delapan bukan setengah tujuh", half6, "07:30"],
      ["jamnya salah pak, setengah delapan", half6, "07:30"],
      ["jamnya salah pak, stgh 8", half6, "07:30"],
      ["waktunya setengah delapan, bukan setengah tujuh", half6, "07:30"],
      ["ralat jam kejadian: setengah delapan, bukan setengah tujuh", half6, "07:30"],
      ["jamnya salah pak, 07.30 bukan 06.30", half6, "07:30"],
      ["ralat, 7:30 bukan 6:30", half6, "07:30"],
      ["ralat, 07.00 bukan 06.00", at6, "07:00"],
      ["jamnya 7 bukan 6", at6, "07:00"],
      ["jamnya salah, 7 bukan 6", at6, "07:00"],
      ["jam kejadiannya tujuh pak, bukan enam", at6, "07:00"],
      ["waktunya 7 pagi bukan 6 pagi", at6, "07:00"],
      ["jamnya salah, 7.15 pak", at6, "07:15"],
      ["jamnya bukan 6 tapi 7", at6, "07:00"],
      ["bukan 6, bukan 5, tapi 7", at6, "07:00"],
      // The hour refused is the one told.
      ["ralat 7 bukan 6", at6, "07:00"],
      ["ralat, 7.30 bukan 6", at6, "07:30"],
      ["19.30 bukan 18.30", half18, "19:30"],
      ["setengah 8 bukan setengah 7", half18, "19:30"],
    ])("%s: the hour is taken with no jam before it", (text, before, localTime) => {
      const { content, question } = correct(flooded(before), text);
      expect(content.states.eventTime).toMatchObject({ value: hour("2026-11-22", localTime) });
      expect(question).toEqual({ kind: "summary" });
    });

    test("but not where the same words put a figure right that equals it", () => {
      const houses = { state: "value", value: 6, origin: "quote", quote: "6 rumah rusak berat" } as const;
      const fields = { housesHeavy: { kind: "count", count: 7, quote: "7", translation: null } } as const;
      const read = { correction: true, fields } as unknown as Partial<Extraction>;
      const { content } = correct({ ...flooded(at6), housesHeavy: houses }, "7 bukan 6 pak", read);
      expect(content.states).toMatchObject({ housesHeavy: { value: 7 }, eventTime: { value: at6 } });
    });

    test("and in another language, as it was translated", () => {
      const read = { correction: true, indonesian: "jamnya juga salah, setengah delapan bukan setengah tujuh" };
      const { content } = correct(flooded(half6), "tabuhna oge lepat, satengah dalapan sanes satengah tujuh", read);
      expect(content.states.eventTime).toMatchObject({ value: hour("2026-11-22", "07:30") });
    });

    test.each([
      ["ralat, tinggi airnya 1.50 bukan 1.30", hour("2026-11-22", "01:30")],
      ["ralat, airnya setengah 2 meter bukan 1", at6],
      ["yang luka salah, 7 bukan 6", at6],
      ["ralat, 7 rumah bukan 6", at6],
      ["ralat, 7 bukan 6", half6],
      ["ralat, 7 bukan 5", at6],
      ["ralat, 7 bukan 6", { kind: "olderThan30Days" }],
      ["ralat, 7 bukan 6", day("2026-11-22")],
      ["ralat, kejadiannya di rt 5 bukan rt 3", at6],
      ["ralat, waktunya mepet pak, 5 rumah bukan 3", at6],
    ])("%s: the time stays, and is not asked", (text, before) => {
      const { content, question } = correct(flooded(before), text);
      expect(content.states.eventTime).toEqual(flooded(before).eventTime);
      expect(question).toEqual({ kind: "summary" });
    });

    test("where the hour is called wrong and no other can be read, the time is asked again, and it alone", () => {
      for (const text of [
        "jamnya salah pak",
        "jam nya salah",
        "waktu kejadiannya keliru",
        "jamnya yang tadi salah pak",
        "ralat jamnya",
        "salah jam pak",
        "jam itu juga salah pak",
        "jam kejadian salah",
        "bukan jam 6 pak",
        "jamnya salah pak, 3 rumah juga roboh",
        "ralat, jam 11 siang",
      ]) {
        const before = flooded(hour("2026-11-23", "06:00"));
        const { content, question } = correct(before, text, { correction: true });
        expect(question, text).toEqual({ kind: "eventTime" });
        expect(content.states.eventTime).toEqual(before.eventTime);
        expect(content.told).toEqual([text]);
        // The day told stands beside an hour typed alone, and the summary comes back.
        for (const answer of ["jam setengah 8", "kira kira jam setengah 8", "setengah delapan", "07.30"]) {
          const after = applyStory({ kind: "eventTime" }, content, said(answer), nothing, context);
          if (after.kind !== "applied") throw new Error(after.kind);
          expect(after.content.states.eventTime).toMatchObject({ value: hour("2026-11-23", "07:30") });
          expect(nextQuestion(after.content)).toEqual({ kind: "summary" });
        }
      }
      // With the kind called wrong too, both are asked.
      const both = correct(flooded(at6), "ini longsor bukan banjir, jamnya salah pak", {
        correction: true,
        hazardGuesses: [{ hazardType: "landslide", subtype: null }],
      });
      expect(both.content.overlay).toEqual({ kind: "edit", groupId: "event", done: [] });
    });

    test("but not in news, in an emergency, nor under the question whether to cancel", () => {
      const states = flooded(at6);
      const text = "jamnya salah pak";
      const news = { followUp: { ticketNumber: "LA-1", base: states, photosLeft: 3 } };
      for (const from of [news, { emergency: { victims: "no" } }, { overlay: { kind: "cancelConfirm" } }] as const)
        expect(correct(states, text, { correction: true }, from).content.overlay).toEqual(
          "overlay" in from ? from.overlay : null,
        );
      // Nor where it is not known.
      const open = { ...states, eventTime: unknown };
      for (const words of [text, "ralat, 7 bukan 6"])
        expect(correct(open, words, { correction: true }).content.overlay).toBeNull();
    });

    timedTest("long lines of figures are read at once", () => {
      const work = msOfWork(() => {
        for (const part of ["setengah ", "7 ", "jamnya ", "07.00 ", "salah, 7", "bukan 6 ", "waktu kejadian "])
          correct(flooded(at6), part.repeat(1000).slice(0, 2000), { correction: true });
      });
      expect(work).toBeLessThan(1000);
    });

    test("the AI says so where no word here does, and only then", () => {
      const settled = {
        dead: { state: "value", value: 3, origin: "quote", quote: "3" },
        victims: { state: "value", value: "yes", origin: "tappedOption" },
      } as FieldStates;
      const text = "2 people died, not 3";
      const read = { ...nothing, fields: { dead: count(2, "2 people died") } };
      const draft = { ...EMPTY_CONTENT, states: settled };
      expect(applyStory(at, draft, said(text), read, context)).toMatchObject({ changed: [] });
      expect(applyStory(at, draft, said(text), { ...read, correction: true }, context)).toMatchObject({
        changed: ["dead"],
        content: { states: { dead: { value: 2 } } },
      });
    });

    test("a time put right in another language is read as it was translated", () => {
      const before = { ...EMPTY_CONTENT, states: time(hour("2026-11-22", "06:00")) };
      const text = "sorry, it happened at 8, not 6";
      const read = { ...nothing, correction: true, indonesian: "maaf, kejadiannya jam 8, bukan jam 6" };
      expect(applyStory(at, before, said(text), read, context)).toMatchObject({
        changed: ["eventTime"],
        content: { states: { eventTime: { value: hour("2026-11-22", "08:00"), quote: text } } },
      });
    });

    test.each([
      ["of something else leaves the time", "keliru, 5 meninggal, ambulans datang jam 8", "06:00"],
      ["after an hour that was not told leaves the time", "ralat, jam lupa, 5 meninggal, polisi datang jam 8", "06:00"],
      ["on its own is the time", "ralat jam 8, 5 meninggal", "08:00"],
      ["in capitals is the time", "RALAT JAM 8, 5 meninggal", "08:00"],
      ["that comes first is the time", "jam 8, koreksi 5 meninggal", "08:00"],
      ["written without spaces is the time", "ralat 5 meninggal,jam8", "08:00"],
      ["said to be when it happened is the time", "ralat, 5 meninggal, kejadiannya jam 8", "08:00"],
    ])("beside another answer put right, an hour %s", (_, text, localTime) => {
      const states = {
        ...time(hour("2026-11-22", "06:00")),
        dead: { state: "value", value: 3, origin: "quote", quote: "3" },
      } as FieldStates;
      expect(apply(states, text, { dead: count(5, "5 meninggal") }, {}, at)).toMatchObject({
        content: { states: { dead: { value: 5 }, eventTime: { value: hour("2026-11-22", localTime) } } },
      });
    });

    test.each([
      ["kejadiannya jam 9 pagi", "09:00"],
      ["terjadinya sekitar pukul 9", "09:00"],
      ["waktunya jam 9", "09:00"],
      ["waktu kejadian jam 9", "09:00"],
      ["bantuan datang jam 9", "06:00"],
    ])("on the summary, %s makes the time %s without calling it wrong", (text, localTime) => {
      const states = time(hour("2026-11-22", "06:00"));
      expect(apply(states, text, {}, {}, { kind: "summary" })).toMatchObject({
        content: { states: { eventTime: { value: hour("2026-11-22", localTime) } } },
      });
      expect(apply(states, text, {}, {}, at)).toMatchObject({ changed: [] });
    });

    test("words that are the card's own answer leave the time", () => {
      const states = time(hour("2026-11-22", "06:00"));
      const own = { kind: "textQuestion", fieldId: "schoolNames" } as const;
      const applied = apply(states, "ralat, kejadiannya jam 8", {}, {}, own);
      expect(applied.kind === "applied" && applied.content.states.eventTime).toEqual(states.eventTime);
    });

    describe("a date written on the summary", () => {
      const at = (value: object) => ({ eventTime: { state: "value", value, origin: "tappedOption" } }) as FieldStates;
      const eight = at({ kind: "dateTime", localDate: "2026-11-22", localTime: "08:00", zone: "WIB" });
      const time = (text: string, from = eight, kind = "summary") => {
        const told = apply(from, text, {}, {}, { kind } as Parameters<typeof applyStory>[0]);
        const state = told.kind === "applied" ? told.content.states.eventTime : undefined;
        return state?.state === "value" && state.value;
      };

      test.each([
        "tanggalnya 21/11/2026",
        "bukan 22/11, tapi 21/11",
        "tanggal 21 november",
        "maaf pak tgl 21-11-2026",
        "kejadiannya 21/11",
        "21 Nov 2026 pak",
        "Tanggalnya 21 November",
      ])("%s: moves the day, and the hour told before stays", (text) => {
        expect(time(text)).toEqual({ kind: "dateTime", localDate: "2026-11-21", localTime: "08:00", zone: "WIB" });
      });

      test("with an hour beside it, that one is taken; after a day alone it is a day", () => {
        expect(time("tanggal 21 november jam 9 malam")).toMatchObject({ localDate: "2026-11-21", localTime: "21:00" });
        expect(time("tanggal 21 november", at({ kind: "dateOnly", localDate: "2026-11-22", zone: "WIB" }))).toEqual({
          kind: "dateOnly",
          localDate: "2026-11-21",
          zone: "WIB",
        });
      });

      test.each([
        "tanggal 21 november hujan deras",
        "bantuan datang 21/11",
        "rt 3/4",
        "bukan rt 3/11 tapi rt 4/11",
        "tanggal 25 november",
        "21 rumah",
      ])("%s: leaves it", (text) => {
        expect(time(text)).toEqual((eight.eventTime as { value: object }).value);
      });

      test("on any other card only words that put it right move it", () => {
        expect(time("tanggal 21 november", eight, "photos")).toMatchObject({ localDate: "2026-11-22" });
        expect(time("bukan 22/11, tapi 21/11", eight, "photos")).toMatchObject({ localDate: "2026-11-21" });
      });
    });

    test("a time told unknown takes the time corrected", () => {
      const unknown = { eventTime: { state: "confirmedUnknown", origin: "tappedOption" } } as FieldStates;
      expect(apply(unknown, "ralat: kejadiannya kemarin", {}, {}, at)).toMatchObject({
        content: { states: { eventTime: { value: day("2026-11-22") } } },
      });
      expect(apply(unknown, "ralat: 5 rumah sejak kemarin", {}, {}, at)).toMatchObject({ changed: [] });
    });

    test("joins the story unless it changes an answer, so nothing told is lost", () => {
      const value = { steps: [[], ["slowRise"]], otherText: {}, note: "Air naik.", text: "x" };
      const settled = {
        hazardType: { state: "value", value: "flood", origin: "tappedOption" },
        chronology: { state: "value", value, origin: "tappedOption" },
        dead: { state: "value", value: 3, origin: "quote", quote: "3" },
      } as FieldStates;
      expect(apply(settled, "koreksi, airnya coklat", {}, {}, at)).toMatchObject({
        content: { states: { chronology: { value: { note: "Air naik. koreksi, airnya coklat." } } } },
      });
      const changed = apply(settled, "koreksi, 5 meninggal", { dead: count(5, "5 meninggal") }, {}, at);
      expect(changed.kind === "applied" && changed.content.states.chronology).toEqual(settled.chronology);
      expect(apply(settled, "koreksi, 2 luka", { injured: count(2, "2 luka") }, {}, at)).toMatchObject({
        content: { states: { injured: { value: 2 }, chronology: { value: { note: "Air naik. koreksi, 2 luka." } } } },
      });
      // What it tells beside the answer joins it; what says that it is a correction, and what is not so, does not.
      const noteAt = (card: Parameters<typeof applyStory>[0], text: string, quote: string, before = 3) => {
        const { chronology } = settled;
        const dead = { ...settled.dead, value: before };
        const states = {
          ...settled,
          dead,
          victims: { state: "value", value: "yes", origin: "tappedOption" },
          chronology: { ...chronology, value: { ...value, note: "Air naik." } },
        } as FieldStates;
        const told = apply(states, text, { dead: count(5, quote) }, {}, card);
        return told.kind === "applied" && told.content.states.chronology?.state === "value"
          ? (told.content.states.chronology.value as { note: string | null }).note
          : null;
      };
      for (const card of [at, { kind: "summary" }] as const) {
        for (const text of [
          "koreksi: ada 5 meninggal, dan kakek saya terjebak di rumah belakang masjid",
          "maksud saya 5 meninggal, satu anak kecil baju merah di jembatan lama",
          "5 meninggal, bukan 3, semuanya warga pasar",
        ])
          expect(noteAt(card, text, "5 meninggal"), text).toBe(`Air naik. ${text}.`);
        for (const text of [
          "maaf, yang tadi salah ketik, seharusnya 5 meninggal",
          "koreksinya, jumlah korban sebenarnya 5 meninggal",
          "5 meninggal, bukan tiga orang seperti tadi",
          "bukan tiga orang meninggal seperti tadi tapi 5 meninggal",
          "ralatnya: 5 meninggal ternyata",
          "tiga orang meninggal dunia itu salah, yang benar 5 meninggal",
        ])
          expect(noteAt(card, text, "5 meninggal"), text).toBe("Air naik.");
        // One that changes nothing, or takes back a figure that stands, is told whole.
        expect(noteAt(card, "koreksi, 5 orang", "5 orang", 5)).toBe("Air naik. koreksi, 5 orang.");
        expect(noteAt(card, "5 meninggal, bukan luka", "5 meninggal")).toBe("Air naik. 5 meninggal, bukan luka.");
      }
    });

    // "Ada korban 2 orang meninggal", then "salah, yang meninggal 1 orang": the chronology tells both, in that order.
    describe("of words the chronology holds", () => {
      const note = "Banjir tadi pagi jam 7. Ada korban 2 orang meninggal, 5 luka.";
      const value = { steps: [], otherText: {}, note, text: note };
      const settled = {
        hazardType: { state: "value", value: "flood", origin: "tappedOption" },
        chronology: { state: "value", value, origin: "quote", quote: note },
        dead: { state: "value", value: 2, origin: "quote", quote: "2 Orang meninggal" },
        injured: { state: "value", value: 5, origin: "boxEntry" },
        victims: { state: "value", value: "yes", origin: "quote", quote: "2 orang meninggal" },
        eventTime: {
          state: "value",
          value: { kind: "dateTime", localDate: "2026-11-23", localTime: "07:00", zone: "WIB" },
          origin: "quote",
          quote: "Banjir tadi pagi jam 7",
        },
      } as FieldStates;
      const one = { dead: count(1, "yang meninggal 1 orang") };
      const noteOf = (told: ReturnType<typeof apply>) =>
        told.kind === "applied" && told.content.states.chronology?.state === "value"
          ? (told.content.states.chronology.value as { note: string | null }).note
          : null;

      test("follows them, on any card, on the summary and in a reopened group", () => {
        const edit = { overlay: { kind: "edit", groupId: "victims", done: [] } } as const;
        for (const [card, content] of [
          [at, {}],
          [{ kind: "summary" }, {}],
          [at, edit],
        ] as const)
          expect(noteOf(apply(settled, "salah, yang meninggal 1 orang", one, content, card))).toBe(
            `${note} salah, yang meninggal 1 orang.`,
          );
        // The words need not say that they correct where every word does.
        expect(noteOf(apply(settled, "yang meninggal 1 orang", one, {}, { kind: "summary" }))).toBe(
          `${note} yang meninggal 1 orang.`,
        );
        // A time told is in the story as the message that told it.
        expect(noteOf(apply(settled, "ralat, jam 8", {}, {}, at))).toBe(`${note} ralat, jam 8.`);
      });

      test("is told once, however often it is typed", () => {
        const first = apply(settled, "salah, yang meninggal 1 orang", one, {}, at);
        const { states, told } = first.kind === "applied" ? first.content : EMPTY_CONTENT;
        const again = apply(states, "salah, yang meninggal 1 orang", one, { told }, at);
        expect(noteOf(again)).toBe(`${note} salah, yang meninggal 1 orang.`);
        // Words that correct nothing the report holds are the story's, once too.
        const plain = apply(settled, "koreksi, airnya coklat", {}, { told: ["koreksi, airnya coklat"] }, at);
        expect(noteOf(plain)).toBe(note);
        // The first figure told again puts the second right.
        const back = apply(states, "salah, 2 orang meninggal", { dead: count(2, "2 orang meninggal") }, { told }, at);
        expect(noteOf(back)).toBe(`${note} salah, yang meninggal 1 orang. salah, 2 orang meninggal.`);
      });

      test("adds nothing for an answer tapped or typed in a box, or one the chronology does not tell", () => {
        expect(noteOf(apply(settled, "koreksi, 6 luka", { injured: count(6, "6 luka") }, {}, at))).toBe(note);
        const elsewhere = { ...settled, dead: { ...settled.dead, quote: "dua meninggal" } } as FieldStates;
        expect(noteOf(apply(elsewhere, "salah, yang meninggal 1 orang", one, {}, at))).toBe(note);
        const tapped = { ...value, note: null, text: "x" };
        const steps = { ...settled, chronology: { ...settled.chronology, value: tapped } } as FieldStates;
        expect(noteOf(apply(steps, "salah, yang meninggal 1 orang", one, {}, at))).toBeNull();
      });
    });
  });
});
