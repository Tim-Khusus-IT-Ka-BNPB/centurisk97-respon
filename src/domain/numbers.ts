import { folded } from "./text";

const UNITS: Readonly<Record<string, number>> = {
  nol: 0,
  satu: 1,
  dua: 2,
  tiga: 3,
  empat: 4,
  lima: 5,
  enam: 6,
  tujuh: 7,
  delapan: 8,
  sembilan: 9,
  sepuluh: 10,
  sebelas: 11,
  seratus: 100,
};
const MULTIPLIERS: Readonly<Record<string, number>> = { puluh: 10, ratus: 100 };

// A dot before exactly three digits groups thousands ("1.250"), any other dot or comma is decimal.
const THOUSANDS_DOT = /(\d)\.(?=\d{3}(?!\d))/g;
const NUMERAL = /\d+(?:[.,]\d+)?/g;

// Reads written numbers left to right: thousands so far, the part below a thousand, and the
// last unit word not yet placed. "puluh", "ratus" and "belas" place only the unit before them.
// Each part fits under the one before it. Where one does not, two numbers or a range were told, never their sum, and
// NaN stands for them: "dua tiga orang", "dua puluh tiga puluh orang", "jam tujuh lima orang".
function writtenNumbers(text: string, found: Set<number>): void {
  let thousands = 0;
  let below = 0;
  let unit: number | null = null;
  let open = false;
  let room = Number.POSITIVE_INFINITY;
  const place = (amount: number, left: number) => {
    below += amount < room ? amount : Number.NaN;
    if (amount > 0) room = left;
    unit = null;
  };
  const placeUnit = () => place(unit ?? 0, unit === 100 ? 100 : 1);
  const close = () => {
    placeUnit();
    if (open) found.add(thousands + below);
    thousands = 0;
    below = 0;
    open = false;
    room = Number.POSITIVE_INFINITY;
  };
  for (const word of text.split(/[^a-z]+/)) {
    if (Object.hasOwn(UNITS, word)) {
      placeUnit();
      unit = UNITS[word] as number;
      open = true;
    } else if (word === "seribu" || (word === "ribu" && open)) {
      // "seribu" is one thousand; "ribu" multiplies everything below a thousand before it.
      placeUnit();
      thousands = thousands === 0 ? (word === "seribu" ? 1 : below) * 1000 : Number.NaN;
      below = 0;
      room = 1000;
      open = true;
    } else if (word === "belas" && unit !== null) {
      place(unit + 10, 1);
    } else if (Object.hasOwn(MULTIPLIERS, word) && unit !== null) {
      place(unit * (MULTIPLIERS[word] as number), MULTIPLIERS[word] as number);
    } else {
      close();
      // One person, and never a part of the number before: "meninggal dua, seorang luka".
      if (word === "seorang") found.add(1);
    }
  }
  close();
}

// Digits followed by a number word: "3 ribu" is 3000.
const DIGITS_THEN_WORD = /(?<![\d.,])(\d+(?:[.,]\d+)?) (ribu|ratus|puluh)(?![a-z])/g;
const WORD_FACTOR: Readonly<Record<string, number>> = { ribu: 1000, ratus: 100, puluh: 10 };

// Nobody at all, and no figure: "tidak ada seorang pun", "satu orangpun".
export const NOT_ONE = "(?:seorang|satu|1)(?: (?:orang|warga|korban|jiwa))? ?pun(?![a-z])";
const NO_FIGURE = new RegExp(`(?<![a-z\\d.,]|(?:puluh|ratus|ribu) )${NOT_ONE}`);

// Every number a text states, in digits ("1.250", "2,5") or in Indonesian words ("dua belas"), and NaN for words that can
// be read two ways.
export function findNumbers(text: string): ReadonlySet<number> {
  const words = folded(text);
  const found = new Set<number>();
  const digits = String(words.split(NO_FIGURE))
    .replace(THOUSANDS_DOT, "$1")
    .replace(DIGITS_THEN_WORD, (_match, numeral: string, word: string) =>
      String(Number(numeral.replace(",", ".")) * (WORD_FACTOR[word] as number)),
    );
  for (const numeral of digits.match(NUMERAL) ?? []) {
    found.add(Number(numeral.replace(",", ".")));
  }
  writtenNumbers(digits, found);
  return found;
}
