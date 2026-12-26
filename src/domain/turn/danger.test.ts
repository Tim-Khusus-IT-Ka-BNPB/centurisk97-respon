import { describe, expect, test } from "vitest";
import { draft, floodSummary, next, placed, said, story, tapped, unknown } from "../../testing/turn";
import { type Extraction, type QuotedValue, validateExtraction } from "../extraction";
import { countOf } from "../fieldState";
import { templateParse } from "../templateParse";
import { lifeAtRiskOf } from "../triage";
import type { DraftContent } from "./content";
import { currentQuestion, type TurnDraft } from "./engine";

// Silence must be proven, an alarm need not be: what is said after a danger, and whether it still rings.

const count = (figure: number, quote: string): QuotedValue => ({
  kind: "count",
  count: figure,
  quote,
  translation: null,
});
const option = (id: string, quote: string): QuotedValue => ({
  kind: "options",
  optionIds: [id],
  quote,
  translation: null,
});
const rings = ({ states, lifeHeard }: DraftContent) => lifeAtRiskOf(states, false, lifeHeard === true);
const start = draft({ ...placed, hazardType: tapped("flood") });
type Told = readonly [string, Partial<Extraction>?];
const told = (from: TurnDraft, ...lines: readonly Told[]): DraftContent =>
  lines.reduce((one, [words, extraction]) => next(one, story(words, extraction)).draft, from).content;
const chat = (...lines: readonly Told[]) => told(start, ...lines);
// The same on the summary, where words put right what was answered.
const answered = { ...floodSummary().content.states, trapped: unknown, medicalHelp: unknown };
const summaryOf = (content: DraftContent, extra: Partial<DraftContent> = {}) => {
  const from = draft({}, { state: "summary" }, { ...content, states: { ...answered, ...content.states }, ...extra });
  expect(currentQuestion(from)).toEqual({ kind: "summary" });
  return from;
};

const ROOF = "tolong kami terjebak di atap air sudah tinggi";
const roof: Told = [
  ROOF,
  { lifeAtRisk: true, fields: { victims: option("yes", ROOF), trapped: option("seen", ROOF) } },
];
const boat: Told = ["kami 12 org di perahu mesinnya mati ombak gede bgt", { lifeAtRisk: true }];
const plea: Told = ["tolong jemput kami pake perahu, air makin tinggi", { lifeAtRisk: true }];
const GONE = "anak saya hanyut";
const gone: Told = [GONE, { lifeAtRisk: true, fields: { victims: option("yes", GONE), missing: count(1, GONE) } }];
// What an SI makes of it at its most hopeful: nobody hurt or trapped, and that the line puts it right.
const hopeful = (words: string): Partial<Extraction> => ({
  correction: true,
  fields: { victims: option("noVictims", words), trapped: option("noneKnown", words) },
});

describe("a danger told, and what is said after it", () => {
  test.each([
    // Of others, of a place or of a thing.
    "warga rt sebelah semua sudah selamat",
    "yang di sekolah sudah aman semua",
    "tetangga sudah dievakuasi semua",
    "anak-anak sudah dievakuasi semua",
    "jembatan sama jalan aman semua",
    "listrik aman semua",
    "petugas sudah keluar semua air naik lagi",
    "dusun sebelah aman semua",
    "semua aman di rt 2",
    "semua sudah aman di rt 2",
    "sebagian warga sudah selamat semua",
    "warga sudah dievakuasi semua",
    "semua ternak sudah dievakuasi",
    "semua korban sudah dievakuasi",
    "keluarga saya semua sudah selamat",
    // With someone left.
    "semua warga sudah dievakuasi, saya sendirian di lantai 2",
    "semua sudah selamat, ibu saya pingsan",
    "semua sudah selamat, tinggal kami",
    "semua sudah dievakuasi kecuali nenek",
    "semua sudah keluar tapi bapak belum",
    "semua sudah selamat, 2 orang belum",
    // Alive, and not away from it.
    "alhamdulillah semua selamat pak cuma kedinginan",
    "semua selamat pak",
    "sejauh ini semua selamat pak",
    "semua selamat di atap",
    "semua sudah selamat di atap",
    "semua masih selamat",
    "kami semua sehat pak",
    "aman pak",
    // No more than a wish, a question or a plan.
    "semoga semua sudah selamat",
    "apa semua sudah selamat",
    "semua sudah selamat?",
    "semua mau dievakuasi",
    "semua belum dievakuasi",
    "tidak semua sudah selamat",
    // Nobody hurt, so far or elsewhere or at all.
    "sejauh ini gak ada yang luka kok",
    "sampai saat ini tidak ada korban",
    "di rumah sebelah tidak ada korban",
    "tidak ada korban, tapi cepet ya pak",
    "listrik mati, air bersih ga ada, tidak ada korban",
    "ga ada korban pak",
    "tidak ada korban",
    // Found and gone home say nothing of a roof.
    "semua sudah ketemu",
    "semua sudah pulang",
    "eh salah, jam 7 bukan jam 6",
    "terima kasih pak",
    "air mulai surut",
  ])("%s: it still rings, and who is trapped stays told", (words) => {
    for (const danger of [roof, boat, plea])
      for (const read of [{}, { correction: true }, hopeful(words)])
        for (const after of [chat(danger, [words, read]), told(summaryOf(chat(danger)), [words, read])])
          expect(rings(after), `${danger[0]} / ${words}`).toBe(true);
    // Tapped, with nothing heard in words, it takes no less.
    const tappedSeen = summaryOf(draft({ victims: tapped("yes"), trapped: tapped("seen") }).content);
    expect(told(tappedSeen, [words, hopeful(words)]).states).toMatchObject({
      victims: tapped("yes"),
      trapped: tapped("seen"),
    });
    // And so does the Ya told with it.
    expect(chat(roof, [words, hopeful(words)]).states).toMatchObject({
      victims: { value: "yes" },
      trapped: { value: "seen" },
    });
  });

  test("a Ya with no danger behind it is put right by a none, and one with a danger heard is not", () => {
    const words = "salah, tidak ada korban";
    const yes = draft({ victims: tapped("yes") }).content;
    expect(told(summaryOf(yes), [words, hopeful(words)]).states.victims).toMatchObject({ state: "none" });
    expect(told(summaryOf(yes, { lifeHeard: true }), [words, hopeful(words)]).states.victims).toEqual(tapped("yes"));
  });

  test("who needed a doctor is told to be treated as before", () => {
    const words = "yang luka sudah ditangani dokter";
    const hurt = summaryOf(draft({ victims: tapped("yes"), medicalHelp: tapped("both") }).content);
    expect(told(hurt, [words, { fields: { medicalHelp: option("handled", words) } }]).states.medicalHelp).toMatchObject(
      {
        state: "none",
      },
    );
  });

  test.each([
    "semua sudah selamat, sudah dievakuasi",
    "semua sudah selamat, ga ada yang luka",
    "Alhamdulillah semua sudah selamat pak, terima kasih banyak atas bantuannya",
    "semuanya udah aman pak",
    "semua warga sudah dievakuasi",
    "seluruh warga sudah mengungsi",
    "semua org sdh ngungsi",
    "sudah diselamatkan semuanya",
    "sudah aman semua kok",
    "sekarang semua sudah ditolong",
    "semua sudah turun, tidak ada korban",
    "semua sudah keluar. Tidak ada yang luka, hilang, atau terjebak",
    "semua sudah dalam keadaan selamat",
    "semua sudah berhasil dievakuasi dan aman",
    "kabeh wis slamet",
    "sadayana geus salamet",
    "sudah tidak ada yang terjebak lagi, semua sudah aman",
    "semua sudah ketemu, semua sudah selamat",
  ])("%s: it is over", (words) => {
    for (const danger of [roof, boat, plea])
      for (const read of [{}, { correction: true }, hopeful(words)]) {
        const over = chat(danger, [words, read]);
        expect(rings(over), `${danger[0]} / ${words}`).toBe(false);
        expect(over.states.trapped).toMatchObject({ state: "none" });
        expect(over.states.victims?.state).not.toBe("value");
      }
    // Where the SI hears someone in them, it is not.
    expect(rings(chat(roof, [words, { lifeAtRisk: true }]))).toBe(true);
  });
});

const none = (words: string): Partial<Extraction> => ({ fields: { missing: count(0, words) } });
const isMissing = ({ states }: DraftContent) => countOf(states.missing);

describe("someone missing, and what is said after it", () => {
  test.each([
    // Others who are found, or safe.
    "korban hilang 1 selamat 4",
    "1 hilang 4 selamat",
    "update: 1 orang hilang 4 orang selamat",
    "yang hilang 1 selamat 3",
    "cuma ketemu 1 petugas di sini",
    "tadi ketemu 1 relawan di posko",
    "ketemu tim sar di posko",
    "baru ketemu 1 sapi saya",
    "sapi saya udah ketemu",
    "yang lain sudah ketemu",
    "sudah ketemu sandalnya",
    "sudah ketemu 4 orang",
    "warga sudah pulang",
    "yang hilang selamat",
    // Not yet, or not all.
    "belum ketemu",
    "yang hilang sudah ketemu, 1 lagi belum",
    "yang hilang sudah ketemu tapi adiknya belum",
    "semua sudah selamat, yang hilang belum",
    // Of something else.
    "eh salah, jam 7 bukan jam 6",
    "air sudah surut, semua aman",
    "semua sudah selamat",
  ])("%s: still missing, and it still rings", (words) => {
    for (const read of [{}, { correction: true }, none(words), { ...none(words), correction: true }])
      for (const after of [chat(gone, [words, read]), told(summaryOf(chat(gone)), [words, read])]) {
        expect(isMissing(after), words).toBe(1);
        expect(rings(after), words).toBe(true);
      }
    const base = { ...answered, ...chat(gone).states };
    const news = summaryOf(chat(gone), { followUp: { ticketNumber: "LA-1", base, photosLeft: 3 } });
    expect(isMissing(told(news, [words, none(words)])), words).toBe(1);
    // Heard, with no figure of them kept, it rings on too.
    const uncounted: Told = [GONE, { lifeAtRisk: true }];
    if (words !== "semua sudah selamat")
      expect(rings(chat(uncounted, [words, { ...none(words), correction: true }])), words).toBe(true);
  });

  test.each([
    "alhamdulillah anak saya sudah ketemu",
    "udah ketemu pak anaknya, sehat",
    "anak yang hilang sudah ketemu selamat",
    "yang hilang sudah pulang",
    "sudah ditemukan tim sar",
    "sudah diketemukan oleh relawan",
    "semua sudah ketemu",
    "yang hilang sudah ketemu, air masih tinggi",
    "dia sudah ketemu tadi jam 7 di rt 3",
    "yang hilang 1 udah ketemu",
    "yang hanyut tadi sudah ditemukan",
  ])("%s: found, and it is over", (words) => {
    for (const from of [start, summaryOf(chat())]) {
      const over = told(from, gone, [words, none(words)]);
      expect(over.states.missing, words).toMatchObject({ state: "none" });
      expect(rings(over), words).toBe(false);
      expect(over).not.toHaveProperty("heardMissing");
      expect(rings(told(from, [GONE, { lifeAtRisk: true }], [words, none(words)])), words).toBe(words.includes("1 u"));
    }
    // Not where the message itself tells of one more, nor where they also asked for a boat.
    const more = { fields: { missing: count(1, words) } };
    expect(rings(chat(gone, [words, more]))).toBe(true);
    const asked: Told = ["anak saya hanyut, tolong jemput kami pake perahu", { lifeAtRisk: true }];
    expect(rings(chat(asked, [words, { ...none(words), correction: true }])), words).toBe(true);
  });
});

test("the missing found, and what else the words tell of", () => {
  for (const words of [
    "anak yang hilang sudah ketemu tapi meninggal",
    "anak yang hilang sudah ketemu, nenek terjebak di rumah",
  ])
    expect(rings(chat(gone, [words, none(words)])), words).toBe(true);
  // Never counted, they are found with no figure and no SI, and nobody else is.
  const uncounted: Told = ["belasan warga hanyut", { lifeAtRisk: true, fields: { victims: option("yes", "hanyut") } }];
  for (const words of ["semua sudah ketemu", "alhamdulillah semua sudah pulang pak"]) {
    const over = chat(uncounted, [words]);
    expect(rings(over), words).toBe(false);
    expect(over.states).not.toHaveProperty("victims");
    expect(rings(chat(uncounted, roof, [words])), words).toBe(true);
    expect(rings(chat(gone, [words])), words).toBe(true);
  }
  expect(rings(chat(uncounted, ["12 orang sudah ketemu", none("sudah ketemu")]))).toBe(true);
  // Nor over by one who is found, as long as nothing says that none are missing.
  expect(rings(chat(uncounted, ["anaknya udah ketemu pak"]))).toBe(true);
});

test("a child swept away after nobody was missing rings on through a corrected hour and a cow that is found", () => {
  const nobody = "banjir jam 6 tadi pagi, tidak ada yang hilang";
  const child = "anak tetangga hanyut di kali";
  const before: Told = [nobody, { fields: { missing: count(0, "tidak ada yang hilang") } }];
  for (const fields of [{ missing: count(1, child) }, {}])
    for (const [words, correction] of [
      ["eh salah, jam 7 bukan jam 6", true],
      ["sapi saya udah ketemu", false],
    ] as const) {
      const swept: Told = [child, { lifeAtRisk: true, fields: { victims: option("yes", child), ...fields } }];
      const later = chat(before, swept, [words, { correction }]);
      expect(rings(later), words).toBe(true);
      expect(later).toMatchObject({ lifeHeard: true, states: { victims: { value: "yes" } } });
    }
});

test("one of three found: a figure typed on the form goes, and the alarm stays", () => {
  const typed = { victims: tapped("yes"), missing: { state: "value", value: 3, origin: "boxEntry" } } as const;
  const later = told(draft({ ...placed, ...typed }), ["1 dari 3 yang hilang sudah ketemu"]);
  expect(later.states).not.toHaveProperty("missing");
  expect(later).toMatchObject({ lifeHeard: true, heardMissing: true });
});

describe("the dead and the missing told after nobody was", () => {
  const nobodyDead: Told = [
    "longsor tadi pagi, tidak ada korban jiwa",
    { fields: { dead: count(0, "tidak ada korban jiwa") } },
  ];
  const dead = ({ states }: DraftContent) => states.dead;

  test.each([
    ["ada 2 orang meninggal pak"],
    ["ternyata 2 orang meninggal"],
    ["korban jiwa 2 orang"],
    ["longsor susulan menewaskan 2 orang"],
    ["barusan 2 warga ditemukan tewas"],
    ["2 orang ditemukan tidak bernyawa"],
    ["skrg yg mninggal 2 org"],
    ["yg meniggal 2 org"],
    ["2 orang nyawanya ga tertolong"],
    ["kini alah ado duo urang maningga", "sekarang sudah ada 2 orang meninggal"],
    ["two people have passed away", "Dua orang telah meninggal."],
    ["nu ngantunkeun dua urang", "yang meninggal dua orang"],
    ["dua urang", "yang meninggal dua orang"],
    ["yang hanyut kemarin 2 orang meninggal"],
  ])("%s: 2 dead, on any card, and it rings", (words, indonesian = null as unknown as string) => {
    const read = {
      indonesian,
      fields: { dead: { ...count(2, words), translation: indonesian }, victims: option("yes", words) },
    };
    const held = chat(nobodyDead);
    const base = { ...answered, ...held.states };
    const news = summaryOf(held, { followUp: { ticketNumber: "LA-1", base, photosLeft: 3 } });
    for (const from of [draft(held.states), summaryOf(held), news])
      for (const correction of [false, true]) {
        const later = told(from, [words, { ...read, correction }]);
        expect(dead(later), words).toMatchObject({ value: 2, quote: words });
        expect(rings(later), words).toBe(true);
      }
  });

  test("the words read them without the SI too, and those missing and hurt are taken as the dead are", () => {
    const nobody = {
      dead: "tidak ada yang meninggal",
      missing: "tidak ada yang hilang",
      injured: "tidak ada yang luka",
    };
    for (const [id, words] of [
      ["dead", "ada 2 orang meninggal pak"],
      ["missing", "2 orang hilang"],
      ["injured", "2 orang luka"],
    ] as const) {
      const from = chat([nobody[id], { fields: { [id]: count(0, nobody[id]) } }]);
      expect(from.states[id]).toMatchObject({ state: "none" });
      const later = told(draft(from.states), [
        words,
        validateExtraction(templateParse(said(words)), said(words), "flood"),
      ]);
      expect(later.states[id], words).toMatchObject({ value: 2 });
      expect(rings(later), words).toBe(true);
      // Nor is a not known, and a none told again leaves them.
      const unsure = draft({ ...placed, [id]: { state: "confirmedUnknown", origin: "tappedOption" } });
      expect(told(unsure, [words, { fields: { [id]: count(2, words) } }]).states[id], words).toMatchObject({
        value: 2,
      });
      expect(told(draft(later.states), [nobody[id], { fields: { [id]: count(0, nobody[id]) } }]).states[id]).toEqual(
        later.states[id],
      );
    }
  });

  test.each([
    ["ane anyud tuah dadua boya telu", "ane anyud tuah dadua boya telu"],
    ["ane anyud tuah dadua boya telu", "dadua"],
    ["yang hanyut 2 orang", "yang hanyut 2 orang"],
    ["nu leungit dua urang", "nu leungit dua urang"],
    ["dua urang kabawa cai", "dua urang kabawa cai"],
    ["2 org ilang", "2 org"],
    ["wong 2 kintir", "wong 2 kintir"],
    ["2 orang terseret arus", "2 orang terseret arus"],
  ])("%s, quoted as %s: swept away or missing is not dead, and it rings by the words", (words, quote) => {
    const later = told(draft(chat(nobodyDead).states), [
      words,
      { fields: { dead: count(2, quote) }, correction: true },
    ]);
    expect(dead(later)).toMatchObject({ state: "none" });
    expect(later).toMatchObject({ lifeHeard: true });
    expect(rings(later)).toBe(true);
  });
});
