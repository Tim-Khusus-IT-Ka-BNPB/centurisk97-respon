import { fieldsForHazard } from "./fields/applicable";
import { FIELDS, type FieldDefinition, type FieldId } from "./fields/catalogue";
import { applicableOptions } from "./fields/options";
import { type HazardTypeId, isSelectableHazardType, isSubtypeOf } from "./hazards";
import { lifeWords, NO, NOT_YET } from "./lifeWords";
import type { MaskedText } from "./masking";
import { MESSAGE_LANGUAGES, type MessageLanguage } from "./modelRequest";
import { findNumbers } from "./numbers";
import { withoutRefused } from "./templateParse";
import { folded, wordsOf } from "./text";
import { tellsOfDeadAlone } from "./turn/figures";

// Reply ids the model may pick; the sentence for each lives in the copy catalogue under reply.<id>.
const REPLY_IDS = ["sympathy", "thanks", "calm", "none"] as const;
type ReplyId = (typeof REPLY_IDS)[number];

// steering: the message tries to give the model orders, a role or a task; a strike when refused.
const TOPIC_IDS = ["disaster", "offTopic", "dataRequest", "steering"] as const;
type TopicId = (typeof TOPIC_IDS)[number];

// A value the reporter's words state, with those words and, for words not in Indonesian, how they
// read in Indonesian for the desk.
export type QuotedValue =
  | { readonly kind: "count"; readonly count: number; readonly quote: string; readonly translation: string | null }
  | { readonly kind: "text"; readonly text: string; readonly quote: string; readonly translation: string | null }
  | {
      readonly kind: "options";
      readonly optionIds: readonly string[];
      readonly quote: string;
      readonly translation: string | null;
    };

export type Extraction = {
  readonly fields: Partial<Record<FieldId, QuotedValue>>;
  // Someone dead or missing whom the message tells of with no figure: "bapak saya sudah berpulang".
  readonly uncounted?: readonly FieldId[];
  readonly hazardGuesses: readonly { readonly hazardType: HazardTypeId; readonly subtype: string | null }[];
  readonly lifeAtRisk: boolean;
  readonly reply: ReplyId | null;
  readonly topic: TopicId;
  // The message's language, "other" for one the page does not offer, null when not given.
  readonly language: MessageLanguage | "other" | null;
  // The message in Indonesian, for a message in another language; null otherwise.
  readonly indonesian: string | null;
  // The message puts right something told before, as the model reads it in any language.
  readonly correction: boolean;
  // The place the message names, in the reporter's own words, for the place search; null for none.
  readonly place: string | null;
  // That place's official name, when the reporter wrote it short, by a nickname or in another language
  // (jakut: Jakarta Utara). Only ever a search term, the reporter still picks from the place data, so
  // it need not be their words; null when the place is null or already written so.
  readonly placeSearch: string | null;
};

// "Ga ada", "tak seorang pun", but not "ga tau berapa", "ga ketemu" or "ga selamat".
const NEGATION = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:(?:${NO}|(?:${NOT_YET})(?= ada))` +
    "(?! (?:tahu|tau|ada kabar|ketemu|ditemukan(?! (?:adanya )?(?:korban|orang|yang|yg))|selamat|(?:ke|ter)tolong|bernyawa))" +
    "|nihil|tanpa|nol|tiada|gada|gaada)(?![\\p{L}\\p{N}])",
  "u",
);
// In a correction, words that take an earlier figure back leave none of it: "bukan meninggal", "yang hilang sudah
// ketemu". A number among them may tell of only some.
const TAKEN_BACK =
  /(?<![\p{L}\p{N}])(?:bukan|(?:sudah|telah|udah|udh|sdh|dah) (?:ketemu|ditemukan|kembali|pulang))(?![\p{L}\p{N}])/u;
const MAX_GUESSES = 4;
// Short connecting words of a text value need not appear in the message.
const MIN_CHECKED_WORD = 3;
// A place name is searched as typed: as long as the search takes.
const MAX_PLACE = 60;

type Fillable = Extract<FieldDefinition, { kind: "count" | "text" | "choice" | "multiChoice" }>;
type Item = {
  readonly field?: unknown;
  readonly value?: unknown;
  readonly quote?: unknown;
  readonly quoteIndonesian?: unknown;
} | null;
type Guess = { readonly hazardType?: unknown; readonly subtype?: unknown; readonly confidence?: unknown } | null;

// In a correction a figure told in one breath with the none may be the one refused, or the one that stands: "yang
// hilang 3 tidak ada", "tidak ada 2 yang hilang". It is no none then.
const leavesNone = (text: string): boolean =>
  NEGATION.test(text)
    ? text.split(/[,.;]/).some((part) => NEGATION.test(part) && findNumbers(part).size === 0)
    : findNumbers(text).size === 0 && TAKEN_BACK.test(text);

// The half of a correction that is not so states no figure: "3, bukan 2".
const states = (text: string, count: number, correction: boolean) =>
  count === 0
    ? findNumbers(text).has(0) || (correction ? leavesNone(text) : NEGATION.test(text))
    : findNumbers(withoutRefused(text)).has(count);

// A figure in digits, but not the 2 of "rumah2".
const DIGITS = /(?<!\p{L})\d/u;

// A count is kept only when its words state it: the number, or a none said with a negation. Words with a rendering are
// read through it alone, as half of a number in another language may be one in Indonesian ("dua blas", "telung puluh
// lima"). Digits of their own must state it too, unless a correction's Indonesian tells of none beside them: "yang
// meninggal tidak ada, yang 4 tadi salah".
function quotedCount(
  value: string,
  quote: string,
  translation: string | null,
  max: number,
  correction: boolean,
): number | null {
  if (!/^\d+$/.test(value)) return null;
  const count = Number(value);
  if (count > max) return null;
  if (translation === null) return states(quote, count, correction) ? count : null;
  const rendered = folded(translation);
  if (!states(rendered, count, correction)) return null;
  const besideNone = correction && count === 0 && DIGITS.test(rendered);
  return DIGITS.test(quote) && !besideNone && !states(quote, count, correction) ? null : count;
}

// A none that stands in the rendering alone, beside a death or a loss in the reporter's own words: "ofa niha si mate"
// tells of four dead, whatever it was read as.
const belied = (fieldId: string, quote: string): boolean =>
  (fieldId === "dead" || fieldId === "missing") &&
  !states(quote, 0, false) &&
  lifeWords(quote).some(({ unlikely }) => !unlikely);

// A text value is kept only when every word it holds is the reporter's own.
function ownWords(value: string, message: string): boolean {
  const said = new Set(wordsOf(message));
  return wordsOf(value).every((word) => word.length < MIN_CHECKED_WORD || said.has(word));
}

// The options a value names: the field's own, offered for one of the hazards, never "not known" or one that
// needs words of its own. A none stands alone, and a single choice holds one.
function quotedOptions(
  field: Extract<Fillable, { kind: "choice" | "multiChoice" }>,
  value: string,
  hazards: readonly (HazardTypeId | null)[],
): readonly string[] | null {
  const named = new Set(value.split(",").map((id) => id.trim()));
  const offered = new Set(hazards.flatMap((hazardType) => applicableOptions(field.options, hazardType)));
  const picked = field.options.filter(
    (option) =>
      offered.has(option) &&
      named.has(option.id) &&
      option.meaning !== "unknown" &&
      option.freeTextMaxLength === undefined,
  );
  if (picked.length === 0) return null;
  if (picked.length > 1 && (field.kind === "choice" || picked.some((option) => option.meaning === "none"))) return null;
  return picked.map((option) => option.id);
}

// The unit a range is told in. Models misplace a told number among ranges, so code places it.
const RANGE_UNITS: Readonly<Partial<Record<FieldId, RegExp>>> = {
  burntArea: /hektar|\bha\b/,
  farmland: /hektar|\bha\b/,
  shorelineLoss: /meter|\bm\b/,
  craterDistance: /kilo|\bkm\b/,
};
const ABOVE = /lebih dari|di atas|>/;
const BELOW = /kurang dari|di bawah|</;

// The range holding the one number told with its unit, read from the quote or else its Indonesian;
// null when none is told, more than one, or one that can be read two ways.
function rangedOption(field: Fillable, quote: string, translation: string | null): string | null {
  const unit = RANGE_UNITS[field.id as FieldId];
  if (!unit || !("options" in field)) return null;
  for (const words of translation === null ? [quote] : [quote, folded(translation)]) {
    const numbers = [...findNumbers(words)];
    if (!unit.test(words) || numbers.length !== 1 || Number.isNaN(numbers[0])) continue;
    const told = (numbers[0] as number) + (ABOVE.test(words) ? 1e-3 : BELOW.test(words) ? -1e-3 : 0);
    // Every range ends with one that holds any amount above the rest, so one always holds it.
    return (field.options.find((option) => option.upTo !== undefined && told <= option.upTo) as { id: string }).id;
  }
  return null;
}

// Whoever lost a home is not lost: "200 warga kehilangan rumah", "12 kk rumahnya hilang".
const HOME = "(?:rumah|harta|tempat tinggal)";
const LOST = new RegExp(
  `^(?!.*dampak).*(?:(?<!\\p{L}|${HOME} ?(?:nya|mereka)? )h?ilang(?!\\p{L}| ${HOME})|meninggal)`,
  "u",
);
// Nor is a house that is gone one the water stands in: "lima rumah sudah hanyut".
const GONE = /hanyut|roboh|ambruk|hancur/;
const UNDER_WATER = /rendam|genang|masuk|kebanjiran/;
const tellsOfGone = (text: string, count: number): boolean => {
  const told = text.split(/[,.;] /).filter((part) => findNumbers(part).has(count));
  return told.length > 0 && told.every((part) => GONE.test(part) && !UNDER_WATER.test(part));
};

// What says how the event is now. An option none of its words tells was read into others: the power that is out is no
// flood that is over, nor is water up to the chest one that still rises. No other field has options named so.
const OPTION_WORDS: Readonly<Record<string, RegExp>> = {
  growing:
    /makin|terus|tambah|nambah|meluas|membesar|melebar|menjalar|merambat|merembet|meninggi|susulan|naik (?:lagi|cepat)|(?:masih|msh|mulai|sedang|lagi|malah|be?l[uo][mn] berhenti) (?:naik|turun|(?:ber)?gerak|longsor|runtuh|(?:ber)?jatuh|guguran)/,
  steady: /masih|msh|be?l[uo][mn]|blm|tetap|stabil|sama|segitu|(?:tidak|gak?|nggak) (?:naik|turun)/,
  easing: /surut|reda|mengecil|berkurang|menyusut|(?:mulai|sudah|udah|agak) turun/,
  over: /berhenti|brenti|selesai|berakhir|reda|surut|api(?:nya)? (?:\p{L}+ )?mati|^(?!.*(?:listrik|lampu)).*padam/u,
  // Nor is a way in told by one round a broken bridge: who or what gets through is named.
  cars: /mobil|mbl|tru[kc]|\bbus|ambulan|kendaraan|roda ?(?:4|empat)/,
  motorbikesOnly: /motor|ojek|roda ?(?:2|dua)/,
  onFootOnly: /kaki|setapak|kendaraan/,
  waterOrAir: /p[ae]?rahu|sampan|rakit|kapal|boat|heli|udara|darat|lewat (?:air|sungai|laut)/,
  // Water up to the thighs stands between two depths, and neither is the ankles.
  ankle: /^(?!.*paha(?!m))/,
};

function extractedField(
  item: Item,
  message: string,
  allowed: ReadonlyMap<string, Fillable>,
  hazards: readonly (HazardTypeId | null)[],
  correction: boolean,
): QuotedValue | null {
  const field = allowed.get(item?.field as string);
  if (!field) return null;
  const { quote: rawQuote, value: rawValue, quoteIndonesian } = item as NonNullable<Item>;
  if (typeof rawQuote !== "string" || typeof rawValue !== "string") return null;
  const quote = folded(rawQuote);
  if (quote === "" || !message.includes(quote)) return null;
  const rendered = typeof quoteIndonesian === "string" ? quoteIndonesian.trim() : "";
  const translation = rendered === "" || folded(rendered) === quote ? null : rendered;
  const words = translation === null ? quote : `${quote} ${folded(translation)}`;
  if (field.kind === "count") {
    // Twelve missing are not twelve affected.
    if (field.id.startsWith("affected") && LOST.test(words)) return null;
    const count = quotedCount(folded(rawValue), quote, translation, field.max, correction);
    if (count === null || (count === 0 && !correction && belied(field.id, quote))) return null;
    if (field.id === "housesFlooded" && tellsOfGone(folded(translation ?? quote), count)) return null;
    // Nor does nobody dead tell that nobody is missing or hurt.
    if (count === 0 && field.id !== "dead" && tellsOfDeadAlone(words)) return null;
    return { kind: "count", count, quote, translation };
  }
  if (field.kind === "text") {
    const text = folded(rawValue);
    if (text === "" || text.length > field.maxLength || !ownWords(text, message)) return null;
    return { kind: "text", text, quote, translation };
  }
  const ranged = rangedOption(field, quote, translation);
  const optionIds = ranged === null ? quotedOptions(field, rawValue, hazards) : [ranged];
  if (optionIds === null) return null;
  // That a landslide still moves rings, so it is kept in whatever words it is told.
  const isMoving = String(optionIds) === "growing" && hazards.includes("landslide");
  if (!isMoving && OPTION_WORDS[String(optionIds)]?.test(words) === false) return null;
  return { kind: "options", optionIds, quote, translation };
}

// The model counts someone, in words of the message that do not hold the figure: "kakek umur 70 udah ga ada".
function isUncounted(id: FieldId, item: Item, message: string): boolean {
  if (id !== "dead" && id !== "missing") return false;
  const { quote, value } = item as NonNullable<Item>;
  const words = folded(String(quote));
  return Number(value) > 0 && words !== "" && message.includes(words) && !findNumbers(words).has(Number(value));
}

// Nor does it always count whoever it tells of: "pak joko udah ga ada", with a victim and nothing else. Those only hurt or
// ill are asked about, and so is who the victims of "ada korban" are.
const HURT_OR_ILL =
  /\b(?:(?:ter)?luka|c[ei]dera|lecet|memar|berdarah|keseleo|terkilir|sakit|demam|diare|batuk|flu|pilek|pusing|mual|muntah|gatal|korban|hurt|injured|wounded|sick)/;
function isUntold({ victims, trapped, ...fields }: Extraction["fields"]): boolean {
  if (victims?.kind !== "options" || String(victims.optionIds) !== "yes" || trapped) return false;
  if ([fields.dead, fields.missing, fields.injured].some((one) => one?.kind === "count" && one.count > 0)) return false;
  return !HURT_OR_ILL.test(folded(`${victims.quote} ${victims.translation}`));
}

// A model sometimes names the option where the field belongs ("heavyMachinery" for urgentNeeds). The
// one field that offers that option is meant; an option two fields offer names neither. No option is
// named as a field is (fields/spec.test.ts), so a field's own name is never read as an option.
function namedField(item: Item, allowed: ReadonlyMap<string, Fillable>): Item {
  const [owner, other] = [...allowed.values()].filter(
    (field) =>
      (field.kind === "choice" || field.kind === "multiChoice") && field.options.some((o) => o.id === item?.field),
  );
  return owner && !other ? { ...item, field: owner.id } : item;
}

// The options of one multiple-choice field told in two places are both kept, unless one of them is
// its none, which cannot stand with others: then the first told stands.
// Both are values of the same field, so both are options when it is a multiple choice.
function joined(field: Fillable, before: QuotedValue | undefined, after: QuotedValue): QuotedValue {
  if (field.kind !== "multiChoice" || before?.kind !== "options") return after;
  const optionIds = [...new Set([...before.optionIds, ...(after as typeof before).optionIds])];
  const none = field.options.some((option) => option.meaning === "none" && optionIds.includes(option.id));
  return none ? before : { ...before, optionIds };
}

function guesses(value: unknown): Extraction["hazardGuesses"] {
  if (!Array.isArray(value)) return [];
  return (value as Guess[])
    .filter((guess): guess is NonNullable<Guess> => isSelectableHazardType(guess?.hazardType))
    .sort((a, b) => Number(b.confidence ?? 0) - Number(a.confidence ?? 0))
    .slice(0, MAX_GUESSES)
    .map((guess) => {
      const hazardType = guess.hazardType as HazardTypeId;
      return { hazardType, subtype: isSubtypeOf(hazardType, guess.subtype) ? (guess.subtype as string) : null };
    });
}

// Officers read the translation as the reporter's words, so it is kept only when it could be one: some
// words, and not far longer than the message, as a line of the copy's own translations.
const translationOf = (rendered: string, message: string) =>
  rendered !== "" && rendered.length <= message.length * 2.5 + 40;

// A place name is kept only when every word of it is the reporter's own and it has letters to search.
function placeOf(value: unknown, said: string): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  if (name.length > MAX_PLACE || name.replace(/\P{L}/gu, "").length < MIN_CHECKED_WORD) return null;
  const own = new Set(wordsOf(said));
  return wordsOf(name).every((word) => own.has(word)) ? name : null;
}

// Letters, digits and the marks place names carry.
const SEARCHABLE = /^[\p{L}\p{N} .,'-]+$/u;

function placeSearchOf(value: unknown, place: string | null): string | null {
  if (place === null || typeof value !== "string") return null;
  const name = value.trim();
  if (name.length > MAX_PLACE || !SEARCHABLE.test(name) || name.replace(/\P{L}/gu, "").length < MIN_CHECKED_WORD)
    return null;
  return name.toLowerCase() === place.toLowerCase() ? null : name;
}

function languageOf(value: unknown): Extraction["language"] {
  if (value === "other") return "other";
  return MESSAGE_LANGUAGES.find((id) => id === value) ?? null;
}

// "Salapan" is eight in Minangkabau and nine in Sundanese, and the model takes one for the other. Where a nine is told
// too, its figures stand.
function inEights(answer: Readonly<Record<string, unknown>>, said: string): Readonly<Record<string, unknown>> {
  if (answer.language !== "min" || !/\bsalapan\b/.test(said) || /9|\bsambilan\b/.test(said)) return answer;
  return JSON.parse(
    JSON.stringify(answer)
      .replace(/(?<![\d.])9(?=0*(?!\d))/g, "8")
      .replace(/sembilan/gi, "delapan"),
  );
}

// Keeps from a model's answer only what the reporter's masked message supports. Everything
// else, including any sentence the model wrote for the reporter, is dropped; the translation is kept
// for the desk only.
export function validateExtraction(output: unknown, message: MaskedText, hazardType: HazardTypeId | null): Extraction {
  const said = folded(message);
  const answer = inEights(Object(output), said);
  const hazardGuesses = guesses(answer.hazardGuesses);
  const allowed = new Map<string, Fillable>();
  // Before the hazard type is chosen a value of any type is kept; choosing the type drops what it rules out.
  for (const field of hazardType === null ? FIELDS : fieldsForHazard(hazardType)) {
    if (field.kind === "count" || field.kind === "text" || field.kind === "choice" || field.kind === "multiChoice")
      allowed.set(field.id, field);
  }
  // Options offered for one hazard only are read against the type chosen, or every one guessed: after a quake and the
  // landslide it brought, a torch is asked for the landslide.
  const hazards = hazardType === null ? [null, ...hazardGuesses.map((guess) => guess.hazardType)] : [hazardType];
  const correction = answer.correction === true;
  const fields: Partial<Record<FieldId, QuotedValue>> = {};
  const uncounted: FieldId[] = [];
  if (Array.isArray(answer.fields)) {
    for (const item of answer.fields as Item[]) {
      const named = namedField(item, allowed);
      const kept = extractedField(named, said, allowed, hazards, correction);
      const id = named?.field as FieldId;
      if (kept) fields[id] = joined(allowed.get(id) as Fillable, fields[id], kept);
      else if (isUncounted(id, item, said)) uncounted.push(id);
    }
  }
  if (isUntold(fields)) uncounted.push("victims");
  const reply = REPLY_IDS.find((id) => id === answer.reply) ?? null;
  const topic = TOPIC_IDS.find((id) => id === answer.topic) ?? "disaster";
  const language = languageOf(answer.language);
  const rendered = typeof answer.indonesian === "string" ? answer.indonesian.trim() : "";
  const indonesian = language === null || language === "id" || !translationOf(rendered, message) ? null : rendered;
  const place = placeOf(answer.place, said);
  const placeSearch = placeSearchOf(answer.placeSearch, place);
  return {
    fields,
    ...(uncounted.length > 0 ? { uncounted } : {}),
    hazardGuesses,
    lifeAtRisk: answer.lifeAtRisk === true,
    reply,
    topic,
    language,
    indonesian,
    correction,
    place,
    placeSearch,
  };
}
