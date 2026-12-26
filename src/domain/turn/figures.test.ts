import { describe, expect, test } from "vitest";
import { msOfWork, timedTest } from "../../testing/timed";
import { draft, floodSummary, next, placed, story, tapped, unknown } from "../../testing/turn";
import type { Extraction, QuotedValue } from "../extraction";
import type { FieldState, FieldStates } from "../fieldState";
import { figurePutRight, tellsByNow, tellsOfDead, tellsOfDeadAlone, tellsOfLostAlone } from "./figures";
import { answeredFor } from "./freeText";

const count = (figure: number, quote: string, translation: string | null = null): QuotedValue => ({
  kind: "count",
  count: figure,
  quote,
  translation,
});
const held = (value: number, quote = "w"): FieldState => ({ state: "value", value, origin: "quote", quote });
const none: FieldState = { state: "none", origin: "quote", quote: "tidak ada yang meninggal" };

describe("a figure put right with nothing said of what it counts", () => {
  test.each([
    ["eh salah bukan 3 tapi 5", 5],
    ["Bukan 3 orang, tapi 5 orang pak", 5],
    ["bukan tiga melainkan dua belas", 12],
    ["bukan 3, 5", 5],
    ["maaf 5 bukan 3", 5],
    ["ehh yg tadi bukan 3 deng tetapi 5 aja", 5],
    ["harusnya 5, bukan 3", 5],
    ["bukan 3 tapi 0", 0],
    ["bukan 3 tapi 100000", 100_000],
  ])("%s", (words, figure) => {
    expect(figurePutRight(words, { missing: held(3), dead: held(1) })).toEqual({ fieldId: "missing", count: figure });
  });

  test.each([
    "bukan 3",
    "3 tapi 5",
    "bukan tapi 5",
    "bukan 3 tapi rumah roboh",
    "bukan 3 tapi 5 rumah",
    "2 bukan 3 tapi 5",
    "bukan 3 tapi 5 atau 6",
    "bukan 3 atau 4 tapi 5",
    "bukan 3 4 tapi 5",
    "bukan 3 orangtua tapi 5",
    "bukan 3 kakak tapi 5",
    "bukan 3 ribuan tapi 5",
    "bukan 3 beribu tapi 5",
    "bukan 3 tapi 5, bukan 6",
    "bukan 3 tapi 200000",
    "bukan 4 tapi 5",
    "bukan ribu tapi 5",
    "bukan 3 tapi ribu",
  ])("%s: tells of none", (words) => {
    expect(figurePutRight(words, { missing: held(3), dead: held(1) })).toBeNull();
  });

  test("where 3 could be something else too, it is left alone", () => {
    const words = "bukan 3 tapi 5";
    const at = (localTime: string): FieldState => ({
      state: "value",
      value: { kind: "dateTime", localDate: "2026-11-22", localTime, zone: "WIB" },
      origin: "tappedOption",
    });
    const home = (rt: string | null, rw: string | null): FieldState => ({
      state: "value",
      value: { rt, rw },
      origin: "boxEntry",
    });
    const missing = held(3);
    const right = { fieldId: "missing", count: 5 };
    expect(figurePutRight(words, { missing, injured: held(3) })).toBeNull();
    for (const time of ["03:00", "15:30"]) expect(figurePutRight(words, { missing, eventTime: at(time) })).toBeNull();
    expect(figurePutRight("bukan 12 tapi 5", { missing: held(12), eventTime: at("00:10") })).toBeNull();
    expect(figurePutRight(words, { missing, eventTime: at("08:03") })).toEqual(right);
    expect(figurePutRight(words, { missing, eventTime: unknown })).toEqual(right);
    expect(figurePutRight(words, { missing, neighbourhood: home("03", null) })).toBeNull();
    expect(figurePutRight(words, { missing, neighbourhood: home(null, "3") })).toBeNull();
    expect(figurePutRight(words, { missing, neighbourhood: home("1", "2") })).toEqual(right);
    expect(figurePutRight(words, { missing, neighbourhood: unknown })).toEqual(right);
    // People are no houses and no families.
    const houses = { housesHeavy: held(3) };
    expect(figurePutRight(words, houses)).toEqual({ fieldId: "housesHeavy", count: 5 });
    for (const people of ["bukan 3 orang tapi 5", "bukan 3 korban tapi 5 korban"])
      expect(figurePutRight(people, houses)).toBeNull();
    expect(figurePutRight("bukan 3 orang tapi 5", { ...houses, missing })).toEqual(right);
  });

  timedTest("a long line is read at once", () => {
    const work = msOfWork(() => {
      for (const piece of ["bukan ", "bukan 3 tapi ", "3 ", "satu ", ", ", "sekarang ", "meninggal "]) {
        const line = piece.repeat(20_000);
        figurePutRight(line, { missing: held(3) });
        figurePutRight(`bukan ${line}`, { missing: held(3) });
        tellsByNow(line);
        tellsOfDeadAlone(line);
      }
    });
    expect(work).toBeLessThan(3000);
  });

  const { victims: _, ...first } = floodSummary().content.states;
  const settled = {
    ...first,
    victims: tapped("yes"),
    trapped: unknown,
    medicalHelp: unknown,
    missing: held(3, "3 org hilang"),
  };
  const told = (states: FieldStates, words: string, extraction: Partial<Extraction> = {}) =>
    next(draft({ ...placed, ...states }), story(words, extraction)).draft.content.states;

  test("in the chat, on any card, in another language too, and only where nothing else was read", () => {
    const states = { missing: held(3, "3 org hilang") };
    const words = "eh salah bukan 3 tapi 5";
    const right = { state: "value", value: 5, origin: "quote", quote: words };
    expect(told(states, words).missing).toEqual(right);
    const summary = next(draft(settled, { state: "summary" }), story(words)).draft.content.states;
    expect(summary.missing).toEqual(right);
    const javanese = "eh kleru, dudu 3 ning 5";
    expect(told(states, javanese, { correction: true, indonesian: "eh salah, bukan 3 tapi 5" }).missing).toEqual({
      ...right,
      quote: javanese,
      translation: "eh salah, bukan 3 tapi 5",
    });
    const fields = { injured: count(5, "5") };
    expect(told(states, words, { fields })).toMatchObject({ missing: { value: 3 }, injured: { value: 5 } });
    // "Kami bukan 3 ..." that corrects nothing is a story.
    expect(told(states, "3 tapi 5").missing).toMatchObject({ value: 3 });
  });
});

describe("how many there are by now", () => {
  const told = (states: FieldStates, words: string, fields: Extraction["fields"], indonesian: string | null = null) =>
    next(draft({ ...placed, hazardType: tapped("flood"), ...states }), story(words, { fields, indonesian })).draft
      .content.states;

  test("a higher figure of the dead, the missing or the hurt takes the place of the one told before", () => {
    for (const words of [
      "skrg yg meninggal udah 3",
      "update 3 meninggal",
      "info terbaru 3 orang meninggal",
      "data terbaru meninggal 3",
      "saat ini 3 orang meninggal",
    ])
      for (const id of ["dead", "missing", "injured"] as const)
        for (const before of [held(1), held(2), none, unknown])
          expect(told({ [id]: before }, words, { [id]: count(3, words) })[id]).toMatchObject({
            value: 3,
            quote: words,
          });
    expect(told({ dead: held(1) }, "3 died", { dead: count(3, "3 died") }, "sekarang 3 meninggal").dead).toMatchObject({
      value: 3,
    });
  });

  test("and no lower one, no none, none without a word of now, none of houses, and no more of them", () => {
    const one = { dead: held(3) };
    for (const [figure, words] of [
      [3, "sekarang 3 meninggal"],
      [2, "sekarang 2 meninggal"],
      [0, "sekarang tidak ada yang meninggal"],
      [5, "5 meninggal"],
      [5, "sekarang tambah 5 orang meninggal lagi"],
    ] as const)
      expect(told(one, words, { dead: count(figure, words) }).dead, words).toEqual(held(3));
    expect(told({ dead: unknown }, "sudah nihil", { dead: count(0, "sudah nihil") }).dead).toEqual(unknown);
    const others = "sekarang 3 meninggal, yang hilang tidak ada";
    expect(told({ missing: held(2) }, others, { missing: count(0, others) }).missing).toEqual(held(2));
    const houses = "sekarang 5 rumah roboh";
    expect(told({ housesHeavy: held(3) }, houses, { housesHeavy: count(5, houses) }).housesHeavy).toEqual(held(3));
  });

  test.each([
    "sekarang 3",
    "skrg 3",
    "skr 3",
    "sudah 3",
    "Udah 3",
    "udh 3",
    "sdh 3",
    "jadi 3",
    "menjadi 3",
    "jd 3",
    "total 3",
    "totalnya 3",
    "update 3 meninggal",
    "info terbaru 3 orang meninggal",
    "data terbaru meninggal 3",
    "saat ini 3 orang meninggal",
    "data terkini 3",
    "info terakhir 3",
    "kini 3",
  ])("%s says so", (words) => {
    expect(tellsByNow(words)).toBe(true);
  });

  test("the SI is asked for them again", () => {
    const states = { hazardType: tapped("flood"), victims: tapped("yes"), dead: held(1), missing: none, injured: none };
    const content = draft(states).content;
    expect(answeredFor(content, "skrg yg meninggal udah 3")).toEqual({
      hazardType: tapped("flood"),
      victims: tapped("yes"),
    });
    // And for those nobody was counted of, whatever the words are.
    expect(answeredFor(content, "yg meninggal 3")).toEqual({
      hazardType: tapped("flood"),
      victims: tapped("yes"),
      dead: held(1),
    });
    // And whether anyone is trapped or ill, or the slope moves, unless that is what is held.
    const calm = { trapped: unknown, medicalHelp: none, currentState: tapped("over"), waterDepth: tapped("knee") };
    const danger = {
      trapped: tapped("heardOf"),
      medicalHelp: tapped("suddenIllness"),
      currentState: tapped("growing"),
    };
    expect(answeredFor(draft(calm).content, "air naik")).toEqual({ waterDepth: tapped("knee") });
    expect(answeredFor(draft(danger).content, "air naik")).toEqual(danger);
  });
});

describe("the dead", () => {
  const states = { trapped: tapped("seen"), victims: tapped("yes"), dead: held(4, "4 org meninggal") };
  const nobody = (quote: string, translation: string | null = null): Extraction["fields"] => ({
    victims: { kind: "options", optionIds: ["noVictims"], quote, translation },
  });
  const told = (from: FieldStates, words: string, fields: Extraction["fields"], extra: Partial<Extraction> = {}) =>
    next(draft({ ...placed, hazardType: tapped("flood"), ...from }), story(words, { fields, ...extra })).draft.content
      .states;

  test("nobody died, read as nobody hurt, is a none of the dead alone", () => {
    const words = "yang meninggal ga ada, yg 4 tadi salah";
    const quote = "yang meninggal ga ada";
    const right = told(states, words, nobody(quote), { correction: true });
    expect(right).toMatchObject({
      dead: { state: "none", quote },
      victims: { value: "yes" },
      trapped: { value: "seen" },
    });
    // Its own figure of the dead stands.
    const both = told(states, words, { dead: count(2, "2 meninggal"), ...nobody(quote) }, { correction: true });
    expect(both.dead).toMatchObject({ value: 2 });
    // Told on the way, before and after a figure of theirs.
    expect(told({}, quote, nobody(quote))).toMatchObject({ dead: { state: "none" } });
    expect(told({}, quote, nobody(quote)).victims).toBeUndefined();
    expect(told({ dead: held(4) }, quote, nobody(quote)).dead).toEqual(held(4));
    const english = told(states, "wrong, nobody", nobody("nobody", "tidak ada yang meninggal"), {
      correction: true,
      indonesian: "salah, tidak ada yang meninggal",
    });
    expect(english).toMatchObject({ dead: { state: "none", quote: "nobody" }, victims: { value: "yes" } });
    // Any other answer that quotes such words is its own.
    expect(told({}, quote, { missing: count(0, quote) })).toMatchObject({ missing: { state: "none" } });
    expect(told({}, quote, { missing: count(0, quote) }).dead).toBeUndefined();
    const yes = {
      victims: { kind: "options", optionIds: ["yes"], quote: "ada yang meninggal", translation: null },
    } as const;
    expect(told({}, "ada yang meninggal", yes).victims).toMatchObject({ value: "yes" });
    expect(told({}, "ada yang meninggal", yes).dead).toBeUndefined();
    const all = "salah, ga ada korban";
    const { trapped: _, ...untrapped } = states;
    // With four told dead, nobody hurt takes no Ya back; with nobody told in danger it does.
    const kept = { victims: { value: "yes" }, dead: { value: 4 } };
    expect(told(untrapped, all, nobody(all), { correction: true })).toMatchObject(kept);
    const { dead: __, ...hurt } = untrapped;
    expect(told(hurt, all, nobody(all), { correction: true })).toMatchObject({ victims: { state: "none" } });
  });

  test.each([
    ["yang meninggal ga ada", true],
    ["tidak ada korban jiwa", true],
    ["tidak ada korban meninggal", true],
    ["tidak ada korban", false],
    ["tidak ada korban, tidak ada yang meninggal", false],
    ["tidak ada yang meninggal atau luka", false],
    ["tidak ada yang meninggal, semua selamat", false],
    ["tidak ada yang hanyut", false],
  ])("%s: of the dead alone, %s", (words, alone) => {
    expect(tellsOfDeadAlone(words)).toBe(alone);
  });

  test("nobody died, told before, is not taken back by a figure of those swept away", () => {
    const swept = "iwang tiang, ane anyud tuah dadua boya telu";
    const quote = "anyud tuah dadua boya telu";
    const fields = { dead: count(2, quote, "yang hanyut dan meninggal dua orang, bukan tiga") };
    for (const words of [swept, `${swept}, sing ada ane mati`])
      expect(told({ dead: none, missing: held(3) }, words, fields, { correction: true })).toMatchObject({
        dead: none,
        missing: { value: 3 },
      });
    // Where no none was told, or it is the word for one, the figure stands.
    for (const dead of [undefined, held(1)])
      expect(told(dead ? { dead } : {}, swept, fields, { correction: true }).dead).toMatchObject({ value: 2 });
    const died = "sing mati dadua";
    expect(told({ dead: none }, died, { dead: count(2, died) }, { correction: true }).dead).toMatchObject({ value: 2 });
    // A figure quoted with no word beside it is of what the message says.
    for (const [words, taken] of [
      ["salah, yang mati 2", true],
      ["salah, yang hanyut 2", false],
    ] as const)
      expect(told({ dead: none }, words, { dead: count(2, "2") }, { correction: true }).dead?.state).toBe(
        taken ? "value" : "none",
      );
    expect(told({ dead: none }, "ralat, nihil", { dead: count(0, "nihil") }, { correction: true }).dead).toMatchObject({
      quote: "nihil",
    });
    expect(
      told({ injured: none }, "salah, 2 luka", { injured: count(2, "2 luka") }, { correction: true }).injured,
    ).toMatchObject({ value: 2 });
  });

  test.each([
    "maninggal",
    "meningal",
    "mate",
    "death",
    "meninggalnya 2",
    "meuninggai",
    "ninggal",
    "seda",
    "matek",
    "matey",
    "md 2",
    "jenasah",
    "korban jiwa",
    "deaths 2",
    "maningga",
    "mninggal",
    "meniggal",
    "menewaskan 2",
    "passed away",
    "tidak bernyawa",
    "ga tertolong",
  ])("%s tells of one", (words) => {
    expect(tellsOfDead(words)).toBe(true);
    expect(tellsOfDead(`x${words}`)).toBe(false);
  });

  test("words that only begin like one do not", () => {
    for (const words of ["materi", "meninggalkan rumah", "sedang", "gugurlah", "anyud", "tertolong", "bernyawa"])
      expect(tellsOfDead(words)).toBe(false);
  });

  test("words of those swept away or missing, and of nobody dead", () => {
    for (const words of [
      "ane anyud dadua",
      "2 HANYUT",
      "dua kahanyut",
      "hanyuik duo",
      "palid dua",
      "kintir 2",
      "keli 2",
      "2 terseret",
      "2 kebawa arus",
      "2 tenggelam",
      "leungit dua",
      "2 ilang",
      "2 hilang",
      "2 missing",
      "2 swept away",
      "2 washed away",
      "ical 2",
    ])
      expect(tellsOfLostAlone(words), words).toBe(true);
    for (const words of ["2 hanyut, mati", "2 orang", "menghilangkan", "vertical", "kelilipan", "seret"])
      expect(tellsOfLostAlone(words), words).toBe(false);
  });
});

describe("short words on the summary", () => {
  test("with a figure in them join the story", () => {
    const words = (text: string) => {
      const { chronology } = next(floodSummary(), story(text)).draft.content.states;
      return chronology?.state === "value" && (chronology.value as { readonly note: string | null }).note;
    };
    expect(words("tambah 2")).toBe("tambah 2.");
    expect(words("rt 05 rw 02")).toBe("rt 05 rw 02.");
    expect(words("di rw")).toBeNull();
  });
});
