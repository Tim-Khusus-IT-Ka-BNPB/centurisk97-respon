import { numberGroups } from "./phoneNumber";
import { tidy } from "./text";

declare const masked: unique symbol;
// Text that has been through maskText. The model port and stored free text accept nothing else.
export type MaskedText = string & { readonly [masked]: true };

const MASK_TOKENS = {
  reporterName: "[nama pelapor]",
  phoneNumber: "[nomor HP]",
  nik: "[NIK]",
  email: "[email]",
} as const;

export type Reporter = { readonly name: string | null; readonly number: string | null };

const LETTER_OR_DIGIT = "\\p{L}\\p{N}";
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const NO_WORDS = new RegExp([MASK_TOKENS.phoneNumber, MASK_TOKENS.nik, MASK_TOKENS.email].map(literal).join("|"), "gi");
// For the rules that read words, a number or an address is none: commas in its place end the clause there, and keep
// every other word where it stands.
export const withoutTokens = (text: string): string => text.replace(NO_WORDS, (token) => ",".repeat(token.length));

function ownNamePattern(name: string | null): RegExp | null {
  if (name === null) return null;
  const words = tidy(name).split(" ").filter(Boolean);
  if (words.length === 0) return null;
  return new RegExp(`(?<![${LETTER_OR_DIGIT}])${words.map(literal).join("\\s+")}(?![${LETTER_OR_DIGIT}])`, "giu");
}

// What stands between the digits of a number as people write it: "(415) 555-0100", "12 - 345".
const BETWEEN = "[ ().\u2010-\u2015-]{0,3}";

// The stored number is + and the country's code, then the national digits. Any written form of those digits, with or
// without 0 or that code in front (62, +62, 0062, +44 (0)), is the reporter's own number. Fewer than 7 digits need one
// of those in front, since "12345 rumah" is a count. A bracket is taken with the number only when it closes inside it.
function ownNumberPattern(number: string | null): RegExp | null {
  const [code, ...groups] = numberGroups(String(number));
  if (groups.length === 0) return null;
  const national = [...groups.join("")];
  const lead = `(?:(?:\\+|00)?${code.slice(1)}${BETWEEN}(?:0${BETWEEN})?|0${BETWEEN})${national.length < 7 ? "" : "?"}`;
  return new RegExp(`(?<![\\d+])(?:\\((?=[^)]{1,7}\\)))?${lead}${national.join(BETWEEN)}(?!\\d)`, "g");
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const PHONE_IN_BRACKETS = /\((?:\+62|62|0)[ .-]?8\d{1,3}\)[ .-]?\d{3,4}(?:[ .-]?\d{2,5}){1,2}(?!\d)/g;
// At most four digit groups, so a list of counts ("10 20 30 40 50") is never taken for an id,
// nor are the two of a point ("1.492512 124.841312").
const DIGIT_GROUPS = /(?<![\d.,])(?!\d{1,3}\.\d+ \d{1,3}\.\d)\d+(?:[ .-]\d+){0,3}(?!\d|[.,-]\d)/g;
const NATIONAL_ID_DIGITS = 16;
// The 0 of "-0.891712 119.870712" is no phone's: a decimal, with nothing or another decimal after it.
const PHONE = /(?<![\d+])(?:\+62|62|0(?!\.\d+(?: \d{1,3}\.\d|(?![ .-]?\d))))[ .-]?8(?:[ .-]?\d){7,12}(?!\d)/g;

// A number written in groups ends where digits of something else follow: a count, a date, an hour or a decimal.
const COUNTED =
  "orang|jiwa|warga|korban|kk|keluarga|anak|bayi|balita|lansia|rumah|bangunan|unit|titik|buah|desa|rt|rw|ha|hektare?|km|m|meter|cm|jam|menit|hari|rb|ribu|jt|juta|(?:jan|feb|mar|apr|mei|jun|jul|agu|sep|okt|nov|des)\\p{L}*";
const NEXT_FIGURE = [
  `\\d{1,3}(?:\\.\\d{3})* ?(?:${COUNTED})(?!\\p{L})`,
  "\\d{1,2}([-./])\\d{1,2}\\1(?:19|20)\\d\\d",
  "\\d{1,3}\\.\\d+(?![ .-]?\\d)",
  "\\d{1,2}[:/]\\d",
].join("|");
// "+1.4925 124.8413" is a place, "+15.000.000" an amount and "+10 20 30 40" counts: no number in America has +10 or +11.
const NO_NUMBER = [
  "1[01]",
  "(?:[0-6]|9[5-9]|1[0-4]\\d)\\.\\d+(?: \\d{1,3}\\.\\d|(?![ .-]?\\d))",
  "\\d{1,3}(?:\\.\\d{3})+(?![ .-]?\\d)",
].join("|");
// A number of any country, written whole: + or 00, then 8 to 15 digits, in one run or in groups. The 00 of a ticket's
// number, of an hour or of a decimal starts none.
export const WHOLE_NUMBER = new RegExp(
  `(?:\\((?=[^)]{1,7}\\)))?(?:(?<!\\d)\\+ ?|(?<![\\p{L}\\d#/-]|\\d[.,])(?<!(?:tiket|laporan|resi)[ :.]{1,3})00)(?!${NO_NUMBER})\\(?[1-9](?:\\d{7,14}|(?:(?! (?:${NEXT_FIGURE}))\\)?(?: ?[\u2010-\u2015-] ?|[ .])?\\(?\\d){7,14})(?!\\d)`,
  "giu",
);

// Removes the reporter's own full name and own number, then any phone number, NIK and email address.
export function maskText(text: string, reporter: Reporter): MaskedText {
  let result = text;
  const name = ownNamePattern(reporter.name);
  if (name) result = result.replace(name, MASK_TOKENS.reporterName);
  const number = ownNumberPattern(reporter.number);
  if (number) result = result.replace(number, MASK_TOKENS.phoneNumber);
  result = result
    .replace(EMAIL, MASK_TOKENS.email)
    .replace(WHOLE_NUMBER, MASK_TOKENS.phoneNumber)
    .replace(PHONE_IN_BRACKETS, MASK_TOKENS.phoneNumber)
    .replace(DIGIT_GROUPS, (digits) =>
      digits.replace(/\D/g, "").length === NATIONAL_ID_DIGITS ? MASK_TOKENS.nik : digits,
    )
    .replace(PHONE, MASK_TOKENS.phoneNumber);
  return result as MaskedText;
}
