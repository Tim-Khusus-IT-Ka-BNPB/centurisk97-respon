import type { FieldState } from "../fieldState";
import { lifeWords, victimWords } from "../lifeWords";
import { findNumbers } from "../numbers";
import { folded, spoken, wordsOf } from "../text";

// The missing who are found again. All words here are Indonesian: those of another language as they were translated.

const FOUND = /\b(?:di)?(?:ketemu|ketemukan|temukan|temuin)\b/;
// "Pulang" and "balik" tell of someone found only where the line says who was missing: "2 warga balik ke rumah".
const BACK = /\b(?:balik|kembali|pulang|muncul)\b/;
const GONE = /\bh?ilang\b/;
const LEFT = "belum|blm|blom|dicari|mencari|nyari";
const SOME_LEFT = new RegExp(`\\b(?:${LEFT})\\b`);
const NOT_FOUND = new RegExp(`\\b(?:${LEFT}|tidak|masih)\\b`);
// "Ketemu 2 sandal", "ketemu 1 petugas" and "yang lain ketemu" are none of the missing, but "ditemukan tim SAR" is.
const OTHERS =
  /\b(?:sandal|sendal|sepatu|baju|jaket|helm|tas|dompet|motor|mobil|perahu|barang|jejak|rumah rusak|lain|sapi|kambing|kerbau|ayam|kucing|anjing|ternak)(?:nya)?\b|(?<!\bdi(?:ke)?temukan (?:oleh )?(?:tim )?)\b(?:petugas|relawan|tim|sar|polisi|bpbd|basarnas|tni)\b/;
const CLAUSE = /[.,;:!?\n]|\b(?:tapi|tetapi|tp|sedangkan|dan)\b/i;
// "Ketemu jam 2", "di rt 3" and "1 jam lalu" count nobody.
const NOBODY = /\b(?:jam|pukul|pkl|rt|rw|tanggal|tgl) ?[\d.:/]+|\b\d+ ?(?:jam|menit|hari|meter|m|km)\b/g;

function tellsFound(clause: string): boolean {
  const text = spoken(clause);
  return (FOUND.test(text) || (GONE.test(text) && BACK.test(text))) && !NOT_FOUND.test(text) && !OTHERS.test(text);
}

export const saysFound = (words: string): boolean => words.split(CLAUSE).some(tellsFound);

const figuresIn = (words: string) => findNumbers(String(folded(words).split(NOBODY)));
// Found, with nobody left and nobody counted but so many missing: "yang hilang ketemu, 4 luka" tells of others too.
export const saysAllFound = (words: string, missing: number): boolean =>
  saysFound(words) && !SOME_LEFT.test(folded(words)) && [...figuresIn(words)].every((figure) => figure === missing);

// What the words tell of so many missing: the clause that says all of them are found, or the figures of one that says
// some are. How many are left is never reckoned: it can be read two ways.
export function foundOf(
  words: string,
  missing: number,
): { readonly all: string } | { readonly some: ReadonlySet<number> } | null {
  const clauses = words.split(CLAUSE).filter(tellsFound);
  const some = clauses.map(figuresIn).find((figures) => [...figures].some((one) => one > 0 && one < missing));
  if (some) return { some };
  if (!saysAllFound(words, missing) || NOT_FOUND.test(spoken(words))) return null;
  const all = clauses.find((clause) => GONE.test(spoken(clause)) && figuresIn(clause).has(missing));
  return all === undefined ? null : { all: all.trim() };
}

const LOST =
  /\b(?:h?ilang|hanyut|(?:ke|ter)bawa|(?:ke|ter)seret|tenggelam|(?:belum|blm|tidak) (?:juga )?(?:ketemu|ditemukan|pulang|kembali|balik))\b/;
// "Tidak ada yang hilang", which puts right what was told of them.
const NONE_LOST = /\b(?:tidak|bukan) (?:[a-z]+ ){0,4}(?:h?ilang|hanyut)\b/;
export const saysNoneLost = (words: string): boolean => NONE_LOST.test(spoken(words));
// Whoever is found, the boat is still waited for.
const PLEA =
  /\b(?:tolong(?:in|lah)?|(?:di|men)?jemput|(?:di|meng)?evakuasi|selamatkan|perahu|(?:butuh|minta) bantuan)\b/;

// Words that tell of someone missing, and of no other danger.
export const onlyMissing = (words: string): boolean =>
  LOST.test(spoken(words)) &&
  !PLEA.test(spoken(words)) &&
  victimWords(words) === null &&
  lifeWords(words).every(({ quote }) => LOST.test(quote));

// "Ada korban? Ya", told in words of the missing alone.
export const isOfMissing = (victims: FieldState | undefined): boolean =>
  victims !== undefined && "quote" in victims && onlyMissing(victims.translation ?? victims.quote);

// Silence must be proven: that all are safe is taken only from a message that holds these words and no other. Another
// person, a place, a thing, a figure or a "cuma", and the alarm goes on.
const EVERYONE = "(?:semua(?:nya)?|seluruh(?:nya)?|kabeh|sadayana|sedoyo)(?: (?:warga|orang|org|penduduk|penghuni))?";
const DONE = "(?:sudah|udah|udh|sdh|telah|wis|wes|geus|tos)";
// On a roof they say "semua selamat pak, cuma kedinginan": alive, and still up there. A "sudah" says it is over.
const isDone = (ways: string) =>
  `${DONE} (?:(?:semua(?:nya)?|pada|berhasil|dalam|keadaan|kondisi) )*${ways}(?: (?:dan|dengan) ${ways})*`;
const IS_SAFE = isDone(
  "(?:selamat|slamet|salamet|aman|dievakuasi|diselamatkan|dikeluarkan|ditolong|tertolong|keluar|turun|mengungsi|ngungsi)",
);
// Whoever was looked for is found or home, which gets nobody off a roof.
const IS_BACK = isDone("(?:ketemu|ditemukan|pulang)");
const HURT = "(?:korban(?: jiwa)?|(?:ter)?luka|cedera|meninggal|hilang|terjebak)";
const NO_ONE = `(?:${DONE} )?tidak ada (?:(?:lagi|yang|warga|orang|org) )*${HURT}(?: (?:(?:dan|atau|maupun) )?${HURT})*(?: lagi)?`;
const THANKS =
  "alhamdulillah|syukur|puji tuhan|terima ?kasih|makasih|banyak|atas bantuannya|pak|bu|min|kak|mas|mbak|ya|kok|sekarang|skrg|akhirnya|dan";
const ALLOWED = new RegExp(`\\b(?:${[EVERYONE, IS_SAFE, IS_BACK, NO_ONE, THANKS].join("|")})\\b`, "g");

const isAll = (proof: string) => {
  const [everyone, proven] = [EVERYONE, proof].map((words) => new RegExp(`\\b${words}\\b`)) as [RegExp, RegExp];
  return (words: string): boolean => {
    const line = wordsOf(spoken(words)).join(" ");
    return !words.includes("?") && everyone.test(line) && proven.test(line) && line.replace(ALLOWED, "").trim() === "";
  };
};
// "Semua sudah selamat, sudah dievakuasi": nobody is in danger any more, whoever it was told of.
export const saysAllSafe = isAll(IS_SAFE);
// "Semua sudah ketemu", where only the missing were told of.
export const saysAllBack = isAll(IS_BACK);

// "Ada korban? Ya", told in words of a danger and of nobody hurt.
export const isOfDanger = (victims: FieldState | undefined): boolean =>
  victims !== undefined && "quote" in victims && victimWords(victims.translation ?? victims.quote) === null;
