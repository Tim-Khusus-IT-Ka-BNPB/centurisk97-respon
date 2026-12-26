import { countOf, type FieldStates, type NeighbourhoodValue } from "../fieldState";
import { FIELDS, type FieldId } from "../fields/catalogue";
import { NO } from "../lifeWords";
import { findNumbers } from "../numbers";
import { isCorrecting } from "../templateParse";
import { folded, wordsOf } from "../text";

// What the words around a figure say of it.

type CountField = Extract<(typeof FIELDS)[number], { readonly kind: "count" }>;
const PEOPLE = /\b(?:orang|org|korban|jiwa)\b/;
const BESIDE = /^(?:eh+|loh|lho|deng|ding|dong|deh|sih|kak|min|mas|mbak|orang|org|jiwa|aja|saja|doang)$/;
const IN_WORDS = /^(?:belas|puluh|ratus|ribu)$/;

// The one figure a part of a line tells: null where it tells nothing at all, and NaN where it tells anything else.
function onlyFigure(part: string): number | null {
  const words = wordsOf(part).filter((word) => !BESIDE.test(word) && !isCorrecting(word));
  if (words.length === 0) return null;
  const [figure, ...more] = findNumbers(words.join(" "));
  const isFigure = more.length === 0 && words.every((word) => IN_WORDS.test(word) || findNumbers(word).size > 0);
  return isFigure ? (figure as number) : Number.NaN;
}

// "Eh salah, bukan 3 tapi 5" and "5, bukan 3", with nothing else in the line: the one count told as 3 is 5. Where two
// were, or the hour or the RT too, it can be read two ways and the words are the story's.
export function figurePutRight(
  text: string,
  states: FieldStates,
): { readonly fieldId: FieldId; readonly count: number } | null {
  const line = folded(text);
  const [before, refused, ...more] = line.split(/\bbukan\b/);
  if (refused === undefined || more.length > 0) return null;
  const [wrong, ...rest] = refused.split(/,|\b(?:tapi|tetapi|melainkan)\b/).map(onlyFigure);
  const [right, ...others] = [onlyFigure(before as string), ...rest].filter((told) => told !== null);
  if (others.length > 0) return null;
  const { eventTime, neighbourhood } = states;
  const time = eventTime?.state === "value" ? (eventTime.value as { readonly localTime?: string }) : {};
  const { rt, rw } = (neighbourhood?.state === "value" ? neighbourhood.value : {}) as Partial<NeighbourhoodValue>;
  const hour = Number(time.localTime?.slice(0, 2));
  if ([hour, hour - 12, hour + 12, Number(rt), Number(rw)].includes(wrong as number)) return null;
  // Only a count holds a number.
  const [field, another] = (FIELDS as readonly CountField[]).filter(
    ({ id, unit }) => (unit === "people" || !PEOPLE.test(line)) && countOf(states[id]) === wrong,
  );
  if (field === undefined || another || !(Number(right) <= field.max)) return null;
  return { fieldId: field.id, count: right as number };
}

// "Skrg yg meninggal udah 3": how many there are by now.
const BY_NOW =
  /\b(?:sekarang|skrg|skrang|skr|kini|saat ini|update|ter(?:baru|kini|akhir)|sudah|udah|udh|sdh|(?:men)?jadi|jd|total(?:nya)?)\b/;
export const tellsByNow = (text: string): boolean => BY_NOW.test(folded(text));

// In any language, and as people mistype it.
const DEATH = new RegExp(
  `(?<!\\p{L})(?:m(?:e|a|eu)?nin?gg?a[li]?|menewaskan|ninggal|wafat|tewas|gugur|mati|matek|mate[iy]?|padem|seda|sedo|maot|pupus|tilar|md|jena[sz]ah|jasad|mayat|korban jiwa|died|dead|deaths?|killed|passed away|(?:${NO}) (?:bernyawa|tertolong))(?:nya|e|ne)?(?!\\p{L})`,
  "u",
);
export const tellsOfDead = (text: string): boolean => DEATH.test(folded(text));
// Of any language too: "ane anyud tuah dadua" are the ones swept away, and nobody told dead.
const SWEPT =
  /(?<!\p{L})(?:(?:ter|ke|ka)?h?anyu[dt]|hanyuik|palid|kintir|keli|(?:ter|ke|ka)(?:seret|bawa)|tenggelam|leungit|h?ilang|ical|missing|swept away|washed away)(?!\p{L})/u;
export const tellsOfLostAlone = (text: string): boolean => SWEPT.test(folded(text)) && !tellsOfDead(text);
const OTHER_VICTIMS =
  /\b(?:luka|terluka|cedera|hilang|hanyut|terjebak|kejebak|tertimbun|ketimbun|sakit|selamat|aman|semua|sama sekali)\b|\bkorban(?! (?:jiwa|meninggal|tewas))/;
export const tellsOfDeadAlone = (text: string): boolean => tellsOfDead(text) && !OTHER_VICTIMS.test(folded(text));
