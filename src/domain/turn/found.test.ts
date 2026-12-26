import { describe, expect, test } from "vitest";
import { count, told } from "../../testing/danger";
import { msOfWork, timedTest } from "../../testing/timed";
import { draft, floodSummary, next, placed, story, tapped, unknown } from "../../testing/turn";
import type { FieldState, FieldStates } from "../fieldState";
import type { DraftContent } from "./content";
import { foundOf, saysFound, saysLost, saysNoneLost } from "./found";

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
    ["air surut! yang ilang tiga udah pulang", "yang ilang tiga udah pulang"],
    ["yang hilang udah ketemu semua", "yang hilang udah ketemu semua"],
    ["yg hilang 3 udah ketemu, 4 orang luka", "yg hilang 3 udah ketemu"],
    ["ketiganya sudah ditemukan", "ketiganya sudah ditemukan"],
    ["tiga-tiganya udah pulang", "tiga-tiganya udah pulang"],
    ["puji tuhan, semuanya telah diketemukan pak, terima kasih banyak", "semuanya telah diketemukan pak"],
    ["udh ketemu pak", "udh ketemu pak"],
    ["semuanya udah pulang pak", "semuanya udah pulang pak"],
    ["orang yang hilang udah pulang", "orang yang hilang udah pulang"],
    ["orang yg ilang udah pulang", "orang yg ilang udah pulang"],
    ["3 orang udah pulang semua", "3 orang udah pulang semua"],
    ["semua orang udah ketemu", "semua orang udah ketemu"],
    ["yang ilang semua orang udah pulang", "yang ilang semua orang udah pulang"],
    ["sdh ketemu\nair surut", "sdh ketemu"],
    ["udah ketemu. ga ada yang luka", "udah ketemu"],
  ])("%s: all of them", (words, all) => {
    expect(foundOf(words, 3)).toEqual({ all });
    expect(saysFound(words)).toBe(true);
  });

  test.each([
    ["udah ketemu satu orang", [1]],
    ["yang 1nya udah ketemu", [1]],
    ["keduanya udah pulang", [2]],
    ["dua duanya udah ketemu", [2]],
    ["yang 1 sudah ketemu", [1]],
    ["1 dari 3 udah ketemu", [1, 3]],
    ["dari 3 yang hilang 2 sudah ditemukan", [3, 2]],
    ["sudah ketemu 1 dari 3, 2 belum", [1, 3]],
    ["semua sudah ketemu, 2 sudah pulang", [2]],
    ["2 orang udah pulang", [2]],
  ])("%s: some of them", (words, some) => {
    expect(foundOf(words, 3)).toEqual({ some: new Set(some) });
    for (const twelve of ["yang 12 orang udah ketemu", "yang 12nya udah ketemu"])
      expect(foundOf(twelve, 20)).toEqual({ some: new Set([12]) });
  });

  test.each([
    // Not said plainly to be so by now.
    "3 orang yg ilang ditemukan selamat jam 2",
    "3 yg hilang diketemukan tim sar",
    "yg hilang 3 udah muncul",
    "2 ketemu, 1 belum",
    "semoga yang hilang 3 cepat ketemu",
    "semoga 1 aja ketemu pak",
    "sudah jam 3 ketemu",
    "sudah mau pulang",
    // With more in the clause: of whom, by whom, when or what.
    "3 org yg ilang tadi udah balik ke rumah",
    "3 yg hilang udah ketemu sandalnya",
    "yang laki2 udah ketemu",
    "yang ketiga udah ketemu",
    "anaknya udah ketemu",
    "yang lain udah ketemu",
    "budi udah ketemu",
    "udah ketemu 1 pak meninggal",
    "udah ketemu jam 3",
    "yg hilang udah ketemu jam3",
    "1 belum ketemu tapi 2 udah ketemu",
    // Found, and dead.
    "1 nya udah ketemu tapi udah ga ada",
    "1 udah ketemu, tapi ga ketolong",
    "udah ketemu pak, udah ga ada",
    "udah ketemu pak, cuma badannya kaku",
    "udah ketemu pak... udah ga ada",
    // Not all of them, and nobody says how many.
    "yang hilang sudah ketemu, 1 lagi belum",
    "udah ketemu, sisanya dicari",
    ...["sebagian", "separuh", "separo", "separoh", "adiknya blum", "adiknya belom", "adiknya blm", "ibunya lom"].map(
      (rest) => `udah ketemu, ${rest}`,
    ),
    ...[
      "sisa bapak",
      "kecuali nenek",
      "tinggal nenek",
      "ibunya dicari",
      "masih cari ibunya",
      "warga mencari ibunya",
    ].map((rest) => `udah ketemu, ${rest}`),
    ...["masih nyari ibunya", "baru anaknya", "yang satu lagi tidak ada kabar"].map((rest) => `udah ketemu, ${rest}`),
    "udah ketemu 3, 1 orang belum",
    // The helpers went home, and the search goes on.
    "orang orang sudah pulang semua, pencarian lanjut besok",
    "semua orang sudah pulang, pencarian lanjut besok",
    "sudah pulang semua, tim lanjut besok",
    "sudah pulang semua, pencarian nanti",
    "sudah pulang semua, pencariannya nanti",
    "sudah pulang semua, lanjut nanti",
    "sudah pulang semua, dilanjutkan nanti",
    "sudah pulang semua, dilanjutin nanti",
    "sudah pulang semua, besok ke sini",
    "sudah pulang semua, bsk ke sini",
    "orang orang sudah pulang semua",
    "semua org udah pulang pak",
    // Another figure.
    "udah ketemu 0",
    "udah ketemu 4 orang",
    "3 belum ketemu",
    "yg hilang 3 orang",
  ])("%s: tells of neither", (words) => {
    expect(foundOf(words, 3)).toBeNull();
  });

  test.each([
    "udah ketemu semua, pencarian dihentikan",
    "udah ketemu semua, pencarian sudah resmi ditutup",
    "udah ketemu semua, pencariannya selesai",
    "udah ketemu semua, lanjut bersih bersih",
    "udah ketemu semua, pencarian dihentikan pak.",
    "udah ketemu semua, pencarian ditutup terima kasih",
    "udah ketemu semua, pencarian selesai tadi sore",
    "udah ketemu semua, pencarian selesai jam 5",
    "udah ketemu semua, pencarian ditutup oleh tim sar",
    "alhamdulillah pencarian selesai, udah ketemu semua",
    "udah ketemu semua, lanjut bersihin lumpur",
    "udah ketemu semua, lanjut beres-beres rumah",
  ])("%s: the search is over", (words) => {
    expect(foundOf(words, 3)).toEqual({ all: "udah ketemu semua" });
  });

  test("whatever way it tells of them", () => {
    for (const words of ["sudah ditemukan semua, pencarian dihentikan", "pencarian selesai, sudah ditemukan semua"])
      expect(foundOf(words, 3), words).toEqual({ all: "sudah ditemukan semua" });
    expect(foundOf("udah pulang semua, pencarian selesai", 3)).toEqual({ all: "udah pulang semua" });
  });

  test.each([
    "udah ketemu semua, tinggal satu lagi, pencarian dihentikan",
    "udah ketemu semua, pencarian dihentikan sementara karena hujan",
    "udah ketemu semua, pencarian selesai tapi satu ga ketemu",
    "udah ketemu semua, lanjut bersihkan longsoran, masih ada orang",
    "udah ketemu semua, pencarian dilanjut besok",
    "pencarian dihentikan sementara, udah ketemu semua",
    "udah ketemu semua, lanjut beresin puing masih ada orang di dalem",
  ])("%s: it is not", (words) => {
    expect(foundOf(words, 3)).toBeNull();
  });

  test("a next clause that tells on of something else takes nothing back", () => {
    expect(foundOf("udah ketemu pak, udah ga ada yang hilang", 3)).toEqual({ all: "udah ketemu pak" });
    expect(foundOf("udah ketemu pak, tapian nauli banjir", 3)).toEqual({ all: "udah ketemu pak" });
  });

  test("words that say so in any way, and words that somebody is gone", () => {
    for (const words of ["banjir. udah ketemu pak anaknya selamat", "warga balik ke rumah", "yg hilang 3 muncul"])
      expect(saysFound(words), words).toBe(true);
    for (const words of [
      "anak saya belum ketemu",
      "blm juga pulang",
      "anak saya belom ketemu",
      "lom juga pulang",
      "anak saya blum pulang",
      "yang hilang 3 selamat",
    ])
      expect(saysFound(words), words).toBe(false);
    for (const words of [
      "adik saya ilang",
      "nenek hilang",
      "motor kebawa banjir",
      "rumah terbawa arus",
      "belasan warga hanyut",
      "3 org terseret arus",
      "adik saya belum pulang",
      "adik saya blm juga ketemu",
      "adik saya blum pulang",
      "nenek tenggelam",
      "mobil keseret air",
    ])
      expect(saysLost(words), words).toBe(true);
    for (const words of ["air sepinggang", "warga pulang", "udah ketemu"]) expect(saysLost(words), words).toBe(false);
  });

  test("words that nobody is missing, which put it right", () => {
    for (const words of ["ga ada yg ilang", "ternyata tidak hilang", "bukan hilang", "tidak ada satu pun yang hanyut"])
      expect(saysNoneLost(words), words).toBe(true);
    for (const words of ["yang hilang tidak ada kabar", "tidak ada yang luka, 1 hilang", "hilang"])
      expect(saysNoneLost(words), words).toBe(false);
  });

  timedTest("a long line is read at once", () => {
    const work = msOfWork(() => {
      for (const word of [
        "sudah ",
        "sudah ketemu ",
        "yang hilang 3 sudah ketemu ",
        "tiga ",
        "dua dua",
        "semua orang ",
        "tidak ada ",
        "tidak hilang ",
        "belum juga ",
        ",",
        "udah ga ada, ",
      ])
        for (const line of [word.repeat(1000), `sudah ketemu ${word.repeat(1000)}`]) {
          foundOf(line, 3);
          saysFound(line);
          saysLost(line);
          saysNoneLost(line);
        }
    });
    expect(work).toBeLessThan(1000);
  });
});

describe("told in the chat", () => {
  const { victims: _, ...first } = floodSummary().content.states;
  const known = { ...first, trapped: unknown, medicalHelp: unknown };
  // The card asks something else, so nothing here is put right.
  const asking = (states: FieldStates, extra: Partial<DraftContent> = {}) => draft({ ...placed, ...states }, {}, extra);
  const summary = (states: FieldStates, extra: Partial<DraftContent> = {}) =>
    draft({ ...known, ...states }, { state: "summary" }, extra);

  test("all of them are missing no more, on any card, unless the SI reads any still missing", () => {
    const words = "alhamdulillah yg hilang 3 udah ketemu selamat semua, air udah surut";
    const quote = "alhamdulillah yg hilang 3 udah ketemu selamat semua";
    const none = { state: "none", origin: "quote", quote };
    const fields = { missing: count(3, "yg hilang 3") };
    for (const from of [asking(MISSING), summary(MISSING)]) {
      const after = told(from, [words]);
      expect(after).toMatchObject({ lifeHeard: true, states: { victims: MISSING.victims } });
      expect(after.states.missing).toEqual(none);
      expect(told(from, [words, { fields }]).states.missing).toMatchObject({ state: "value", value: 3 });
    }
    // One of one.
    const seorang = "seorang yang hilang sudah ketemu";
    const one = { missing: quoted(1, "seorang hilang") };
    for (const from of [asking(one), summary(one)])
      expect(told(from, [seorang]).states.missing).toEqual({ ...none, quote: seorang });
    // In another language it quotes the reporter, with its Indonesian beside it.
    const sunda = told(asking(MISSING), [
      "nu leungit tilu tos kapendak",
      { indonesian: "yang hilang tiga sudah ketemu" },
    ]);
    expect(sunda.states.missing).toEqual({
      state: "none",
      origin: "quote",
      quote: "nu leungit tilu tos kapendak",
      translation: "yang hilang tiga sudah ketemu",
    });
    // With nobody told missing before, these words are only the story's.
    for (const some of ["3 orang sudah ditemukan", "sudah ditemukan"])
      expect(told(asking({}), [some]).states, some).not.toHaveProperty("missing");
  });

  test("a none the SI read is taken where the words say it, and of the missing alone", () => {
    const fields = { missing: count(0, "udah ketemu semua") };
    expect(told(asking(MISSING), ["udah ketemu semua", { fields }]).states.missing).toMatchObject({ state: "none" });
    const dead = { dead: quoted(1, "1 meninggal") };
    const alive = { dead: count(0, "ga ada yg meninggal") };
    expect(told(asking(dead), ["udah ketemu semua, ga ada yg meninggal", { fields: alive }]).states).toMatchObject(
      dead,
    );
    // Said alone, it puts nothing right on a card that asks something else.
    const denied = { missing: count(0, "tidak ada yang hilang") };
    const said = "tidak ada yang hilang";
    expect(told(asking(MISSING), [said, { fields: denied }]).states.missing).toEqual(MISSING.missing);
    expect(told(asking(MISSING), [`ralat, ${said}`, { fields: denied }]).states.missing).toMatchObject({
      state: "none",
    });
    expect(told(summary(MISSING), [said, { fields: denied }]).states.missing).toMatchObject({ state: "none" });
    const more = { missing: count(5, "ketemu juga keluarga 5 hilang") };
    expect(told(asking(MISSING), ["ketemu juga keluarga 5 hilang", { fields: more }]).states.missing).toEqual(
      MISSING.missing,
    );
  });

  test("only some of them leave no figure, never one reckoned, and it rings on", () => {
    const words = "1 udah ketemu, air masih tinggi";
    for (const from of [asking(MISSING), summary(MISSING)]) {
      const after = told(from, [words]);
      expect(after.states).not.toHaveProperty("missing");
      expect(after).toMatchObject({ lifeHeard: true, states: { victims: MISSING.victims } });
    }
    // A figure read from the words of those found is no figure of the missing; one told of the rest is.
    const wrong = { missing: count(1, "1 udah ketemu") };
    expect(told(summary(MISSING), [words, { fields: wrong }]).states).not.toHaveProperty("missing");
    const rest = { missing: count(2, "2 orang belum") };
    const left = told(summary(MISSING), ["1 udah ketemu, 2 orang belum", { fields: rest }]);
    expect(left.states.missing).toMatchObject({ value: 2 });
    // What a sent report holds is told to be unsure, by the words that say so; what the news told itself goes.
    const news = (base: FieldStates) =>
      summary(MISSING, { followUp: { ticketNumber: "LA-1", base: { ...known, ...base }, photosLeft: 3 } });
    const unsure = { state: "confirmedUnknown", origin: "quote", quote: words };
    expect(told(news(MISSING), [words]).states).toMatchObject({ missing: unsure, victims: MISSING.victims });
    expect(told(news(MISSING), [words, { fields: wrong }]).states.missing).toEqual(unsure);
    // The report rang when it was sent with them. Of more than those, the news rings itself.
    expect(told(news(MISSING), [words])).not.toHaveProperty("lifeHeard");
    for (const fewer of [{ missing: quoted(2, "2 hilang") }, {}])
      expect(told(news(fewer), [words])).toMatchObject({ lifeHeard: true });
    expect(told(news({}), [words]).states).not.toHaveProperty("missing");
    const sunda = told(news(MISSING), ["hiji geus kapendak", { indonesian: "satu sudah ketemu" }]);
    expect(sunda.states.missing).toEqual({
      state: "confirmedUnknown",
      origin: "quote",
      quote: "hiji geus kapendak",
      translation: "satu sudah ketemu",
    });
  });

  test("when they were found is not when it happened", () => {
    for (const words of [
      "yg ilang tadi udah ketemu semua",
      "yg hilang 3 udah ketemu tadi pagi jam 7",
      "yg hilang udah ketemu tadi jam 11 siang",
    ]) {
      const { states, timeRead } = told(draft(MISSING, { state: "place" }), [words]);
      expect(states.eventTime, words).toBeUndefined();
      expect(timeRead).toBeUndefined();
    }
    const date = { value: { kind: "dateOnly", localDate: "2026-11-23" } };
    expect(told(asking(MISSING), ["kejadiannya tadi pagi"]).states.eventTime).toMatchObject(date);
    // Told in one breath with those who are, it is.
    expect(told(asking({}), ["banjir tadi, yg hilang udah ketemu"]).states.eventTime).toMatchObject(date);
  });

  test("news that they are found asks nothing again, and an emergency keeps its Ya", () => {
    const followUp = { ticketNumber: "LA-1", base: { ...known, ...MISSING }, photosLeft: 3 };
    const words = story("yg hilang 3 udah ketemu selamat semua");
    const news = next(summary(MISSING, { followUp }), words);
    expect(news.question).toEqual({ kind: "summary" });
    expect(news.draft.content.states).toMatchObject({ victims: MISSING.victims, missing: { state: "none" } });
    const emergency = next(summary(MISSING, { emergency: { victims: "yes" } }), words);
    expect(emergency.draft.content.emergency).toEqual({ victims: "yes" });
    expect(emergency.question).toEqual({ kind: "summary" });
  });

  test("a plea rings though nobody is hurt yet, and a flood told of with nobody hurt does not", () => {
    const none = (quote: string) => ({
      fields: { victims: { kind: "options", optionIds: ["noVictims"], quote, translation: null } as const },
    });
    const plea = "tolong evakuasi kami air sudah sedada, belum ada korban";
    const both = told(asking({}), [plea, { lifeAtRisk: true, ...none("belum ada korban") }]);
    expect(both).toMatchObject({ lifeHeard: true, states: { victims: { state: "none" } } });
    const flood = told(asking({ hazardType: tapped("flood") }), [
      "banjir sepinggang, ga ada korban",
      none("ga ada korban"),
    ]);
    expect(flood).not.toHaveProperty("lifeHeard");
  });
});
