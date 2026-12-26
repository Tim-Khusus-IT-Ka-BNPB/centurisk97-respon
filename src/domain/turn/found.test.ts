import { describe, expect, test } from "vitest";
import { draft, floodSummary, next, placed, story, tapped, unknown } from "../../testing/turn";
import type { Extraction, QuotedValue } from "../extraction";
import type { FieldState, FieldStates } from "../fieldState";
import { lifeAtRiskOf } from "../triage";
import type { DraftContent } from "./content";
import {
  foundOf,
  isOfDanger,
  isOfMissing,
  onlyMissing,
  saysAllBack,
  saysAllFound,
  saysAllSafe,
  saysFound,
  saysNoneLost,
} from "./found";

const count = (figure: number, quote: string): QuotedValue => ({
  kind: "count",
  count: figure,
  quote,
  translation: null,
});
const quoted = (value: number | string, quote: string): FieldState => ({
  state: "value",
  value,
  origin: "quote",
  quote,
});
const MISSING = { missing: quoted(3, "3 org hanyut di sungai"), victims: quoted("yes", "3 org hanyut di sungai") };

describe("the missing who are found", () => {
  test.each([
    [
      "alhamdulillah yg hilang 3 udah ketemu selamat semua, air udah surut",
      "alhamdulillah yg hilang 3 udah ketemu selamat semua",
    ],
    ["3 org yg ilang tadi udah balik ke rumah", "3 org yg ilang tadi udah balik ke rumah"],
    ["yang ilang tiga udah pulang", "yang ilang tiga udah pulang"],
    ["yg hilang udah kembali 3 org", "yg hilang udah kembali 3 org"],
    ["yg hilang 3 udah muncul", "yg hilang 3 udah muncul"],
    ["3 orang yg ilang ditemukan selamat jam 2", "3 orang yg ilang ditemukan selamat jam 2"],
    ["air surut! 3 yg hilang diketemukan tim sar", "3 yg hilang diketemukan tim sar"],
    ["3 yg hilang ditemukan oleh relawan", "3 yg hilang ditemukan oleh relawan"],
  ])("%s: all of them", (words, all) => {
    expect(foundOf(words, 3)).toEqual({ all });
    expect(saysFound(words)).toBe(true);
  });

  test.each([
    ["1 nya udah ketemu tapi udah ga ada", [1]],
    ["udah ketemu satu", [1]],
    ["dari 3 yang hilang 2 sudah ditemukan", [3, 2]],
    ["2 ketemu, 1 belum", [2]],
    ["2 ketemu dan 1 belum", [2]],
    ["1 belum ketemu tapi 2 udah ketemu", [2]],
  ])("%s: some of them", (words, some) => {
    expect(foundOf(words, 3)).toEqual({ some: new Set(some) });
  });

  test.each([
    "3 belum ketemu",
    "3 orang tidak ditemukan",
    "3 orang ga ketemu",
    "3 orang masih dicari, ketemu sandalnya",
    "udah ketemu 3, 1 orang belum",
    "3 warga balik ke rumah",
    "yg hilang 3 orang",
    "yang hilang udah ketemu semua",
    "udah ketemu jam 3",
    "ketemu pukul 3.15 di rt 2",
    "ketemu jam3",
    "ketemu jam 12 siang",
    "ketemu 2 jam lalu",
    "ketemu 2jam lalu",
    "udah ketemu 0",
    "udah ketemu 4 orang",
    "ketemu 3 sandal",
    "ditemukan 1 sepatu",
    // Not said of the missing, or said of others beside them.
    "3 orang ditemukan selamat",
    "yg hilang 3 selamat",
    "hilang 3 selamat 1",
    "yg hilang 3 udah ketemu, 4 orang luka",
    "3 yg hilang ketemu tim sar",
    "yg hilang udah ketemu jam3",
    "3 yg hilang udah ketemu sandalnya",
  ])("%s: tells of neither", (words) => {
    expect(foundOf(words, 3)).toBeNull();
    expect(foundOf("ketemu 12 jam lalu", 20)).toBeNull();
  });

  test("words that say so, with or without a figure", () => {
    expect(saysFound("banjir. alhamdulillah udah ketemu pak anaknya selamat")).toBe(true);
    expect(saysFound("udah diketemukan tim sar")).toBe(true);
    for (const words of [
      "anak saya belum ketemu",
      "warga pulang",
      "yang hilang 3",
      "yang hilang 3 selamat",
      "ketemu jejak kaki",
      "ketemu motornya",
      "ketemu 1 petugas",
      "yang lain udah ketemu",
    ])
      expect(saysFound(words), words).toBe(false);
  });

  test("words of the missing alone, and of any other danger beside them", () => {
    for (const words of [
      "2 orang ilang kebawa banjir",
      "adik saya ilang",
      "anak saya hilang",
      "belasan warga hanyut",
      "3 org terseret arus",
      "adik saya belum pulang",
      "adik saya blm juga ketemu",
      "nenek tenggelam",
    ])
      expect(onlyMissing(words), words).toBe(true);
    for (const words of [
      "2 hilang, 3 luka",
      "2 orang hilang, kami di atap tolong",
      "air sepinggang",
      "warga pulang",
      // Whoever is found, these still wait for help.
      "anak saya hanyut, tolong",
      "anak saya hanyut, jemput kami",
      "2 hilang, kami minta dievakuasi",
      "2 hilang, selamatkan kami",
      "2 hilang, evakuasi kami",
      "2 hilang, kami butuh perahu",
      "2 hilang, kami butuh bantuan",
    ])
      expect(onlyMissing(words), words).toBe(false);
    expect(isOfMissing(undefined)).toBe(false);
    expect(isOfMissing(tapped("yes"))).toBe(false);
    expect(isOfMissing(quoted("yes", "anak saya hilang"))).toBe(true);
    const banjar = { state: "value", value: "yes", origin: "quote", quote: "anyud telu" } as const;
    expect(isOfMissing(banjar)).toBe(false);
    expect(isOfMissing({ ...banjar, translation: "hanyut tiga" })).toBe(true);
  });
});

describe("told in the chat", () => {
  const { victims: _, ...first } = floodSummary().content.states;
  const known = { ...first, trapped: unknown, medicalHelp: unknown };
  // The card asks something else, so nothing here is put right.
  const asking = (states: FieldStates, extra: Partial<DraftContent> = {}) => draft({ ...placed, ...states }, {}, extra);
  const summary = (states: FieldStates, extra: Partial<DraftContent> = {}) =>
    draft({ ...known, ...states }, { state: "summary" }, extra);
  const told = (from: ReturnType<typeof draft>, words: string, extraction: Partial<Extraction> = {}) =>
    next(from, story(words, extraction)).draft.content;

  test("all of them, by the figure told before, are missing no more, on any card, unless the SI reads any still missing", () => {
    const words = "alhamdulillah yg hilang 3 udah ketemu selamat semua, air udah surut";
    const quote = "alhamdulillah yg hilang 3 udah ketemu selamat semua";
    const none = { state: "none", origin: "quote", quote };
    const fields = { missing: count(3, "yg hilang 3") };
    for (const from of [asking(MISSING), summary(MISSING)]) {
      expect(told(from, words).states.missing).toEqual(none);
      expect(told(from, words, { fields }).states.missing).toMatchObject({ state: "value", value: 3 });
    }
    // One of one.
    const seorang = "seorang yang hilang sudah ketemu";
    const one = { missing: quoted(1, "seorang hilang") };
    for (const from of [asking(one), summary(one)])
      expect(told(from, seorang).states.missing).toEqual({ ...none, quote: seorang });
    // In another language it quotes the reporter, with its Indonesian beside it.
    expect(
      told(asking(MISSING), "nu leungit tilu tos kapendak", { indonesian: "yang hilang tiga sudah ketemu" }),
    ).toMatchObject({
      states: {
        missing: {
          state: "none",
          origin: "quote",
          quote: "nu leungit tilu tos kapendak",
          translation: "yang hilang tiga sudah ketemu",
        },
      },
    });
    // With nobody told missing before, these words are only the story's.
    for (const some of ["3 orang ditemukan", "0 orang ditemukan"])
      expect(told(asking({}), some).states, some).not.toHaveProperty("missing");
  });

  test("with no figure, a none the SI read is taken on any card where the words say they are found", () => {
    const fields = { missing: count(0, "udah ketemu semua") };
    expect(told(asking(MISSING), "udah ketemu semua", { fields }).states.missing).toMatchObject({ state: "none" });
    // Of the missing alone: nobody dead takes a figure of the dead away only where it puts it right.
    const dead = { dead: quoted(1, "1 meninggal") };
    const alive = { dead: count(0, "ga ada yg meninggal") };
    expect(told(asking(dead), "udah ketemu semua, ga ada yg meninggal", { fields: alive }).states).toMatchObject(dead);
    const denied = { missing: count(0, "tidak ada yang hilang") };
    expect(told(asking(MISSING), "tidak ada yang hilang", { fields: denied }).states.missing).toEqual(MISSING.missing);
    const more = { missing: count(5, "ketemu juga keluarga 5 hilang") };
    expect(told(asking(MISSING), "ketemu juga keluarga 5 hilang", { fields: more }).states.missing).toEqual(
      MISSING.missing,
    );
  });

  test("only some of them leave no figure, never one reckoned, and the Ya stands", () => {
    const words = "1 nya udah ketemu tapi udah ga ada";
    const dead = { dead: count(1, words) };
    for (const from of [asking(MISSING), summary(MISSING)]) {
      const { states } = told(from, words, { fields: dead, lifeAtRisk: true });
      expect(states).not.toHaveProperty("missing");
      expect(states).toMatchObject({ victims: MISSING.victims, dead: { value: 1 } });
      // The figure rang, and two are still missing.
      expect(told(from, "1 nya udah ketemu")).toMatchObject({ lifeHeard: true, heardMissing: true });
    }
    const beside = told(asking(MISSING, { lifeHeard: true }), "1 nya udah ketemu");
    expect(beside).toMatchObject({ lifeHeard: true });
    expect(beside).not.toHaveProperty("heardMissing");
    // A figure read from the words of those found is no figure of the missing; one told of the rest is.
    const wrong = { missing: count(1, "1 nya udah ketemu") };
    expect(told(summary(MISSING), words, { fields: wrong }).states).not.toHaveProperty("missing");
    const rest = { missing: count(2, "2 lagi belum") };
    expect(told(summary(MISSING), "1 udah ketemu, 2 orang belum", { fields: rest }).states.missing).toMatchObject({
      value: 2,
    });
    // What a sent report holds is told to be unsure, by the words that say so; what the news told itself goes.
    const news = (base: FieldStates) =>
      summary(MISSING, { followUp: { ticketNumber: "LA-1", base: { ...known, ...base }, photosLeft: 3 } });
    const unsure = { state: "confirmedUnknown", origin: "quote", quote: words };
    expect(told(news(MISSING), words).states).toMatchObject({ missing: unsure, victims: MISSING.victims });
    expect(told(news(MISSING), words, { fields: wrong }).states.missing).toEqual(unsure);
    // The report rang when it was sent with them. Of more than those, the news rings itself.
    expect(told(news(MISSING), "1 udah ketemu")).not.toHaveProperty("lifeHeard");
    for (const fewer of [{ missing: quoted(2, "2 hilang") }, {}])
      expect(told(news(fewer), "1 udah ketemu")).toMatchObject({ lifeHeard: true, heardMissing: true });
    expect(told(news(MISSING), "1 udah ketemu, 2 orang belum", { fields: rest }).states.missing).toMatchObject({
      value: 2,
    });
    expect(told(news({}), words).states).not.toHaveProperty("missing");
    const sunda = told(news(MISSING), "hiji geus kapendak", { indonesian: "satu sudah ketemu" });
    expect(sunda.states.missing).toEqual({
      state: "confirmedUnknown",
      origin: "quote",
      quote: "hiji geus kapendak",
      translation: "satu sudah ketemu",
    });
  });

  test("words that nobody is missing, which put it right", () => {
    for (const words of ["ga ada yg ilang", "ternyata tidak hilang", "bukan hilang", "tidak ada satu pun yang hanyut"])
      expect(saysNoneLost(words), words).toBe(true);
    for (const words of ["yang hilang tidak ada kabar", "tidak ada yang luka, 1 hilang", "hilang"])
      expect(saysNoneLost(words), words).toBe(false);
  });

  test("the Ya told of them alone is asked once more, and what was heard of them alone rings no longer", () => {
    const first = told(asking({}), "2 orang ilang kebawa banjir", {
      fields: { missing: count(2, "2 orang ilang kebawa banjir") },
      lifeAtRisk: true,
    });
    expect(first).toMatchObject({ lifeHeard: true, heardMissing: true, states: { victims: { value: "yes" } } });
    const again = told(draft(first.states, {}, first), "adik saya belum pulang juga", { lifeAtRisk: true });
    expect(again).toMatchObject({ lifeHeard: true, heardMissing: true });
    const fields = { missing: count(0, "udah ketemu semua") };
    const over = next(
      summary(first.states, { ...first, states: { ...known, ...first.states } }),
      story("yg ilang tadi udah ketemu semua selamat", { fields }),
    );
    expect(over.question).toEqual({ kind: "choice", fieldId: "victims" });
    expect(over.draft.content.states).not.toHaveProperty("victims");
    expect(over.draft.content).not.toHaveProperty("lifeHeard");
    expect(over.draft.content).not.toHaveProperty("heardMissing");
  });

  test("when they were found is not when it happened", () => {
    for (const words of [
      "yg ilang tadi udah ketemu semua",
      "yg hilang 3 udah ketemu tadi pagi jam 7",
      "yg hilang udah ketemu tadi jam 11 siang",
    ]) {
      const { states, timeRead } = told(draft(MISSING, { state: "place" }), words);
      expect(states.eventTime, words).toBeUndefined();
      expect(timeRead).toBeUndefined();
    }
    const date = { value: { kind: "dateOnly", localDate: "2026-11-23" } };
    expect(told(asking(MISSING), "kejadiannya tadi pagi").states.eventTime).toMatchObject(date);
    // Told in one breath with those who are, it is.
    expect(told(asking({}), "banjir tadi, yg hilang udah ketemu").states.eventTime).toMatchObject(date);
  });

  test("nothing else told of danger is taken back with them", () => {
    const fields = { missing: count(0, "udah ketemu semua") };
    const words = "yg ilang tadi udah ketemu semua";
    const heard = { lifeHeard: true, heardMissing: true } as const;
    const later = (states: FieldStates, extra: Partial<DraftContent> = heard, extraction: Partial<Extraction> = {}) =>
      told(summary({ ...MISSING, ...states }, extra), words, { fields, ...extraction });
    // The message itself tells of another danger.
    expect(later({}, heard, { lifeAtRisk: true })).toMatchObject({
      lifeHeard: true,
      states: { victims: MISSING.victims },
    });
    // Someone dead, hurt or trapped, tapped or told.
    for (const other of [
      { dead: quoted(1, "1 meninggal") },
      { injured: quoted(2, "2 luka") },
      { trapped: tapped("seen") },
      { medicalHelp: tapped("both") },
    ])
      expect(later(other)).toMatchObject({ ...heard, states: { victims: MISSING.victims } });
    // A Ya told of others too, or tapped.
    const many = quoted("yes", "banyak korban, 3 hilang");
    expect(later({ victims: many })).toMatchObject({ ...heard, states: { victims: many } });
    expect(later({ victims: tapped("yes") })).toMatchObject({ ...heard, states: { victims: tapped("yes") } });
    // Another danger heard before: the Ya is asked again, and it still rings.
    const stillHeard = later({}, { lifeHeard: true });
    expect(stillHeard).toMatchObject({ lifeHeard: true });
    expect(stillHeard.states).not.toHaveProperty("victims");
    // With no Ya to take back, only what was heard goes.
    const none = { state: "none", origin: "tappedOption" } as const;
    const tappedNone = later({ victims: none });
    expect(tappedNone.states.victims).toEqual(none);
    expect(tappedNone).not.toHaveProperty("lifeHeard");
    const noneOfThem = { state: "none", origin: "quote", quote: "ga ada yang hilang" } as const;
    expect(later({ victims: noneOfThem }).states.victims).toEqual(noneOfThem);
    const { victims: _, ...untold } = MISSING;
    expect(told(summary(untold, heard), words, { fields })).not.toHaveProperty("lifeHeard");
    // With no figure told of them, words that some are found leave the rest in doubt.
    const dozens = { victims: quoted("yes", "belasan warga hanyut") };
    expect(told(summary(dozens, heard), "2 orang ketemu")).toMatchObject({ ...heard, states: dozens });
    // "Tidak ada yang hilang" is not that they are found, unless it puts right what was told.
    const denied = { fields: { missing: count(0, "tidak ada yang hilang") } };
    const plain = summary({ ...MISSING }, heard);
    expect(told(plain, "tidak ada yang hilang", denied)).toMatchObject({
      ...heard,
      states: { victims: MISSING.victims },
    });
    const corrected = told(plain, "ralat, tidak ada yang hilang", denied);
    expect(corrected.states).not.toHaveProperty("victims");
    expect(corrected).not.toHaveProperty("lifeHeard");
    // Nor are words that leave them missing.
    expect(told(plain, "air sudah surut")).toMatchObject({ ...heard, states: MISSING });
  });

  test("a danger heard beside or after them is not of them alone", () => {
    const heard = (words: string, content: Partial<DraftContent> = {}) =>
      told(asking({}, content), words, { lifeAtRisk: true });
    expect(heard("anak saya hilang")).toMatchObject({ lifeHeard: true, heardMissing: true });
    expect(heard("anak saya hilang, kami di atap tolong")).not.toHaveProperty("heardMissing");
    expect(heard("perahu kami mesinnya mati", { lifeHeard: true, heardMissing: true })).toMatchObject({
      lifeHeard: true,
    });
    expect(heard("perahu kami mesinnya mati", { lifeHeard: true, heardMissing: true })).not.toHaveProperty(
      "heardMissing",
    );
    expect(heard("anak saya hilang", { lifeHeard: true })).not.toHaveProperty("heardMissing");
    // Words that tell of no danger leave it as it was.
    expect(told(asking({}, { lifeHeard: true, heardMissing: true }), "air keruh")).toMatchObject({
      lifeHeard: true,
      heardMissing: true,
    });
    const calm = told(asking({}), "air keruh");
    for (const flag of ["lifeHeard", "heardMissing"]) expect(calm).not.toHaveProperty(flag);
  });

  test("news that they are found asks whether anyone is hurt, and so does an emergency not sent yet", () => {
    const base = { ...known, ...MISSING };
    const followUp = { ticketNumber: "LA-1", base, photosLeft: 3 };
    const words = story("yg hilang 3 udah ketemu selamat semua");
    const news = next(summary(MISSING, { followUp }), words);
    expect(news.question).toEqual({ kind: "choice", fieldId: "victims" });
    const answered = next(news.draft, {
      kind: "answer",
      answer: { optionIds: ["noVictims"], values: {} },
      village: null,
    });
    expect(answered.question).toEqual({ kind: "summary" });
    expect(answered.draft.content.states).toMatchObject({ victims: { state: "none" }, missing: { state: "none" } });
    const emergency = summary(MISSING, { emergency: { victims: "yes" } });
    const calm = next(emergency, words);
    expect(calm.draft.content.emergency).toEqual({ victims: null });
    expect(calm.question).toEqual({ kind: "emergencyVictims" });
    expect(next(emergency, story("air surut")).draft.content.emergency).toEqual({ victims: "yes" });
  });
});

describe("everyone is safe", () => {
  test.each([
    "semua sudah selamat, sudah dievakuasi",
    "alhamdulillah semuanya sudah selamat pak",
    "semua warga udah dievakuasi",
    "semua org sdh ngungsi",
    "semua sudah dalam keadaan selamat",
    "sudah selamat semua",
    "sudah diselamatkan semuanya",
    "Semua sudah aman, terima kasih banyak.",
    "tidak ada korban, semua sudah selamat dan aman",
  ])("%s", (words) => {
    expect(saysAllSafe(words)).toBe(true);
  });

  test.each([
    "sudah dievakuasi",
    "semua warga dievakuasi",
    "semua mau dievakuasi",
    "kami semua sudah aman",
    "keluarga saya semua sudah selamat",
    "keluarganya aman semua",
    "rumah semua aman",
    "semua rumah aman",
    "semua selamat kecuali nenek",
    "semua selamat sisa nenek",
    "doa semua selamat",
    "apa semua selamat",
    "semua sudah dievakuasi, tinggal 2 orang",
    "yang lain semua selamat",
    "semua sudah keluar, nenek masih di dalam",
    "semua sudah keluar, bapak belum",
    "semoga semua selamat",
    "tolong biar semua selamat",
    "apakah semua selamat",
    "semua sudah selamat?",
    "warga semuanya ga selamat",
    "semua dalam keadaan selamat",
    "selamat semua",
    "kami di posko. Semua sudah aman",
    "semua sudah dievakuasi, air masih tinggi",
    "tidak ada korban, semua selamat",
    "tidak ada korban",
    "semua sudah ketemu",
    "tidak ada lagi yang terjebak",
  ])("not in %s", (words) => {
    expect(saysAllSafe(words)).toBe(false);
  });

  test("a long line is read at once", () => {
    const begun = performance.now();
    for (const word of [
      "semua ",
      "semua sudah ",
      "sudah ",
      "sudah semua ",
      "sudah selamat dan ",
      "semua warga orang ",
      "selamat ",
      "tidak ada ",
      "tidak ada yang korban ",
      "tidak ada korban dan hilang ",
      "tidak hilang ",
      "ditemukan oleh tim ",
      "yang hilang 3 ketemu ",
    ])
      for (const line of [word.repeat(4000), `sudah ${word.repeat(4000)}`, `tidak ada ${word.repeat(4000)}`]) {
        saysAllSafe(line);
        saysAllBack(line);
        saysNoneLost(line);
        saysAllFound(line, 3);
      }
    expect(performance.now() - begun).toBeLessThan(500);
  });

  test("a Ya told of a danger alone, and one that tells of someone hurt", () => {
    expect(isOfDanger(quoted("yes", "nenek terjebak di atap"))).toBe(true);
    expect(isOfDanger(quoted("yes", "nenek terjebak dan luka"))).toBe(false);
    const banjar = { state: "value", value: "yes", origin: "quote", quote: "nini tejabak", translation: "" } as const;
    expect(isOfDanger({ ...banjar, translation: "nenek terjebak dan luka" })).toBe(false);
    expect(isOfDanger(tapped("yes"))).toBe(false);
    expect(isOfDanger(undefined)).toBe(false);
  });
});

describe("a danger told, and whether it is over", () => {
  const told = (from: Partial<DraftContent>, words: string, extraction: Partial<Extraction> = {}) =>
    next(
      draft({ ...placed, ...from.states }, {}, { ...from, states: { ...placed, ...from.states } }),
      story(words, extraction),
    ).draft.content;
  const rings = ({ states, lifeHeard }: DraftContent) => lifeAtRiskOf(states, false, lifeHeard === true);
  const none = (quote: string, translation: string | null = null): Pick<Extraction, "fields"> => ({
    fields: { victims: { kind: "options", optionIds: ["noVictims"], quote, translation } },
  });
  const plea = "tolong evakuasi kami air sudah sedada";
  const begun = told({}, plea, { lifeAtRisk: true });

  test("a plea rings though nobody is hurt yet, and a flood told of with nobody hurt does not", () => {
    const words = `${plea}, belum ada korban`;
    const both = told({}, words, { lifeAtRisk: true, ...none("belum ada korban") });
    expect(both.states.victims).toMatchObject({ state: "none" });
    expect(rings(both)).toBe(true);
    expect(rings(told({}, "banjir sepinggang, ga ada korban", none("ga ada korban")))).toBe(false);
  });

  test("it is over once later words say that all are safe, and not by nobody hurt", () => {
    expect(rings(begun)).toBe(true);
    // With the SI off too.
    expect(rings(told(begun, "semua sudah selamat, sudah dievakuasi"))).toBe(false);
    for (const [words, translation] of [
      ["aman pak, ga ada korban", null],
      ["nu cilaka euweuh", "tidak ada yang celaka"],
    ] as const) {
      const unhurt = told(begun, words, none(words, translation));
      expect(unhurt.states.victims).toMatchObject({ state: "none" });
      expect(rings(unhurt), words).toBe(true);
    }
  });

  test("it still rings where they say less, or tell of another", () => {
    const tapped = { state: "none", origin: "tappedOption" } as const;
    expect(rings({ ...begun, states: { ...begun.states, victims: tapped } })).toBe(true);
    for (const [words, extraction] of [
      ["air mulai surut", {}],
      // So far, and of the dead alone.
      ["blm ada korban", none("blm ada korban")],
      ["ga ada korban jiwa", none("ga ada korban jiwa")],
      ["acan aya korban", none("acan aya korban", "belum ada korban")],
      [
        "ada korban",
        { fields: { victims: { kind: "options", optionIds: ["yes"], quote: "ada korban", translation: null } } },
      ],
      // The SI hears someone in them, or their own words do.
      ["semua sudah selamat, ada korban", { lifeAtRisk: true }],
      ["semua sudah selamat, 1 meninggal", {}],
      ["ga ada korban, 1 hanyut", none("ga ada korban")],
    ] as const)
      expect(rings(told(begun, words, extraction as Partial<Extraction>)), words).toBe(true);
  });

  test("a Ya told of the danger stands until all are safe, and is then asked once more, as is who is trapped", () => {
    const quote = "nenek saya terjebak di atap";
    const held = { victims: quoted("yes", quote), trapped: quoted("seen", quote) };
    const caught: Partial<DraftContent> = { states: held, lifeHeard: true };
    // "Keluarga kami aman" may be said beside a neighbour who is not.
    const ours = told(caught, "keluarga kami ga ada korban", none("keluarga kami ga ada korban"));
    expect(ours).toMatchObject({ lifeHeard: true, states: held });
    const words = "semua sudah selamat, sudah dievakuasi";
    const over = told(caught, words);
    expect(over).not.toHaveProperty("lifeHeard");
    expect(over.states).not.toHaveProperty("victims");
    expect(over.states.trapped).toEqual({ state: "none", origin: "quote", quote: words });
    expect(rings(over)).toBe(false);
    const sunda = told(caught, "kabeh geus salamet", { indonesian: "semua sudah selamat" });
    expect(sunda.states.trapped).toEqual({
      state: "none",
      origin: "quote",
      quote: "kabeh geus salamet",
      translation: "semua sudah selamat",
    });
    // Someone hurt, missing or dead stays told, and rings by that.
    for (const other of [{ injured: quoted(2, "2 luka") }, { missing: quoted(1, "1 hanyut") }]) {
      const left = told({ states: { ...held, ...other }, lifeHeard: true }, words);
      expect(left.states).toMatchObject({ victims: held.victims, ...other });
      expect(rings(left)).toBe(true);
    }
    const hurt = { ...held, victims: quoted("yes", "nenek terjebak dan luka") };
    expect(told({ states: hurt, lifeHeard: true }, words).states.victims).toEqual(hurt.victims);
    // Tapped, with no danger heard in words, too.
    expect(
      told({ states: { trapped: { ...held.trapped, origin: "tappedOption" } as FieldState } }, words),
    ).toMatchObject({
      states: { trapped: { state: "none", quote: words } },
    });
    // Whatever the danger was: steps read from the story later may still tell of it.
    const swept = told({ lifeHeard: true }, words).states.trapped;
    expect(swept).toEqual({ state: "none", origin: "quote", quote: words });
    expect(told({}, words).states).not.toHaveProperty("trapped");
    // Nobody known to be trapped says it already.
    const known = { ...held, trapped: { state: "none", origin: "tappedOption" } as const };
    expect(told({ states: known, lifeHeard: true }, words).states.trapped).toEqual(known.trapped);
  });
});
