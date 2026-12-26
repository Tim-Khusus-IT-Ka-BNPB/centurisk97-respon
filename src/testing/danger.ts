import { type Extraction, type QuotedValue, validateExtraction } from "../domain/extraction";
import type { FieldId } from "../domain/fields/catalogue";
import { templateParse } from "../domain/templateParse";
import { lifeAtRiskOf, riskTold } from "../domain/triage";
import type { DraftContent } from "../domain/turn/content";
import type { TurnDraft } from "../domain/turn/engine";
import { draft, floodSummary, next, placed, said, story, tapped, unknown } from "./turn";

// Dangers told in the chat, and all that may be said after them.

export const count = (figure: number, quote: string): QuotedValue => ({
  kind: "count",
  count: figure,
  quote,
  translation: null,
});
export const option = (id: string, quote: string): QuotedValue => ({
  kind: "options",
  optionIds: [id],
  quote,
  translation: null,
});
// As a report rings when it is sent, and news of it: that by what the report did not hold.
export const rings = ({ states, lifeHeard, followUp, emergency }: DraftContent) =>
  followUp
    ? lifeHeard === true || riskTold(followUp.base, states)
    : lifeAtRiskOf(states, emergency != null, lifeHeard === true);
export const start = draft({ ...placed, hazardType: tapped("flood") });
export type Told = readonly [string, Partial<Extraction>?];
export const told = (from: TurnDraft, ...lines: readonly Told[]): DraftContent =>
  lines.reduce((one, [words, extraction]) => next(one, story(words, extraction)).draft, from).content;
export const chat = (...lines: readonly Told[]) => told(start, ...lines);
// The same on the summary, where words put right what was answered.
export const answered = { ...floodSummary().content.states, trapped: unknown, medicalHelp: unknown };
export const summaryOf = (content: DraftContent, extra: Partial<DraftContent> = {}) => {
  return draft({}, { state: "summary" }, { ...content, states: { ...answered, ...content.states }, ...extra });
};
// And as news of a report that was sent with it.
export const newsOf = (content: DraftContent) =>
  summaryOf(content, { followUp: { ticketNumber: "LA-1", base: { ...answered, ...content.states }, photosLeft: 3 } });
// As code reads the words by itself, with the SI off or late.
export const byCode = (words: string) => validateExtraction(templateParse(said(words)), said(words), "flood");

export const ROOF = "tolong kami terjebak di atap air sudah tinggi";
export const roof: Told = [
  ROOF,
  { lifeAtRisk: true, fields: { victims: option("yes", ROOF), trapped: option("seen", ROOF) } },
];
export const boat: Told = ["kami 12 org di perahu mesinnya mati ombak gede bgt", { lifeAtRisk: true }];
export const plea: Told = ["tolong jemput kami pake perahu, air makin tinggi", { lifeAtRisk: true }];
export const GONE = "anak saya hanyut";
export const gone: Told = [
  GONE,
  { lifeAtRisk: true, fields: { victims: option("yes", GONE), missing: count(1, GONE) } },
];
export const OF_A_DANGER = [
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
  // Nor is it over where they say that all are safe: an officer looks.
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
  "salah, tidak ada korban",
];

export const OF_THE_MISSING = [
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
  "yang hilang sudah ketemu, baru separuh",
  // Of something else.
  "eh salah, jam 7 bukan jam 6",
  "air sudah surut, semua aman",
  "semua sudah selamat",
  // Asked, or told of someone who may be another.
  "yang hilang sudah ketemu?",
  "yang hilang sudah ketemu. Kapan perahunya datang?",
  "yang hilang sudah ketemu ya pak",
  "alhamdulillah anak saya sudah ketemu",
  "udah ketemu pak anaknya, sehat",
  "anak yang hilang sudah ketemu selamat",
  "sudah ditemukan tim sar",
  "sudah diketemukan oleh relawan",
  "dia sudah ketemu tadi jam 7 di rt 3",
  "yang hanyut tadi sudah ditemukan",
  // Found, and dead.
  "yang hilang sudah ketemu, tapi sudah tidak ada",
  "udah ketemu pak, udah ga ada",
  "anak yang hilang sudah ketemu tapi meninggal",
  "anak yang hilang sudah ketemu, nenek terjebak di rumah",
];
export const FOUND = [
  "yang hilang sudah pulang",
  "semua sudah ketemu",
  "semuanya udah pulang pak, terima kasih banyak",
  "yang hilang sudah ketemu, air masih tinggi",
  "yang hilang sudah ketemu, ga ada yang luka",
  "yang hilang 1 udah ketemu",
  "alhamdulillah 1 orang sudah ditemukan selamat pak",
  "sudah diketemukan bu",
];

export const yes = (words: string, more: Extraction["fields"] = {}): Partial<Extraction> => ({
  lifeAtRisk: true,
  fields: { victims: option("yes", words), ...more },
});
export const zero = (id: "dead" | "missing" | "injured", words: string, extra: Partial<Extraction> = {}): Told => [
  words,
  { ...extra, fields: { [id]: count(0, words) } },
];
export const lost: Told = [
  "2 orang hilang kebawa arus pak",
  yes("2 orang hilang", { missing: count(2, "2 orang hilang") }),
];
export const child: Told = ["anak saya hilang pak kebawa banjir", yes("anak saya hilang")];
export const trapped: Told = [
  "kakek saya kejebak di dalam rumah ga bisa keluar airnya sedada",
  yes("kakek saya kejebak", { trapped: option("seen", "kakek saya kejebak") }),
];
export const family: Told = [
  "tolong pak kami di atap rumah air udah tinggi bgt",
  yes("kami di atap rumah", { trapped: option("seen", "kami di atap rumah") }),
];
export const father: Told = ["bapak saya meninggal pak", yes("bapak saya meninggal")];
export const dead: Told = ["2 orang meninggal pak", { fields: { dead: count(2, "2 orang meninggal") } }];
export const hurt: Told = ["3 orang luka berat pak", { fields: { injured: count(3, "3 orang luka berat") } }];
const jam = (words: string, id: "dead" | "missing" | "injured"): Told => zero(id, words, { correction: true });

// What a sceptic found, each from its own words: what is told first, what is said after it, and what the answers are then.
export const FINDINGS: readonly (readonly [Told, readonly Told[], Readonly<Partial<Record<FieldId, unknown>>>])[] = [
  // A wish, a question or a detail is not that they are found.
  [
    lost,
    [
      ["semoga yang hilang 2 orang cepat ketemu"],
      ["yang 2 orang hilang itu udah ketemu pak?"],
      ["apa yang hilang 2 orang sudah ditemukan"],
      ["yang cari 2 org hilang itu udah balik pak besok lanjut"],
      ["yang hilang 2 orang belom ketemu juga pak"],
      ["yang hilang 2 orang blum ketemu"],
      ["tolong pak temukan 2 orang yang hilang itu"],
      ["yang hilang 2 orang terakhir ketemu tadi jam 5"],
      ["yang hilang 2 orang itu hilang pas pulang dari kebun"],
      ["yg hilang 2 orang itu hp nya udah ketemu"],
      ["muga muga sing ilang loro gek ketemu", { indonesian: "semoga yang hilang dua cepat ketemu" }],
      // One of the two, whom the SI takes for both.
      zero("missing", "istri saya udah ketemu", { correction: true }),
      zero("missing", "istrinya udah ketemu pak", { correction: true }),
      zero("missing", "udah ketemu temennya pak", { correction: true }),
      zero("missing", "udah ketemu hp nya pak", { correction: true }),
      ["yang laki2 udah ketemu"],
      // Somebody met.
      ["ketemu 1 warga di jalan katanya liat mereka"],
      ["tadi ketemu 1 tentara"],
      ["ketemu 1 dokter di posko"],
      ["1 orang terakhir ketemu di pasar pak"],
      ["semoga 1 aja ketemu pak"],
      // Of the neighbours.
      jam("di kampung sebelah tidak ada yang hilang", "missing"),
      jam("eh jam 5 bukan jam 6, di rt sebelah tidak ada yang hilang", "missing"),
    ],
    { missing: 2, victims: "yes" },
  ],
  // Found, and dead.
  [
    child,
    [
      "udah ketemu pak tapi udah ga ada",
      "udah ketemu pak, tapi ga ketolong",
      "udah ketemu pak innalillahi",
      "udah ketemu pak udah dipanggil allah",
      "udah ketemu pak badannya udah kaku",
      "udah ketemu pak sudah berpulang",
    ].map((words): Told => {
      const quote = "udah ketemu pak";
      return [words, { correction: true, fields: { victims: option("yes", words), missing: count(0, quote) } }];
    }),
    { missing: undefined, dead: undefined, victims: "yes" },
  ],
  // Asked, and said of the others.
  [
    trapped,
    [
      ["udah dievakuasi semua ya pak"],
      ["udah pada keluar semua ya min"],
      ["semua warga sudah dievakuasi ya pak"],
      ["tinggal ibu saya sama saya"],
    ],
    { trapped: "seen", victims: "yes" },
  ],
  [
    family,
    [
      ["semua orang udah ngungsi pak"],
      ["seluruh warga sudah mengungsi"],
      ["kami semua sudah dievakuasi pak terima kasih"],
      ["semua udah aman di posko pak"],
      // A "sudah" that the SI adds.
      ["kabeh slamet pak", { indonesian: "Semua sudah selamat, Pak." }],
      ["salamet sadayana pak", { indonesian: "Semua sudah selamat, Pak." }],
      ["salamaik sadonyo pak", { indonesian: "Sudah selamat semuanya, Pak." }],
    ],
    { trapped: "seen", victims: "yes" },
  ],
  // A death told with no figure.
  [
    father,
    [
      ["semua sudah aman pak makasih"],
      ["semua sudah dievakuasi pak"],
      zero("dead", "di rt sebelah ga ada yang meninggal"),
      zero("dead", "0 orang meninggal di sini"),
    ],
    { dead: undefined, victims: "yes" },
  ],
  [["banyak yang meninggal pak", yes("banyak yang meninggal")], [["semua sudah dievakuasi"]], { victims: "yes" }],
  // Nobody next door.
  [
    dead,
    [
      zero("dead", "di rt sebelah ga ada yang meninggal"),
      jam("eh jam 5 bukan jam 6, rt sebelah ga ada yang meninggal", "dead"),
      jam("salah pak, di dusun atas ga ada yang meninggal", "dead"),
      // Nor is a none one that puts nothing right.
      jam("ga ada yang meninggal", "dead"),
      jam("eh jam 5 bukan jam 6, ga ada yang meninggal", "dead"),
      jam("jam 12 ga ada yang meninggal", "dead"),
      jam("jam2 ga ada yang meninggal", "dead"),
      jam("ternyata tetangga ga ada yang meninggal", "dead"),
      jam("ternyata tetangganya ga ada yang meninggal", "dead"),
      jam("ternyata di tempat lain ga ada yang meninggal", "dead"),
      jam("ternyata yang lainnya ga ada yang meninggal", "dead"),
      zero("dead", "2 orang luka, ga ada yang meninggal lagi"),
      zero("dead", "jam 2 ga ada yang meninggal"),
    ],
    { dead: 2, victims: "yes" },
  ],
  [
    hurt,
    [
      zero("injured", "di dusun atas ga ada yang luka"),
      jam("eh jam 5 bukan jam 6, tetangga ga ada yang luka", "injured"),
      jam("eh jam 5 bukan jam 6, ga ada yang luka", "injured"),
    ],
    { injured: 3, victims: "yes" },
  ],
  // The child is found, and the family is still on the roof.
  ...[
    "anak saya hilang, air udah masuk lantai 2 kami nunggu di atas",
    "suami saya hanyut, saya sama bayi di atas genteng",
    "anak saya hilang pak istri mau lahiran jalan putus",
  ].map((words): (typeof FINDINGS)[number] => [
    [words, yes(words)],
    [zero("missing", "anak saya udah ketemu pak", { correction: true })],
    { missing: undefined, victims: "yes" },
  ]),
  // Two are gone, and one is found.
  [
    ["istri sama anak saya hanyut", yes("istri sama anak saya hanyut")],
    [
      zero("missing", "istri saya udah ketemu", { correction: true }),
      zero("missing", "kalo di rt sebelah ga ada yang hilang"),
    ],
    { missing: undefined, victims: "yes" },
  ],
  // Told with no figure after nobody was.
  [
    ["ga ada korban jiwa pak", { fields: { dead: count(0, "ga ada korban jiwa") } }],
    [father],
    { dead: undefined, victims: "yes" },
  ],
  [
    zero("missing", "ga ada yang hilang pak"),
    [["pak anak tetangga hanyut barusan", yes("anak tetangga hanyut barusan")]],
    { missing: undefined, victims: "yes" },
  ],
  // All of them are found: none is missing, and it rings until an officer has looked.
  [
    lost,
    [
      zero("missing", "yang hilang 2 orang udah ketemu dua duanya selamat", { correction: true }),
      ["yang hilang 2 orang udah ketemu dua duanya selamat"],
      ["sing ilang loro wis ketemu kabeh", { indonesian: "yang hilang dua sudah ketemu semua" }],
      ["keduanya sudah ditemukan pak"],
      zero("missing", "salah, tidak ada yang hilang"),
      zero("missing", "ternyata tidak ada yang hilang"),
      zero("missing", "yang 2 orang itu tidak hilang"),
    ],
    { missing: "none", victims: "yes" },
  ],
  [
    dead,
    [
      zero("dead", "ternyata ga ada yang meninggal"),
      zero("dead", "yang 2 itu ga jadi meninggal"),
      zero("dead", "yang 2 itu jam 5 tadi ga jadi meninggal"),
      ["salah, ga ada yang meninggal", { fields: { victims: option("noVictims", "ga ada yang meninggal") } }],
    ],
    { dead: "none", victims: "yes" },
  ],
];
