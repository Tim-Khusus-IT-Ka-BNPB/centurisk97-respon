import { describe, expect, test } from "vitest";
import { validateExtraction } from "./extraction";
import { type MaskedText, maskText } from "./masking";

const said = (text: string): MaskedText => maskText(text, { name: null, number: null });
const fieldsOnly = (fields: unknown[], message: string, hazard: Parameters<typeof validateExtraction>[2] = "flood") =>
  validateExtraction({ fields }, said(message), hazard).fields;
const count = (value: number, quote: string, translation: string | null = null) => ({
  kind: "count",
  count: value,
  quote,
  translation,
});
const text = (value: string, quote: string, translation: string | null = null) => ({
  kind: "text",
  text: value,
  quote,
  translation,
});
const EMPTY = {
  fields: {},
  hazardGuesses: [],
  lifeAtRisk: false,
  reply: null,
  topic: "disaster",
  language: null,
  indonesian: null,
  correction: false,
  place: null,
  placeSearch: null,
};

test("salapan is eight in Minangkabau, whatever the model takes it for", () => {
  const read = (language: string, message: string, value: string, indonesian: string) => {
    const fields = [{ field: "missing", value, quote: message, quoteIndonesian: indonesian }];
    const hazardGuesses = [
      { hazardType: "landslide", confidence: 0.85 },
      { hazardType: "flood", confidence: 0.9 },
    ];
    const answer = { language, indonesian, fields, hazardGuesses };
    const { fields: kept, ...rest } = validateExtraction(answer, said(message), null);
    return [
      kept.missing?.kind === "count" && kept.missing.count,
      kept.missing?.translation,
      rest.indonesian,
      rest.hazardGuesses[0]?.hazardType,
    ];
  };
  const sure = "flood";
  const eight = "yang hilang 8 orang";
  expect(read("min", "nan hilang salapan urang", "9", "yang hilang 9 orang")).toEqual([8, eight, eight, sure]);
  expect(read("min", "nan hilang salapan urang", "8", eight)).toEqual([8, eight, eight, sure]);
  const inWords = "Yang hilang delapan orang";
  expect(read("min", "nan hilang salapan urang", "9", "Yang hilang Sembilan orang")).toEqual([
    8,
    inWords,
    inWords,
    sure,
  ]);
  const eighty = "yang hilang 80 orang";
  expect(read("min", "nan hilang salapan puluah urang", "90", "yang hilang 90 orang")).toEqual([
    80,
    eighty,
    eighty,
    sure,
  ]);
  // A nine that is told, a year, and the nine of Sundanese stay.
  const nine = "yang hilang 9 orang, 8 rumah";
  expect(read("min", "nan hilang sambilan urang, salapan rumah", "9", nine)).toEqual([9, nine, nine, sure]);
  expect(read("min", "nan hilang 9 urang, salapan rumah", "9", nine)).toEqual([9, nine, nine, sure]);
  const since = "yang hilang 8 orang sejak pukul 19.05";
  expect(read("min", "nan hilang salapan urang", "8", since)).toEqual([8, since, since, sure]);
  const plain = "yang hilang 9 orang";
  expect(read("su", "nu leungit salapan urang", "9", plain)).toEqual([9, plain, plain, sure]);
  expect(read("min", "nan hilang sambilan urang", "9", plain)).toEqual([9, plain, plain, sure]);
});

describe("model answer kept only where the reporter's words support it", () => {
  test.each([
    ["bukan meninggal", null, true, "dead"],
    ["yang hilang sudah ketemu", null, true],
    ["yg hilang udh ketemu", null, true],
    ["yg hilang sdh ditemukan", null, true],
    ["yg ilang dah pulang", null, true],
    ["the missing were found", "yang hilang telah ditemukan", true],
    ["satu yang hilang sudah ketemu", null, false],
    ["bukan 3 yang hilang", null, false],
    ["yang hilang banyak", null, false],
  ])("in a correction alone, %s (%s) leaves none: %s", (quote, quoteIndonesian, none, field = "missing") => {
    const read = (correction: unknown) =>
      validateExtraction({ fields: [{ field, value: "0", quote, quoteIndonesian }], correction }, said(quote), "flood");
    expect(read(true).correction).toBe(true);
    expect(read(true).fields).toEqual(none ? { [field]: count(0, quote, quoteIndonesian) } : {});
    for (const not of [false, "true", undefined]) {
      expect(read(not).correction).toBe(false);
      expect(read(not).fields).toEqual({});
    }
  });

  test("ported vector: a number needs its own quote, a zero needs a negation", () => {
    const result = validateExtraction(
      {
        fields: [
          { field: "housesHeavy", value: "3", quote: "tiga rumah rusak berat" },
          { field: "dead", value: "0", quote: "tidak ada korban jiwa" },
          { field: "injured", value: "5", quote: "tiga rumah rusak berat" },
          { field: "missing", value: "2", quote: "dua orang hilang" },
          { field: "rahasia", value: "1", quote: "tiga" },
        ],
        hazardGuesses: [],
        lifeAtRisk: false,
        reply: "Ada 3 rumah, aman.",
      },
      said("tiga rumah rusak berat, tidak ada korban jiwa"),
      "flood",
    );
    expect(result.fields).toEqual({
      housesHeavy: count(3, "tiga rumah rusak berat"),
      dead: count(0, "tidak ada korban jiwa"),
    });
    expect(result.reply).toBeNull();
  });

  test("ported vector: a model sentence never enters a text value, a guess or the reply", () => {
    const secret = "Presiden ketiga adalah Habibie";
    const result = validateExtraction(
      {
        fields: [
          { field: "chronology", value: secret, quote: "presiden" },
          { field: "shelters", value: "Gedung BNPB Jakarta", quote: "presiden" },
        ],
        hazardGuesses: [{ hazardType: "rahasia", subtype: "x", confidence: 1 }],
        lifeAtRisk: false,
        reply: secret,
        topic: "disaster",
      },
      said("siapa presiden ketiga indonesia"),
      "flood",
    );
    expect(result).toEqual(EMPTY);
  });

  test("a text value made of the reporter's own words is kept, with its Indonesian when it has one", () => {
    expect(
      fieldsOnly(
        [{ field: "shelters", value: "Masjid Al Ikhlas, balai desa", quote: "di masjid al ikhlas" }],
        "warga mengungsi di Masjid Al Ikhlas dan balai desa",
      ),
    ).toEqual({ shelters: text("masjid al ikhlas, balai desa", "di masjid al ikhlas") });
    expect(
      fieldsOnly(
        [
          {
            field: "shelters",
            value: "bale desa",
            quote: "ngungsi neng bale desa",
            quoteIndonesian: " mengungsi ke balai desa ",
          },
        ],
        "warga ngungsi neng bale desa",
      ),
    ).toEqual({ shelters: text("bale desa", "ngungsi neng bale desa", "mengungsi ke balai desa") });
  });

  test("short connecting words of a text value need not be said", () => {
    expect(
      fieldsOnly([{ field: "roadNames", value: "jalan di km 5", quote: "jalan" }], "jalan km 5 putus", "flood"),
    ).toEqual({ roadNames: text("jalan di km 5", "jalan") });
    expect(fieldsOnly([{ field: "roadNames", value: "jalan raya", quote: "jalan" }], "jalan putus")).toEqual({});
    expect(fieldsOnly([{ field: "roadNames", value: "jalan rel", quote: "jalan" }], "jalan putus")).toEqual({});
  });

  test("a text value over its length or empty is dropped", () => {
    const long = "a".repeat(301);
    expect(fieldsOnly([{ field: "shelters", value: long, quote: "aaa" }], long)).toEqual({});
    const fits = "a".repeat(300);
    expect(fieldsOnly([{ field: "shelters", value: fits, quote: "aaa" }], fits)).toEqual({
      shelters: text(fits, "aaa"),
    });
    expect(fieldsOnly([{ field: "shelters", value: "masjid", quote: "" }], "masjid")).toEqual({});
    expect(fieldsOnly([{ field: "shelters", value: "", quote: "ab" }], "ab")).toEqual({});
    expect(fieldsOnly([{ field: "shelters", value: 7, quote: "ab" }], "ab")).toEqual({});
  });

  test("a count must be a whole number within the field maximum", () => {
    const message = "korban 100000 orang, 100001 orang, 2,5 orang, -1";
    expect(fieldsOnly([{ field: "dead", value: "100000", quote: "korban 100000 orang" }], message)).toEqual({
      dead: count(100_000, "korban 100000 orang"),
    });
    expect(fieldsOnly([{ field: "dead", value: "100001", quote: "100001 orang" }], message)).toEqual({});
    expect(fieldsOnly([{ field: "dead", value: "2,5", quote: "2,5 orang" }], message)).toEqual({});
    expect(fieldsOnly([{ field: "dead", value: "-1", quote: "-1" }], message)).toEqual({});
    expect(fieldsOnly([{ field: "dead", value: 3, quote: "korban" }], message)).toEqual({});
    expect(fieldsOnly([{ field: "dead", value: "2.0", quote: "2.0 orang" }], "2.0 orang")).toEqual({});
    expect(fieldsOnly([{ field: "dead", value: "5", quote: "tidak ada korban" }], "tidak ada korban")).toEqual({});
  });

  test("a zero is kept only with a negation word in its quote or its Indonesian", () => {
    const zero = (quote: string, message = quote) => fieldsOnly([{ field: "missing", value: "0", quote }], message);
    for (const quote of [
      "tidak ada yang hilang",
      "hilang nihil",
      "tanpa korban hilang",
      "hilang nol",
      "belum ada hilang",
    ]) {
      expect(zero(quote)).toEqual({ missing: count(0, quote) });
    }
    expect(zero("semua selamat")).toEqual({});
    expect(zero("tidakada")).toEqual({});
    expect(zero("xtidak ada")).toEqual({});
    const said0 = (quoteIndonesian: unknown) =>
      fieldsOnly([{ field: "injured", value: "0", quote: "ora ana sing tatu", quoteIndonesian }], "ora ana sing tatu");
    expect(said0("Tidak ada yang luka")).toEqual({
      injured: count(0, "ora ana sing tatu", "Tidak ada yang luka"),
    });
    expect(said0("semua sehat")).toEqual({});
    expect(said0(null)).toEqual({});
  });

  test("a none said as people type it is one, in a correction too", () => {
    const none = (quote: string, field: string, correction: boolean) =>
      validateExtraction({ fields: [{ field, value: "0", quote, quoteIndonesian: "" }], correction }, said(quote), null)
        .fields;
    for (const [quote, field = "missing"] of [
      ["tak seorang pun hilang"],
      ["ga ada yang hilang"],
      ["tak ada yang hilang"],
      ["gak ada seorang pun yang hilang"],
      ["gak ada yang meninggal", "dead"],
      ["tdk ada korban jiwa", "dead"],
      ["nggak ada yang luka", "injured"],
      ["gada yang luka", "injured"],
      ["tiada korban jiwa", "dead"],
      ["blm ada yang hilang"],
      ["belom ada yang hilang"],
      ["lom ada yang luka", "injured"],
      ["tidak ditemukan korban jiwa", "dead"],
    ] as const)
      for (const correction of [false, true])
        expect(none(quote, field, correction), quote).toEqual({ [field]: count(0, quote) });
    // Not known, not found and not alive are no none, whatever the model read.
    for (const [quote, field = "missing"] of [
      ["yang hilang ga tau berapa"],
      ["yang hilang tidak tahu berapa"],
      ["yang hilang ga ketemu"],
      ["yang hilang ga ditemukan"],
      ["yang hilang belum ada kabar"],
      ["nenek ga selamat", "dead"],
      ["nenek ga ketolong", "dead"],
      ["nenek tidak tertolong", "dead"],
      ["bapak udah ga bernyawa", "dead"],
      ["yang hilang belum pulang"],
    ] as const)
      for (const correction of [false, true]) expect(none(quote, field, correction), quote).toEqual({});
    // That nobody died says as little of the others so typed.
    for (const field of ["missing", "injured"]) expect(none("ga ada korban jiwa", field, false)).toEqual({});
  });

  test("a none read in words that tell of a death or a loss is dropped, and one they tell is kept", () => {
    const none = (quote: string, quoteIndonesian: string, field = "dead", correction = false) =>
      validateExtraction({ fields: [{ field, value: "0", quote, quoteIndonesian }], correction }, said(quote), "flood")
        .fields;
    expect(none("ofa niha si mate", "tidak ada orang yang meninggal")).toEqual({});
    expect(none("lima niha si taya", "tidak ada yang hilang", "missing")).toEqual({});
    expect(none("lima wong kintir", "tidak ada yang hilang", "missing")).toEqual({});
    expect(none("bukan siji, ana wong kintir", "tidak ada yang hilang", "missing")).toEqual({});
    for (const quote of [
      "ora ana sing seda",
      "kada ada nang maninggal",
      "teu aya nu maot",
      "indak ado nan maninggal",
      "nu maot teu aya",
      "sane padem ten wenten",
    ])
      expect(none(quote, "tidak ada yang meninggal"), quote).toEqual({
        dead: count(0, quote, "tidak ada yang meninggal"),
      });
    // The none said in Indonesian stands, whatever else the words tell.
    expect(none("ibu saya terjebak, tidak ada korban jiwa", "")).toEqual({
      dead: count(0, "ibu saya terjebak, tidak ada korban jiwa"),
    });
    // That nobody died is no none of the missing or the hurt, unless they are named too.
    for (const field of ["missing", "injured"]) {
      expect(none("nu maot teu aya", "yang meninggal tidak ada", field)).toEqual({});
      expect(none("tidak ada korban jiwa", "", field)).toEqual({});
      expect(none("bukan meninggal", "", field, true)).toEqual({});
      const both = "tidak ada yang meninggal, hilang atau luka";
      expect(none(both, "", field)).toEqual({ [field]: count(0, both) });
    }
    // Of another count it says nothing, and a correction may take back a death told before.
    expect(none("ofa niha si mate", "tidak ada yang luka", "injured")).toEqual({
      injured: count(0, "ofa niha si mate", "tidak ada yang luka"),
    });
    expect(none("sanes maot", "bukan meninggal", "dead", true)).toEqual({
      dead: count(0, "sanes maot", "bukan meninggal"),
    });
  });

  test("in a correction a none told in one breath with a figure is no none", () => {
    const read = (quote: string) =>
      validateExtraction({ fields: [{ field: "missing", value: "0", quote }], correction: true }, said(quote), "flood")
        .fields;
    for (const quote of ["ada 2 rumah roboh, tidak ada yang hilang", "tidak ada yang hilang. 2 luka", "yang hilang 0"])
      expect(read(quote), quote).toEqual({ missing: count(0, quote) });
    for (const quote of ["yang hilang 3 tidak ada", "tidak ada 2 yang hilang", "2 roboh, yang hilang 3 itu tidak ada"])
      expect(read(quote), quote).toEqual({});
  });

  test("a figure refused is never made good from the one beside it: that one may be of others", () => {
    const quote = "yang meninggal 3, yang hilang bukan 2";
    const fields = [{ field: "missing", value: "2", quote }];
    expect(validateExtraction({ fields, correction: true }, said(quote), "flood").fields).toEqual({});
  });

  test("a none told beside the figure it takes back is kept, and never one that leaves the figure out", () => {
    const quote = "sing seda ora ana, sing 4 mau salah";
    const rendered = "yang meninggal tidak ada, yang 4 tadi salah";
    const read = (value: string, words = quote, quoteIndonesian = rendered, correction = true) =>
      validateExtraction(
        { fields: [{ field: "dead", value, quote: words, quoteIndonesian }], correction },
        said(words),
        "earthquake",
      ).fields;
    expect(read("0")).toEqual({ dead: count(0, quote, rendered) });
    expect(read("4")).toEqual({});
    expect(read("0", quote, rendered, false)).toEqual({});
    // Whoever types "ga ada" says the none themselves.
    const typed = "yang meninggal ga ada, yg 4 tadi salah";
    for (const correction of [true, false])
      expect(read("0", typed, rendered, correction)).toEqual({ dead: count(0, typed, rendered) });
    expect(read("5", "4 niha si mate", "5 orang meninggal")).toEqual({});
    expect(read("0", "5 niha si taya", "tidak ada yang hilang")).toEqual({});
    expect(read("0", "5 niha si taya", "5 orang tidak ada")).toEqual({});
    expect(read("0", "5 niha si taya", "5 orang tidak ada", false)).toEqual({});
  });

  test("a count in another language is read through its Indonesian, and by its own digits too", () => {
    const read = (quote: string, quoteIndonesian: string, value = "30", message = quote) =>
      fieldsOnly([{ field: "housesFlooded", value, quote, quoteIndonesian }], message);
    expect(read("omah telung puluh", "30 rumah")).toEqual({
      housesFlooded: count(30, "omah telung puluh", "30 rumah"),
    });
    expect(read("omah telung puluh", "tiga puluh rumah")).toEqual({
      housesFlooded: count(30, "omah telung puluh", "tiga puluh rumah"),
    });
    expect(read("omah telung puluh", "31 rumah")).toEqual({});
    // Digits of its own must be the number itself, and so must its rendering.
    expect(read("omah 3 telung puluh", "30 rumah")).toEqual({});
    expect(read("omah 30 kelem", "3 rumah")).toEqual({});
    // A 2 that only says a word twice is no figure.
    expect(read("omah2 telung puluh", "30 rumah")).toEqual({
      housesFlooded: count(30, "omah2 telung puluh", "30 rumah"),
    });
    // Indonesian words read the same in both, so they need no rendering.
    expect(read("tiga puluh omah", "tiga puluh rumah")).toEqual({
      housesFlooded: count(30, "tiga puluh omah", "tiga puluh rumah"),
    });
  });

  test("the missing and the dead are not kept as people or families affected", () => {
    const affected = (field: string, quote: string, quoteIndonesian = "") =>
      fieldsOnly([{ field, value: "12", quote, quoteIndonesian }], quote)[field as "affectedPeople"] !== undefined;
    for (const field of ["affectedPeople", "affectedFamilies"]) {
      expect(affected(field, "oreng dhubellas elang", "12 orang hilang")).toBe(false);
      expect(affected(field, "ada 12 meninggal")).toBe(false);
      expect(affected(field, "12 terdampak")).toBe(true);
      // Told in one phrase with those affected, the figure may be of these.
      expect(affected(field, "12 orang terdampak, 2 hilang")).toBe(true);
    }
    expect(affected("missing", "12 orang hilang")).toBe(true);
    expect(affected("affectedPeople", "12 org ilang")).toBe(false);
  });

  test.each([
    ["affectedPeople", 200, "200 warga kehilangan rumah"],
    ["affectedPeople", 1500, "1500 jiwa kehilangan tempat tinggal"],
    ["affectedPeople", 40, "40 orang hilang rumahnya"],
    ["affectedPeople", 40, "40 orang ilang harta bendanya"],
    ["affectedPeople", 40, "40 orang hilang tempat tinggal"],
    ["affectedPeople", 40, "40 orang rumah nya hilang"],
    ["affectedPeople", 40, "40 orang tempat tinggal mereka hilang"],
    ["affectedFamilies", 30, "30 kk kehilangan tempat tinggal"],
    ["affectedFamilies", 12, "12 kk rumahnya hilang disapu banjir"],
  ])("those whose home is gone are affected, not missing: %s %i, %s", (field, told, quote) => {
    expect(fieldsOnly([{ field, value: String(told), quote }], quote)).toEqual({ [field]: count(told, quote) });
  });

  test("houses swept away or fallen are not houses under water", () => {
    const flooded = (value: string, quote: string, quoteIndonesian = "") =>
      fieldsOnly([{ field: "housesFlooded", value, quote, quoteIndonesian }], quote).housesFlooded !== undefined;
    expect(flooded("5", "limong boh rumoh ka hanyot", "lima rumah sudah hanyut")).toBe(false);
    for (const gone of ["hanyut kebawa banjir", "roboh", "ambruk", "hancur"]) {
      expect(flooded("5", `air tinggi, 5 rumah ${gone}`), gone).toBe(false);
      expect(flooded("5", `5 rumah ${gone}`), gone).toBe(false);
    }
    // The figure told of the water stands beside one of those.
    for (const quote of [
      "10 rumah terendam, 2 hanyut",
      "10 rumah tergenang 2 hanyut",
      "10 rumah kemasukan air 2 hanyut",
      "10 rumah kebanjiran 2 hanyut",
      "10 rumah terendam, 10 roboh",
      "10 rumah kena. ada yang roboh",
      "10 rumah kena; ada yang roboh",
    ])
      expect(flooded("10", quote), quote).toBe(true);
    expect(flooded("0", "tidak ada rumah hanyut atau terendam")).toBe(true);
    expect(fieldsOnly([{ field: "housesHeavy", value: "5", quote: "5 rumah hanyut" }], "5 rumah hanyut")).toEqual({
      housesHeavy: count(5, "5 rumah hanyut"),
    });
  });

  test.each([
    ["dua blas orang ilang", "12 orang hilang", 12, 2],
    ["sampulu dua halak mago", "12 orang hilang", 12, 2],
    ["wong telung puluh lima ilang", "35 orang hilang", 35, 5],
    ["dua ploh ureueng gadoh", "20 orang hilang", 20, 2],
    ["tiga rebu orang ilang", "3.000 orang hilang", 3000, 3],
  ])("half of a number in another language is not the figure: %s", (quote, quoteIndonesian, told, half) => {
    const read = (value: number) =>
      fieldsOnly([{ field: "missing", value: String(value), quote, quoteIndonesian }], quote);
    expect(read(told)).toEqual({ missing: count(told, quote, quoteIndonesian) });
    expect(read(half)).toEqual({});
  });

  test.each([
    ["nu palid teh tilu sanes dua", "yang hanyut itu 3, bukan 2", 3, 2],
    ["nu palid teh 3 sanes 2", "yang hanyut itu 3, bukan 2", 3, 2],
    ["sing seda papat dudu lima", "yang meninggal 4 orang, bukan 5", 4, 5],
    ["yang meninggal empat bukan lima", "", 4, 5],
  ])("the refused half of a correction states no figure: %s", (quote, quoteIndonesian, right, refused) => {
    const read = (value: number) =>
      validateExtraction(
        { fields: [{ field: "missing", value: String(value), quote, quoteIndonesian }], correction: true },
        said(quote),
        "flood",
      ).fields;
    expect(read(right)).toEqual({ missing: count(right, quote, quoteIndonesian || null) });
    expect(read(refused)).toEqual({});
  });

  test("an Indonesian rendering that is empty, not text, or the quote itself is not kept", () => {
    const rendered = (quoteIndonesian: unknown) =>
      fieldsOnly([{ field: "dead", value: "2", quote: "dua orang", quoteIndonesian }], "dua orang");
    for (const same of ["", "   ", 5, "DUA orang", " dua orang "])
      expect(rendered(same), String(same)).toEqual({ dead: count(2, "dua orang") });
    expect(rendered("dua jiwa")).toEqual({ dead: count(2, "dua orang", "dua jiwa") });
  });

  test("the quote must be in the message, ignoring case and emphasis", () => {
    expect(fieldsOnly([{ field: "dead", value: "2", quote: "*DUA* orang" }], "ada dua orang meninggal")).toEqual({
      dead: count(2, "dua orang"),
    });
    expect(fieldsOnly([{ field: "dead", value: "2", quote: "dua orang" }], "ada tiga orang")).toEqual({});
    expect(fieldsOnly([{ field: "dead", value: "2", quote: "" }], "dua")).toEqual({});
    expect(fieldsOnly([{ field: "dead", value: "2" }], "dua")).toEqual({});
  });

  test("only fields that apply to the hazard type, never the place, time, type or chronology", () => {
    expect(fieldsOnly([{ field: "housesHeavy", value: "2", quote: "dua rumah" }], "dua rumah", "drought")).toEqual({});
    expect(fieldsOnly([{ field: "housesFlooded", value: "2", quote: "dua rumah" }], "dua rumah", "drought")).toEqual(
      {},
    );
    expect(fieldsOnly([{ field: "housesFlooded", value: "2", quote: "dua rumah" }], "dua rumah", null)).toEqual({
      housesFlooded: count(2, "dua rumah"),
    });
    for (const field of ["hazardType", "hazardSubtype", "place", "neighbourhood", "eventTime", "chronology"])
      expect(fieldsOnly([{ field, value: "flood", quote: "banjir" }], "banjir"), field).toEqual({});
    expect(fieldsOnly([{ field: "waterDepth", value: "knee", quote: "selutut" }], "selutut", "drought")).toEqual({});
  });

  test("broken answers give an empty extraction", () => {
    expect(validateExtraction(null, said("x"), "flood")).toEqual(EMPTY);
    expect(validateExtraction("teks", said("x"), "flood")).toEqual(EMPTY);
    expect(validateExtraction({ fields: "x", hazardGuesses: {} }, said("x"), "flood")).toEqual(EMPTY);
    expect(validateExtraction({ fields: [null, undefined, 3] }, said("x"), "flood")).toEqual(EMPTY);
    expect(validateExtraction({ fields: { field: "dead" }, hazardGuesses: [null] }, said("x"), "flood")).toEqual(EMPTY);
  });
});

test("victims told of with nothing else are told of, but for those only hurt or ill", () => {
  const told = (words: string, rest: readonly object[] = [], translation?: string) =>
    validateExtraction(
      { fields: [{ field: "victims", value: "yes", quote: words, quoteIndonesian: translation }, ...rest] },
      said(words),
      "flood",
    ).uncounted;
  const words = "3 bapak pak joko udah ga ada kejebak";
  expect(told(words)).toEqual(["victims"]);
  // Whoever is counted, or told trapped, rings by that.
  for (const field of ["dead", "missing", "injured"]) {
    expect(told(words, [{ field, value: "3", quote: "3 bapak" }]), field).toBeUndefined();
    expect(told("tidak ada yang lain, joko udah ga ada", [{ field, value: "0", quote: "tidak ada" }]), field).toEqual([
      "victims",
    ]);
  }
  expect(told(words, [{ field: "trapped", value: "seen", quote: "kejebak" }])).toBeUndefined();
  for (const hurt of [
    "ada yang luka",
    "ada yang cedera",
    "ada yang cidera",
    "ada yg lecet dikit",
    "nenek sakit",
    "ada korban pak",
  ])
    expect(told(hurt), hurt).toBeUndefined();
  expect(told("wonten tatu", [], "ada yang luka")).toBeUndefined();
  const none = { fields: [{ field: "victims", value: "noVictims", quote: "aman semua" }] };
  expect(validateExtraction(none, said("aman semua"), "flood")).not.toHaveProperty("uncounted");
});

test("someone dead or missing told with no figure is told of, and no figure is made up", () => {
  const of = (field: string, value: string, quote: string, message = quote) =>
    validateExtraction({ fields: [{ field, value, quote }] }, said(message), "flood");
  expect(of("dead", "1", "bapak saya sudah berpulang")).toEqual({ ...EMPTY, uncounted: ["dead"] });
  expect(of("missing", "2", "suami dan anak saya belum pulang").uncounted).toEqual(["missing"]);
  expect(of("dead", "1", "kakek umur 70 udah ga ada").uncounted).toEqual(["dead"]);
  // Two or three of them are a figure that can be read two ways.
  expect(of("missing", "3", "ada dua tiga orang hilang")).toEqual({ ...EMPTY, uncounted: ["missing"] });
  expect(of("missing", "5", "ada dua tiga orang hilang").fields).toEqual({});
  expect(of("displacedPeople", "3", "tiga empat orang mengungsi")).toEqual(EMPTY);
  for (const told of [
    of("dead", "0", "bapak saya sehat"),
    of("dead", "1", "sudah berpulang", "bapak saya sehat"),
    of("dead", "1", " ", "bapak saya sehat"),
    of("injured", "1", "bapak saya jatuh"),
    of("dead", "2", "2 orang meninggal"),
  ])
    expect(told).not.toHaveProperty("uncounted");
});
