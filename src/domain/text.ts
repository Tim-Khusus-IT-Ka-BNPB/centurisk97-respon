// What a reader cannot see but a model reads: format characters (zero-width, bidi controls, the tag
// block that smuggles text) and lone surrogates. Lone halves go in the same pass as what lies between
// them, so a removal never pairs two into a new tag character.
const INVISIBLE = /[\p{Cf}\p{Cs}]/gu;

// The digits of any script come in runs of ten that begin at its zero.
const FOREIGN_DIGIT = /(?![0-9])\p{Nd}/gu;
function plainDigit(digit: string): string {
  const code = digit.codePointAt(0) as number;
  let before = 0;
  while (/\p{Nd}/u.test(String.fromCodePoint(code - before - 1))) before += 1;
  return String(before);
}

// Words as a person sees them: compatibility forms folded, digits of any script as 0 to 9, and nothing invisible left.
// A family emoji falls apart into its people.
export const visible = (text: string): string =>
  text.normalize("NFKC").replace(INVISIBLE, "").replace(FOREIGN_DIGIT, plainDigit);

// One space between words, no control characters, compatibility forms folded, nothing invisible.
export function tidy(text: string): string {
  return visible(text)
    .replace(/\p{Cc}/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// A figure typed against its word: "2org", "3rumah".
const GLUED = /(\d)(?=(?:orang|org|jiwa|warga|korban|anak|kk|rumah|rmh|unit|meninggal|hilang|luka)(?!\p{L}))/gu;
// Lower case without emphasis marks and quote characters, for matching words.
export function folded(text: string): string {
  return tidy(text)
    .toLowerCase()
    .replace(/[*_~`"'‘’“”]/g, "")
    .replace(GLUED, "$1 ");
}

// Letter and digit words of a text, case folded.
export function wordsOf(text: string): string[] {
  return folded(text)
    .split(/[^\p{L}\p{N}]/u)
    .filter((word) => word !== "");
}

// Short answers as people type them, in the words the buttons use: "Gak tau." is "tidak tahu".
export function spoken(text: string): string {
  return folded(text)
    .replace(/[.!?]+$/, "")
    .replace(/\b(?:e?ngg?ak?|gak?|gk|kagak|tdk|tak)\b/g, "tidak")
    .replace(/\btau\b/g, "tahu")
    .replace(/^(?:be?l[uo][mn]|blm|lom|kurang) tahu$/, "tidak tahu");
}
