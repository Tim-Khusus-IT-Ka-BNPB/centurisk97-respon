import type { FieldState } from "../fieldState";
import { lifeWords, victimWords } from "../lifeWords";
import { findNumbers } from "../numbers";
import { folded, spoken } from "../text";

// The missing who are found again. All words here are Indonesian: those of another language as they were translated.

const FOUND = /\b(?:di)?(?:ketemu|ketemukan|temukan|temuin)\b/;
// "Pulang" and "balik" tell of someone found only where the line says who was missing: "2 warga balik ke rumah".
const BACK = /\b(?:balik|kembali|pulang|selamat|muncul)\b/;
const GONE = /\bh?ilang\b/;
const NOT_FOUND = /\b(?:belum|blm|blom|tidak|masih|dicari|mencari|nyari)\b/;
// "Ketemu 2 sandal" is nobody found.
const THINGS = /\b(?:sandal|sendal|sepatu|baju|jaket|helm|tas|dompet|motor|mobil|perahu|barang|jejak|rumah rusak)\b/;
const CLAUSE = /[.,;:!?\n]|\b(?:tapi|tetapi|tp|sedangkan|dan)\b/i;
// "Ketemu jam 2", "di rt 3" and "1 jam lalu" count nobody.
const NOBODY = /\b(?:jam|pukul|pkl|rt|rw|tanggal|tgl) ?[\d.:/]+|\b\d+ ?(?:jam|menit|hari|meter|m|km)\b/g;

function tellsFound(clause: string): boolean {
  const text = spoken(clause);
  return (FOUND.test(text) || (GONE.test(text) && BACK.test(text))) && !NOT_FOUND.test(text) && !THINGS.test(text);
}

export const saysFound = (words: string): boolean => words.split(CLAUSE).some(tellsFound);

// What the words tell of so many missing: the clause that says all of them are found, or the figures of one that says
// some are. How many are left is never reckoned: it can be read two ways.
export function foundOf(
  words: string,
  missing: number,
): { readonly all: string } | { readonly some: ReadonlySet<number> } | null {
  for (const clause of words.split(CLAUSE).filter(tellsFound)) {
    const figures = findNumbers(String(folded(clause).split(NOBODY)));
    if ([...figures].some((figure) => figure > 0 && figure < missing)) return { some: figures };
    if (figures.has(missing) && !NOT_FOUND.test(spoken(words))) return { all: clause.trim() };
  }
  return null;
}

const LOST =
  /\b(?:h?ilang|hanyut|(?:ke|ter)bawa|(?:ke|ter)seret|tenggelam|(?:belum|blm|tidak) (?:juga )?(?:ketemu|ditemukan|pulang|kembali|balik))\b/;

// Words that tell of someone missing, and of no other danger.
export const onlyMissing = (words: string): boolean =>
  LOST.test(spoken(words)) && victimWords(words) === null && lifeWords(words).every(({ quote }) => LOST.test(quote));

// "Ada korban? Ya", told in words of the missing alone.
export const isOfMissing = (victims: FieldState | undefined): boolean =>
  victims !== undefined && "quote" in victims && onlyMissing(victims.translation ?? victims.quote);

const DONE = "sudah|udah|udh|sdh|telah|berhasil";
const SAFE = `(?:selamat|aman|(?<=\\b(?:${DONE}) )(?:dievakuasi|diselamatkan|dikeluarkan|keluar|mengungsi|ngungsi|tertolong))`;
const ALL_SAFE = new RegExp(
  `\\bsemua(?:nya)? (?:(?:warga|orang|org|korban|penghuni|penduduk|${DONE}|dalam|keadaan|kondisi) )*${SAFE}\\b|\\b${SAFE} semua(?:nya)?\\b`,
);
// "Kami semua selamat" says nothing of the neighbours, and "rumah semua aman" is of no one.
const NOT_EVERYONE =
  /\b(?:kami|kita|saya|aku|(?:se)?keluarga|rumah|rmh|barang|harta|motor|mobil|ternak|sapi|kambing)(?:nya|ku)?\b/;
// Someone left out, or no more than a hope or a plea: "semua selamat kecuali nenek", "semoga semua selamat".
const NOT_SO_SAFE =
  /\b(?:belum|blm|blom|tidak(?! ada korban)|(?<!\b(?:air|banjir|hujan)(?:nya)? )(?:masih|msh)|kecuali|selain|tinggal|sisa(?:nya)?|lain(?:nya)?|semoga|moga|biar|supaya|agar|harap|doa(?:kan)?|harus|mohon|tolong|minta|butuh|kalau|kalo|klo|jika|apa(?:kah)?|hampir)\b/;

// "Semua sudah selamat, sudah dievakuasi": nobody is in danger any more, whoever it was told of.
export const saysAllSafe = (words: string): boolean =>
  !words.includes("?") &&
  !NOT_SO_SAFE.test(spoken(words)) &&
  words.split(CLAUSE).some((clause) => ALL_SAFE.test(spoken(clause)) && !NOT_EVERYONE.test(spoken(clause)));

// "Ada korban? Ya", told in words of a danger and of nobody hurt.
export const isOfDanger = (victims: FieldState | undefined): boolean =>
  victims !== undefined && "quote" in victims && victimWords(victims.translation ?? victims.quote) === null;
