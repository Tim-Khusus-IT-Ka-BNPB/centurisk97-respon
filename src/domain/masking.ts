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

// Begun only where its run of letters begins, so a long run is read once.
const EMAIL = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// At most four digit groups, so a list of counts ("10 20 30 40 50") is never taken for an id,
// nor are the two of a point ("1.492512 124.841312"). An id begins with its province's code: never with 0 or 628, as a
// phone number and the figure after it do, nor with years in a row.
const DIGIT_GROUPS =
  /(?<![\d.,])(?!0|62[ .-]?8|(?:(?:19|20)\d\d\D){2}20)(?!\d{1,3}\.\d+ \d{1,3}\.\d)\d+(?:[ .-]\d+){0,3}(?!\d|[.,-]\d)/g;
const NATIONAL_ID_DIGITS = 16;
// Those digits in one run, or as "32.01.01.010101.0001", whatever stands beside them; not the decimals of a figure.
const NATIONAL_ID = /(?<!\d|\d[.,])(?!0|628)\d{16}(?!\d)|(?<!\d)\d\d([ .-])\d\d\1\d\d\1\d{6}\1\d{4}(?!\d)/g;

// In fours, or as its place, day and running number, whatever figure stands before it; the year of a date begins none.
const NATIONAL_ID_IN_GROUPS =
  /(?<!\d|\d[./-])(?!0|628|(?:(?:19|20)\d\d\D){2}20)(?:\d{4}([ .-])\d{4}\1\d{4}\1|\d{6}([ .-])\d{6}\2)\d{4}(?!\d)/g;

// A number written in groups ends where digits of something else follow: a count, a date, an hour or a decimal.
const PEOPLE_OR_HOUSES =
  "orang|org|jiwa|warga|korban|tewas|meninggal|hilang|luka|siswa|santri|penumpang|pekerja|pasien|kk|keluarga|anak|bayi|balita|lansia|rumah|bangunan|unit|titik|buah";
const COUNTED = `${PEOPLE_OR_HOUSES}|desa|rt|rw|ha|hektare?|km|m|meter|cm|jam|menit|hari|thn|tahun|rb|ribu|jt|juta|(?:jan|feb|mar|apr|mei|jun|jul|agu|sep|okt|nov|des)\\p{L}*`;
// The month of a date, between marks of one kind, and its year.
const MONTH = "(?:-\\d\\d?-|\\.\\d\\d?\\.|/\\d\\d?/)";
const YEAR = "(?:19|20)\\d\\d";
const NEXT_FIGURE = [
  `\\d{1,3}(?:\\.\\d{3})* ?(?:${COUNTED})(?!\\p{L})`,
  `\\d{1,2}${MONTH}${YEAR}`,
  "\\d{1,3}\\.\\d+(?![ .-]?\\d)",
  "\\d{1,2}[:/]\\d",
  // No number ends in a group of one, unless each digit stands alone: "5 ekor sapi".
  "(?<!\\D\\d\\D{1,3})\\d \\p{L}",
].join("|");
// What people put between a number and what follows it: a space or some, a dash, a dot or a slash or two with or without
// them, a comma (with a space only after three digits: "08, 120, 150" is a list), a new line.
const APART = "[ \\t]{1,3}| ?[\u2010-\u2015/_.-]{1,2} ?|,|(?<=\\d{3}), |[ \\t]?\\r?\\n[ \\t]?";
// A number long enough to be whole, with a group of three or more last, ends before a figure and its word, whatever
// the word is: "12 terjebak".
const WHOLE_BEFORE = `(?<=\\d{3})(?=(?:${APART})[1-9]\\d{0,3} ?\\p{L})`;
// "+1.4925 124.8413" is a place, "+15.000.000" an amount and "+10 20 30 40" counts: no number in America has +10 or +11.
const NO_NUMBER = [
  "1[01]",
  "(?:[0-6]|9[5-9]|1[0-4]\\d)\\.\\d+(?: \\d{1,3}\\.\\d|(?![ .-]?\\d))",
  "\\d{1,3}(?:\\.\\d{3})+(?![ .-]?\\d)",
].join("|");
// A number of any country, written whole: + or 00, then 8 to 15 digits, in one run or in groups. The 00 of a ticket's
// number, of an hour or of a decimal starts none.
const OPENED = "(?:\\((?=[^)]{1,7}\\)))?";
const WITH_CODE = "(?:(?<!\\d)\\+ ?|(?<![\\p{L}\\d#/-]|\\d[.,])(?<!(?:tiket|laporan|resi)[ :.]{1,3})00)";
const NEXT_DIGIT = `(?:(?!(?: | ?[\u2010-\u2015-] ?)(?:${NEXT_FIGURE}))\\)?(?: ?[\u2010-\u2015-] ?|[ .])?\\(?\\d)`;
export const WHOLE_NUMBER = new RegExp(
  `${OPENED}${WITH_CODE}(?!${NO_NUMBER})\\(?[1-9](?:\\d{7,14}|${NEXT_DIGIT}{9,13}${WHOLE_BEFORE}|${NEXT_DIGIT}{7,14})(?!\\d)`,
  "giu",
);

// Between its own groups too, where three digits or more follow: "0812 - 3456 - 7890", "0812,3456,7890".
const GROUPED = `[ .\u2010-\u2015-]|(?:${APART})(?=\\d{3})`;
const BRACKETED = "[ .\u2010-\u2015-]| [\u2010-\u2015-] ";
// The digits after a number's start, up to the figure of something else. Where that leaves too few, it was its own.
const digitOf = (apart: string, digits: string) => `(?:(?!(?:${APART})(?:${NEXT_FIGURE}))(?:${apart})?${digits})`;
const upToFigure = (apart: string, digits: string, count: string) =>
  `(?:${digitOf(apart, digits)}${count}|(?:(?:${apart})?${digits})${count})(?!\\d)`;
// An Indonesian mobile number by how it starts, up to its 8. In one run it is whole at 10 digits, whatever follows.
// "08.30 25-12-2026" is an hour and its date: a start that is split is of a number only while no other figure follows.
const SPLIT_DIGIT = `(?:(?! (?:${NEXT_FIGURE}))[ .-]?\\d)`;
const mobile = (start: string) =>
  new RegExp(
    `${start}8(?:(?=\\d)(?:\\d{8,11}(?!\\d)|${digitOf(GROUPED, "\\d")}{9,11}${WHOLE_BEFORE}|${upToFigure(GROUPED, "\\d", "{7,12}")})` +
      `|(?:${SPLIT_DIGIT}{9,11}${WHOLE_BEFORE}|${SPLIT_DIGIT}{7,12})(?!\\d))`,
    "giu",
  );
const AFTER_CODE = `(?:${APART}|[ .-])?`;
const PHONE_WITH_CODE = mobile(`${OPENED}${WITH_CODE}\\(?62\\)?${AFTER_CODE}(?:\\(?0\\)? ?)?`);
// The 0 of these is no phone's: a decimal, with nothing or another decimal after it ("-0.891712 119.870712"); a day or a
// month with its year ("08-12-2026 1500 jiwa", "17-08-2026"); a day or an hour before a figure and its word; an hour up
// to another, or a day and its hour ("08.00-12.00", "tgl 08 12.30 1500 jiwa").
const NO_PHONE = [
  "\\.\\d+(?: \\d{1,3}\\.\\d|(?![ .-]?\\d))",
  `8(?:${MONTH}(?:${YEAR}|\\d\\d)|[-./]${YEAR})(?![.-]?\\d)`,
  "8[-./]\\d\\d? \\d{1,6} ?\\p{L}",
  "8(?:[.:][0-5]\\d ?[\u2010-\u2015-] ?| )[0-2]?\\d[.:][0-5]\\d(?:(?![ .-]?\\d)| \\d{1,6} ?\\p{L})",
].join("|");
// Nor is that of a report's own number: "LA-081226-15".
const PHONE = mobile(`(?<![\\d+]|\\bLA-(?=\\d{6}-\\d{1,4}(?![\\d-])))(?:\\+?62${AFTER_CODE}|0(?!${NO_PHONE})[ .-]?)`);
const PHONE_IN_BRACKETS = new RegExp(
  `\\((?:\\+62|62|0)[ .-]?8\\d{1,3}\\)(?:${BRACKETED})?\\d{3,4}(?:(?:${BRACKETED})?\\d{3,5}${WHOLE_BEFORE}|${upToFigure(BRACKETED, "\\d{2,5}", "{1,2}")})`,
  "giu",
);
// With no 0 in front, in one run or as "812-3456-7890": not a sum of money, a count or a decimal, nor a run that ends in
// five zeros ("rugi 85000000000").
const PHONE_BARE = new RegExp(
  `(?<![\\p{L}\\d.,+#/-]|rp[ .]{1,2})8[1235789](?!\\d*0{5}(?!\\d))(?:\\d{8,10}|\\d([ -])\\d{4}\\1\\d{3,4})(?!\\d|[.,]\\d| ?(?:${PEOPLE_OR_HOUSES}|rupiah)(?!\\p{L}))`,
  "giu",
);

// A number told in words, digit by digit, in Indonesian and in each language a page is in: "nol wolu siji loro telu".
const written = (words: string) =>
  `(?:${words.replace(/[aeo]/g, (vowel) => ({ a: "[a\u00e2]", e: "[e\u00e9\u00e8]", o: "[o\u00f6]" })[vowel] as string)})['\u2019\u02bc]?(?![${LETTER_OR_DIGIT}])`;
const ZERO = written("nol|enol|kosong|nul|zero");
const TWO_WORDS = "dua|duwa|duo|dhuwa|loro|kalih|due|rua|duluwo|khua|two";
const SIX_WORDS = "enam|anam|onom|enem|nem|ennem|nenem|nam|nom|genep|jahawen|enneng|annang|annan|olomo|ono|six";
const EIGHT_WORDS =
  "delapan|dalapan|dalapang|lapan|salapan|wolu|walu|waluh|ualu|ualuh|ballu|baluq?|kutus|hanya|arua|karua|sagantuju|eight";
const DIGIT_WORD = `(?:${ZERO}|${written(
  [
    "satu|siji|setunggal|hiji|settong|besik|siki|sekeq|sopoq|ciek|sada|sara|sa|sai|asa|ije|seddi|se're|mesa|misa|tuwewu|one",
    TWO_WORDS,
    "tiga|tigo|telu|tello|tellu|tilu|tolu|talu|tallu|totolu|lhee|three",
    "empat|ampat|ampa|ampek|opat|opato|papat|sekawan|empa|epat|pak?|eppa|appa|a'pa|peuet|ofa|four",
    "lima|limo|lime|lema|limong|gangsal|five",
    SIX_WORDS,
    "tujuh|tuju|tujuah|tujoh|pitu|petto|fitu|uju|seven",
    EIGHT_WORDS,
    "sembilan|sambilan|sambilang|songo|sanga|siah?|siwa[hq]?|sikureueng|jalatien|k?asera|salapang|tio|nine",
  ].join("|"),
)})`;
const TENS_WORD = "(?:p[ou]?l[ou]a?h?|belas|baleh|welas)";
// The figure of people or houses after it is of these, but "anak saya hilang" after its last digit counts nobody.
const COUNT_IN_WORDS =
  `${DIGIT_WORD}(?: ${TENS_WORD}(?: ${DIGIT_WORD})?)? (?:r?atus|ratuih|r[ei]bu|${PEOPLE_OR_HOUSES}|wong|tiyang|jalma|oreng|or\u00e9ng|jadma` +
  "|jelma|urang|[hk]alak|niha|ureueng|oloh|tauw?a?|people|omah|griya|imah|compok|umah|bale|jabu|bagas|omo|rumoh|lamban|huma|bola|balla|banua|bele|houses?)" +
  `(?![${LETTER_OR_DIGIT}]| (?:saya|sy|aku|kami|kita)(?!\\p{L}))`;
const digitWords = (guard: string) =>
  `(?:[\\s,.\u2010-\u2015/-]{1,3}${guard}${DIGIT_WORD}(?: ${TENS_WORD}(?![${LETTER_OR_DIGIT}]))?){8,}`;
// It begins as one does, with a 0, 62 or its 8, so that no count before it is taken, and is nine digits long at least.
const PHONE_IN_WORDS = new RegExp(
  `(?<![${LETTER_OR_DIGIT}])(?:${ZERO}|(?:${written(SIX_WORDS)} ${written(TWO_WORDS)} )?${written(EIGHT_WORDS)}(?! ${ZERO}))` +
    `(?:${digitWords(`(?!${COUNT_IN_WORDS})`)}|${digitWords("")})`,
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
    .replace(PHONE_WITH_CODE, MASK_TOKENS.phoneNumber)
    .replace(WHOLE_NUMBER, MASK_TOKENS.phoneNumber)
    .replace(PHONE_IN_BRACKETS, MASK_TOKENS.phoneNumber)
    .replace(NATIONAL_ID, MASK_TOKENS.nik)
    .replace(NATIONAL_ID_IN_GROUPS, MASK_TOKENS.nik)
    .replace(DIGIT_GROUPS, (digits) =>
      digits.replace(/\D/g, "").length === NATIONAL_ID_DIGITS ? MASK_TOKENS.nik : digits,
    )
    .replace(PHONE, MASK_TOKENS.phoneNumber)
    .replace(PHONE_BARE, MASK_TOKENS.phoneNumber)
    .replace(PHONE_IN_WORDS, MASK_TOKENS.phoneNumber);
  return result as MaskedText;
}
