import { describe, expect, test } from "vitest";
import type { Card } from "../contract/card";
import { copy } from "../copy";
import { TRANSLATIONS } from "../copy/translations";
import { type DraftContent, EMPTY_CONTENT, type Question } from "../domain/turn/content";
import { SAMPLE_DRAFTS } from "../testing/samples";
import { type CardContext, cardFor } from "./cards";
import { decidedInWords, pressedInWords, reopenedInWords } from "./pressed";

const context: CardContext = {
  cardId: "c-1",
  nowMs: Date.parse("2026-11-24T03:00:00.000Z"),
  zone: "WIB",
  reporter: { name: "Uji Satu", role: "citizen" },
  completePercent: 0,
  asked: {},
  photos: [],
  videos: 0,
};
const flood = { hazardType: { state: "value", value: "flood", origin: "tappedOption" } } as const;

const cardOf = (question: Question, content: Partial<DraftContent> = {}, videos = 0): Card =>
  cardFor(question, { ...EMPTY_CONTENT, states: flood, ...content }, { ...context, videos });
const optionsOf = (card: Card, text: string) => pressedInWords(card, text)?.optionIds ?? null;

describe("words that are a button of the card", () => {
  const depth = cardOf({ kind: "choice", fieldId: "waterDepth" });
  const victims = cardOf({ kind: "choice", fieldId: "victims" });

  test("the button's own words press it, as they are typed", () => {
    expect(optionsOf(depth, "Selutut")).toEqual(["knee"]);
    expect(optionsOf(depth, "  selutut. ")).toEqual(["knee"]);
    expect(optionsOf(cardOf({ kind: "choice", fieldId: "currentState" }), "gak tau")).toEqual(["unknown"]);
    expect(optionsOf(cardOf({ kind: "choice", fieldId: "roadPassable" }), "putus")).toEqual(["cutOff"]);
  });

  test("in the reporter's own language too", () => {
    for (const words of TRANSLATIONS.values())
      expect(optionsOf(depth, words["option.waterDepth.knee.label"] as string)).toEqual(["knee"]);
  });

  test("a button one language has no words for is known by the others", () => {
    const words = TRANSLATIONS.get("jv") as Record<string, string>;
    const key = "option.waterDepth.knee.label";
    const label = words[key] as string;
    delete words[key];
    expect(optionsOf(depth, "semata kaki sampai lutut")).toBeNull();
    expect(optionsOf(depth, "selutut")).toEqual(["knee"]);
    words[key] = label;
  });

  test("a place pointed at is confirmed by its button's words", () => {
    const { card } = SAMPLE_DRAFTS.placeConfirm;
    expect(optionsOf(card, copy.text("card.placeConfirm.confirm"))).toEqual(["confirm"]);
    expect(optionsOf(card, "di dekat pasar")).toBeNull();
  });

  test("a short yes or no answers a question asked so", () => {
    for (const text of ["ya", "Iya", "ada", "Ya, ada"]) expect(optionsOf(victims, text)).toEqual(["yes"]);
    for (const text of ["tidak", "Nggak ada", "ngga", "enggak!", "tidak ada"])
      expect(optionsOf(victims, text)).toEqual(["noVictims"]);
  });

  test("no victims is a none with or without korban, at the question that asks it", () => {
    const emergency = cardOf({ kind: "emergencyVictims" });
    for (const text of [
      "tidak ada korban",
      "Gak ada korban pak",
      "alhamdulillah tidak ada",
      "Alhamdulillah, tidak ada korban sama sekali",
      "sejauh ini belum ada korban",
      "syukurlah nggak ada",
      "nihil",
    ]) {
      expect(optionsOf(victims, text), text).toEqual(["noVictims"]);
      expect(optionsOf(emergency, text), text).toEqual(["no"]);
    }
    for (const text of [
      "tidak ada korban jiwa",
      "ibu saya tidak ada",
      "tidak ada bantuan",
      "tidak ada korban tapi rumah hanyut",
      "belum",
      "alhamdulillah",
    ]) {
      expect(optionsOf(victims, text), text).toBeNull();
      expect(optionsOf(emergency, text), text).toBeNull();
    }
    expect(optionsOf(depth, "tidak ada korban")).toBeNull();
    expect(optionsOf(cardOf({ kind: "choice", fieldId: "trapped" }), "tidak ada korban")).toBeNull();
  });

  test("victims with no more said of them are the yes of either card", () => {
    const emergency = cardOf({ kind: "emergencyVictims" });
    for (const text of ["ada korban", "Banyak korban!", "ya, ada korban pak", "sudah ada beberapa korban di sini"])
      for (const card of [victims, emergency]) expect(optionsOf(card, text), text).toEqual(["yes"]);
    for (const text of ["ada korban jiwa", "banyak korban luka", "korban", "tolong ada korban"])
      for (const card of [victims, emergency]) expect(optionsOf(card, text), text).toBeNull();
    expect(optionsOf(cardOf({ kind: "choice", fieldId: "trapped" }), "ada korban")).toBeNull();
  });

  test("anything more, or words two buttons share, is left to the story", () => {
    expect(optionsOf(depth, "selutut di depan rumah")).toBeNull();
    expect(optionsOf(depth, "ya")).toBeNull();
    expect(optionsOf(cardOf({ kind: "choice", fieldId: "movedBeforeDanger" }), "ya")).toBeNull();
  });

  test("the type the story named is confirmed by a yes, any type by its name", () => {
    const named = cardOf({ kind: "choice", fieldId: "hazardType" }, { states: {}, guesses: ["landslide"] });
    expect(optionsOf(named, "betul")).toEqual(["landslide"]);
    expect(optionsOf(named, "Banjir")).toEqual(["flood"]);
    expect(optionsOf(cardOf({ kind: "choice", fieldId: "hazardType" }, { states: {} }), "betul")).toBeNull();
  });
});

describe("several at once", () => {
  const services = cardOf({ kind: "multiChoice", fieldId: "disruptedServices" });

  test("each named is picked, once", () => {
    expect(optionsOf(services, "Listrik padam")).toEqual(["powerOut"]);
    expect(optionsOf(services, "listrik padam, sinyal telepon putus dan listrik padam")).toEqual([
      "powerOut",
      "phoneSignalLost",
    ]);
  });

  test("not when one is no button, or stands alone", () => {
    expect(optionsOf(services, "listrik padam, rumah hanyut")).toBeNull();
    expect(optionsOf(services, "listrik padam, tidak tahu")).toBeNull();
    expect(optionsOf(cardOf({ kind: "multiChoice", fieldId: "urgentNeeds" }), "Lainnya")).toBeNull();
    // As many as the card has, and no more.
    const { options } = services as Extract<Card, { kind: "multiChoice" }>;
    const some = (count: number) => Array(count).fill("listrik padam").join(", ");
    expect(optionsOf(services, some(options.length))).toHaveLength(1);
    expect(optionsOf(services, some(options.length + 1))).toBeNull();
  });

  test("a step of the chronology takes several only where it asks for them", () => {
    const steps = [0, 1, 2, 3].map((step) => cardOf({ kind: "chronologyStep", step }));
    for (const card of steps) {
      if (card.kind !== "chronologyStep") throw new Error("not a step");
      const [first, second] = card.options.filter((option) => !option.exclusive && option.freeTextMaxLength === null);
      const words = [first, second].map((option) => copy.text(option?.labelKey as string));
      expect(optionsOf(card, words[0] as string)).toEqual([first?.id]);
      expect(optionsOf(card, words.join(", "))).toEqual(card.multiple ? [first?.id, second?.id] : null);
    }
  });
});

describe("cards with buttons of their own", () => {
  test("RT and RW are read as they are said", () => {
    const card = cardOf({ kind: "neighbourhood" });
    expect(pressedInWords(card, "tidak tahu")).toEqual({ optionIds: ["unknown"], values: {} });
    for (const text of ["RT 3 RW 05", "rt.3/rw.05", "3/05", "RT 3, RW 05"])
      expect(pressedInWords(card, text)).toEqual({ optionIds: [], values: { rt: "3", rw: "05" } });
    expect(pressedInWords(card, "RT 3")).toEqual({ optionIds: [], values: { rt: "3", rw: "" } });
    expect(pressedInWords(card, "rw 5")).toEqual({ optionIds: [], values: { rt: "", rw: "5" } });
    expect(pressedInWords(card, "depan masjid")).toBeNull();
    expect(pressedInWords(card, "3")).toBeNull();
  });

  test("no photo, or no more of them, goes on", () => {
    expect(optionsOf(cardOf({ kind: "photos" }), "tidak ada foto")).toEqual(["cannotSend"]);
    expect(optionsOf(cardOf({ kind: "photos" }), "Tidak bisa mengirim foto")).toEqual(["cannotSend"]);
    for (const text of ["saya tidak punya foto", "maaf, saya gak punya foto", "skip", "sudah selesai"])
      expect(optionsOf(cardOf({ kind: "photos" }), text), text).toEqual(["cannotSend"]);
    expect(optionsOf(cardOf({ kind: "photos" }), "saya lihat longsor")).toBeNull();
    expect(optionsOf(cardOf({ kind: "photos" }, {}, 1), "lanjut")).toEqual(["continue"]);
    expect(optionsOf(cardOf({ kind: "photos" }), "fotonya menyusul")).toBeNull();
  });

  test("the chronology's own cards take a yes, and nothing more to add", () => {
    const content: Partial<DraftContent> = {
      chronology: { steps: [["heavyRain"]], otherText: [null] },
      storySteps: { story: "Hujan deras", picks: [{ optionIds: ["heavyRain"], quote: "Hujan deras" }] },
    } as never;
    expect(optionsOf(cardOf({ kind: "chronologyCheck" }, content), "ya")).toEqual(["accept"]);
    expect(optionsOf(cardOf({ kind: "chronologyCheck" }, content), "lalu air naik")).toBeNull();
    expect(optionsOf(cardOf({ kind: "chronologyReview" }, content), "gak ada")).toEqual(["done"]);
    expect(optionsOf(cardOf({ kind: "chronologyReview" }, content), "udah selesai")).toEqual(["done"]);
    expect(optionsOf(cardOf({ kind: "chronologyReview" }, content), "lalu air naik")).toBeNull();
  });

  test("a part of the summary named to be changed is its Ubah, but the place has none, nor has news", () => {
    const states = {
      ...flood,
      place: { state: "value", value: { villageCode: "x", villageName: "Uji" }, origin: "tappedOption" },
      neighbourhood: { state: "confirmedUnknown", origin: "tappedOption" },
      victims: { state: "none", origin: "tappedOption" },
      dead: { state: "none", origin: "tappedOption" },
      eventTime: { state: "confirmedUnknown", origin: "tappedOption" },
    } as const;
    const content = { states, photosDone: "cannotSend" } as unknown as Partial<DraftContent>;
    const summary = cardOf({ kind: "summary" }, content);
    for (const [text, groupId] of [
      ["ubah korban", "victims"],
      ["Tolong ubah jumlah korbannya pak!", "victims"],
      ["saya mau ganti data meninggal", "victims"],
      ["edit kejadian", "event"],
      ["ganti jenis bencana", "event"],
      ["ubah waktu kejadian", "event"],
      ["ubahkan jamnya dong", "event"],
      ["ubah lokasi", null],
      ["ubah RT dan RW", null],
      ["ubah", null],
      ["ubah pengungsian", null],
      ["ubah korban jadi 2 orang", null],
      ["korban", null],
      ["warga mau ubah korban", null],
    ] as const)
      expect(reopenedInWords(summary, text), text).toBe(groupId);
    const followUp = { ticketNumber: "LA-1", base: states, photosLeft: 3 };
    expect(reopenedInWords(cardOf({ kind: "summary" }, { ...content, followUp } as never), "ubah korban")).toBeNull();
    expect(reopenedInWords(cardOf({ kind: "photos" }), "ubah korban")).toBeNull();
  });

  test("whether to cancel is decided in words, by the buttons' own in any language, and by nothing else", () => {
    const report = cardOf({ kind: "cancelConfirm" });
    const news = cardOf({ kind: "cancelConfirm" }, { followUp: { ticketNumber: "LA-1", base: {} } } as never);
    for (const card of [report, news]) {
      for (const text of ["ya", "Iya.", "batalkan", "Batalkan laporan", "ya, batalkan saja", "iya pak, batalkan"])
        expect(decidedInWords(card, text), text).toBe("confirm");
      for (const text of [
        "tidak",
        "gak",
        "jangan",
        "jangan dibatalkan",
        "lanjut",
        "lanjutkan laporan",
        "tidak jadi",
        "gak jadi pak",
        "gajadi",
        "salah pencet",
        "maaf, salah pencet",
        "tidak yakin",
        "kepencet",
        "gak sengaja",
        "maaf nggak sengaja kepencet tadi",
        "ndak",
        "nda",
        "kaga",
        "nope",
        "no",
        "gausah",
        "bukan",
        "salah",
        "belum selesai",
        "ya tidak jadi",
        "ya kembali",
        "iya, jgn dong pak",
        "ya lanjut",
        "tidak, lanjutkan saja",
      ])
        expect(decidedInWords(card, text), text).toBe("dismiss");
      // What opened the question asks it again, and more than an answer is the story's.
      for (const text of [
        "batal",
        "air makin naik",
        "ya air makin naik",
        "lokasinya salah",
        "tidak jadi lapor",
        "sengaja",
        "belum ada bantuan",
        "nomor",
        "tidak ada korban",
        "kakek saya tidak jadi pergi",
      ])
        expect(decidedInWords(card, text), text).toBeNull();
    }
    for (const label of [
      copy.text,
      ...[...TRANSLATIONS.values()].map((words) => (key: string) => words[key] as string),
    ])
      for (const [card, id] of [
        [report, "cancelDraft"],
        [news, "cancelFollowUp"],
      ] as const) {
        expect(decidedInWords(card, label(`card.confirm.${id}.accept`))).toBe("confirm");
        expect(decidedInWords(card, label(`card.confirm.${id}.back`))).toBe("dismiss");
      }
    expect(decidedInWords(cardOf({ kind: "photos" }), "ya")).toBeNull();
  });

  test("a card with no such buttons leaves every word to the story", () => {
    expect(optionsOf(cardOf({ kind: "numberForm", groupId: "victims", fieldIds: ["dead"] }), "tidak ada")).toBeNull();
    expect(optionsOf(cardOf({ kind: "eventTime" }), "hari ini")).toBeNull();
  });
});
