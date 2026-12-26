import { describe, expect, test } from "vitest";
import { draft, floodSummary, next, placed, story, tapped, unknown } from "../../testing/turn";
import type { Extraction, QuotedValue } from "../extraction";
import type { FieldState, FieldStates } from "../fieldState";
import { figurePutRight, tellsByNow } from "./figures";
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

  test("a long line is read at once", () => {
    const start = performance.now();
    for (const piece of ["bukan ", "bukan 3 tapi ", "3 ", "satu ", ", ", "sekarang ", "meninggal "]) {
      const line = piece.repeat(20_000);
      figurePutRight(line, { missing: held(3) });
      figurePutRight(`bukan ${line}`, { missing: held(3) });
      tellsByNow(line);
    }
    expect(performance.now() - start).toBeLessThan(3000);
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
    const words = "skrg yg meninggal udah 3";
    for (const id of ["dead", "missing", "injured"] as const)
      for (const before of [held(1), none, unknown])
        expect(told({ [id]: before }, words, { [id]: count(3, words) })[id]).toMatchObject({ value: 3, quote: words });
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
    expect(answeredFor(content, "yg meninggal 3")).toBe(states);
  });
});
