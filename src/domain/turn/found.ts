import { findNumbers } from "../numbers";
import { folded, spoken, wordsOf } from "../text";

// What the words tell of the missing. All of them are Indonesian: those of another language as they were translated.

const LOST =
  /\b(?:h?ilang|hanyut|(?:ke|ter)bawa|(?:ke|ter)seret|tenggelam|(?:be?l[uo][mn]|blm|lom|tidak) (?:juga )?(?:ketemu|ditemukan|pulang|kembali|balik))\b/;
export const saysLost = (words: string): boolean => LOST.test(spoken(words));
// "Tidak ada yang hilang", which puts right what was told of them.
const NONE_LOST = /\b(?:tidak|bukan) (?:[a-z]+ ){0,4}(?:h?ilang|hanyut)\b/;
export const saysNoneLost = (words: string): boolean => NONE_LOST.test(spoken(words));

// "Yg ilang tadi udah ketemu" says when they were found, and not when it happened.
const FOUND = /(?<!\b(?:be?l[uo][mn]|blm|lom) (?:juga )?)\b(?:ketemu|di(?:ke)?temukan|pulang|balik|kembali|muncul)\b/;
export const saysFound = (words: string): boolean => FOUND.test(spoken(words));

// That they are found is taken only from a clause that says it plainly and holds nothing else: a wish, a question, a
// helper who was met or the way they were found leaves the figure to an officer.
const DONE = "(?:sudah|udah|udh|sdh|dah|telah)";
const NOW_FOUND = new RegExp(`\\b${DONE} (?:ketemu|di(?:ke)?temukan|pulang)\\b`);
const BESIDE =
  /^(?:yang|yg|nya|h?ilang|orang|org|dari|semua(?:nya)?|selamat|alhamdulillah|syukur|puji|tuhan|terima|kasih|makasih|banyak|pak|bu|min|kak|mas|mbak|belas|puluh|ratus)$/;
// "Udah ketemu pak, tapi udah ga ada" tells on.
const TELLS_ON = new RegExp(`^(?:(?:tapi|tetapi|tp|namun|cuma)\\b|${DONE} tidak ada$)`);
// Or the search goes on: "sudah pulang semua, pencarian lanjut besok".
const SOME_LEFT =
  /\b(?:be?l[uo][mn]|blm|lom|lagi|pencarian(?:nya)?|(?:di)?lanjut(?:kan|in)?|besok|bsk|tinggal|sisa(?:nya)?|kecuali|(?:di|men)?cari|nyari|baru|sebagian|separ(?:uh|oh?))\b/;
// But not where the message begins or ends with the search over: "udah ketemu semua, pencarian dihentikan". "Dihentikan
// sementara" is no end.
const OVER =
  "pencarian(?:nya)? (?:(?:sudah|udah|telah|resmi) )*(?:dihentikan|ditutup|diakhiri|selesai|berakhir|berhenti|usai|stop)";
const CLEANS =
  "(?:di)?lanjut(?:kan|in)? (?:bersih|beres)\\p{L}*(?:[ -](?:(?:bersih|beres)\\p{L}*|lumpur|rumah|puing|jalan|sampah))*";
const WITH_OVER =
  "(?: (?:pak|bu|min|kak|mas|mbak|ya|terima|kasih|makasih|alhamdulillah|tadi|pagi|siang|sore|malam|kemarin|hari|ini|jam|\\d+|(?:oleh )?(?:tim )?(?:sar|basarnas|bpbd)))*";
const SEARCH_OVER = new RegExp(
  `^(?:(?:alhamdulillah|info|pak|bu)[ ,:]+)*${OVER}${WITH_OVER} ?[,.;!]|\\b(?:${OVER}|${CLEANS})${WITH_OVER}[ .!]*$`,
  "gu",
);
// "Dua-duanya", "ketiganya" and "1nya" are figures too.
const OF_THEM = /\b(?:ke|(?:dua|tiga|empat)[ -])?(\d+|dua|tiga|empat)nya\b/g;

// "Orang orang sudah pulang semua" is of whoever helped, but for "orang yang hilang" and "3 orang".
const HELPERS = /^(?=.*\b(?:orang|org)\b)(?=.*\bpulang\b)(?!.*\bh?ilang\b)/;

// The figures of such a clause; null for any other.
function figuresOf(clause: string): ReadonlySet<number> | null {
  const line = spoken(clause);
  if (!NOW_FOUND.test(line)) return null;
  const words = wordsOf(line.replace(NOW_FOUND, "").replace(OF_THEM, "$1"));
  // "Laki2" holds a figure and is none.
  const isFigure = (word: string) => /^(?:\d+|[a-z]+)$/.test(word) && findNumbers(word).size > 0;
  if (!words.every((word) => BESIDE.test(word) || isFigure(word))) return null;
  const figures = findNumbers(words.join(" "));
  return figures.size === 0 && HELPERS.test(line) ? null : figures;
}

// What the words say of so many missing: the clause that tells all of them found, or the figures of one that tells some
// are. How many are left is never reckoned: it can be read two ways.
export function foundOf(
  words: string,
  missing: number,
): { readonly all: string } | { readonly some: ReadonlySet<number> } | null {
  const clauses = words
    .split(/[.,;:!\n]/)
    .map((clause) => clause.trim())
    .filter((clause) => clause !== "");
  const found = clauses.flatMap((clause, at) => {
    const figures = TELLS_ON.test(spoken(String(clauses[at + 1]))) ? null : figuresOf(clause);
    return figures === null ? [] : [{ clause, figures }];
  });
  const some = found.find(({ figures }) => [...figures].some((one) => one > 0 && one < missing));
  if (some) return { some: some.figures };
  const all = found.find(({ figures }) => [...figures].every((one) => one === missing));
  return all === undefined ||
    folded(words)
      .split(SEARCH_OVER)
      .some((part) => SOME_LEFT.test(part))
    ? null
    : { all: all.clause };
}
