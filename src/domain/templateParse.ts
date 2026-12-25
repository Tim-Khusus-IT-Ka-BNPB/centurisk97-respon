import { UNIT as MEASURE, MONTH } from "./eventTime";
import { type FieldId, fieldById } from "./fields/catalogue";
import type { HazardTypeId } from "./hazards";
import { countedNow, type LifeWords, lifeWords, NO, NOT_YET, saidNow, victimWords } from "./lifeWords";
import { type MaskedText, withoutTokens } from "./masking";
import { findNumbers } from "./numbers";
import { folded } from "./text";

// The words a reporter uses for each count. "mengungsi" after "keluarga" or "kk" counts families, not people.
const COUNT_WORDS: readonly (readonly [FieldId, string])[] = [
  ["displacedFamilies", "keluarga mengungsi|kk mengungsi"],
  ["affectedFamilies", "keluarga terdampak|kk terdampak"],
  ["affectedPeople", "warga terdampak|orang terdampak|jiwa terdampak"],
  ["injuredInpatient", "dirawat inap|rawat inap"],
  ["housesHeavy", "rusak berat"],
  ["housesModerate", "rusak sedang"],
  ["housesLight", "rusak ringan"],
  ["housesFlooded", "terendam"],
  ["healthFacilities", "fasilitas kesehatan|puskesmas"],
  ["worshipPlaces", "tempat ibadah|masjid|gereja"],
  ["dead", "meninggal(?: dunia)?|tewas|wafat|korban jiwa|md\\b"],
  ["missing", "hilang"],
  ["injured", "luka-luka|luka2|(?:ter)?luka(?: (?:berat|ringan|parah|sedang))?|ll\\b"],
  ["displacedPeople", "(?<!keluarga |kk )(?:mengungsi|pengungsi)"],
  ["schools", "sekolah"],
  ["roads", "jalan|jembatan"],
];

const HAZARD_WORDS: readonly (readonly [HazardTypeId, RegExp])[] = [
  ["forestFire", /kebakaran hutan|karhutla|lahan terbakar|hutan terbakar/],
  ["buildingFire", /kebakaran (?:rumah|gedung|pasar|toko)|rumah terbakar/],
  ["flood", /banjir|genangan|\brob\b/],
  ["landslide", /longsor|tanah bergerak/],
  ["tidalWaveAbrasion", /abrasi|gelombang pasang/],
  [
    "extremeWeather",
    /puting beliung|angin (?:\w+ ){0,2}kencang|kencang (?:\w+ )?angin|angin ribut|badai|cuaca ekstrem|hujan es|atap (?:\w+ ){0,3}(?:copot|terbang|lepas)/,
  ],
  ["drought", /kekeringan|kemarau/],
  ["earthquake", /gempa/],
  ["tsunami", /tsunami/],
  ["volcanicEruption", /erupsi|letusan|meletus|abu vulkanik/],
];

const WORD =
  "(?:nol|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|seratus|seribu|belas|puluh|ratus|ribu)";
// Whole ones only, with a dot before thousands: not "6.2", "6,2", an hour, the year of a date, the 2 of "rumah2" or the
// "empat" of "setempat".
const DIGITS = "(?:\\d{1,3}(?:\\.\\d{3})+|\\d+)(?!\\.?\\d)";
const NUMBER = `((?<![a-z\\d]|\\d[.:/]|\\d-\\d\\d?-|\\b(?:gempa|bumi|m|mag|magnitudo|kekuatan) \\d,)${DIGITS}|(?<!${WORD} |[a-z])${WORD}(?: ${WORD})*)`;
const UNITS = "orang|jiwa|kk|keluarga|rumah|rmh|unit|titik|buah";
const PEOPLE = "warga|wrg|org";

// A figure that measures, says when or is told in thousands counts nothing as it stands: "terendam 50 cm", "hilang 3
// hari", "terendam 25 desember", "mengungsi 2 ribu". "Meninggal 2 jam 5" and "hilang 2 hari ini" count two.
const NO_COUNT =
  `(?:,\\d+)?(?:${MEASURE}|[/:]\\d|-\\d+-| ?(?:jam(?! ?\\d)|menit|hari(?! ini)|minggu|bulan|tahun|kali|lantai` +
  `|ribu|rb|ratus|puluh|${MONTH})\\b)`;
// Nor does one that only names a place, a year or an hour: "jam 5 sekolah terendam", "di rt 3 rumah terendam".
const NAMES = "jam|pukul|pkl|tanggal|tgl|rt|rw|(?<!\\d )km|lantai|nomor|no|blok|gang|tahun(?= (?:19|20)\\d\\d\\b)";
// Or a school, an age, a price, a magnitude or a post, unless people are counted by it: "kakek umur 70 meninggal", "sdn
// 2 rusak berat", but "anak kelas 5 sd 2 orang meninggal".
const NAMES_NOBODY =
  "ke-?|dusun|sektor|pos(?:ko)?|kelas|sdn?|sm[pak]n?|mtsn?|negeri|rp|magnitudo|(?:ber)?(?:umur|usia)(?:nya)?(?: (?:sekitar|kira-kira))?";
const NAMED_BY =
  `(?=[\\da-z])(?<!\\d[.:/]?|\\b(?:${NAMES})[ .:]*)` +
  `(?:(?<!\\b(?:${NAMES_NOBODY})[ .:]*)|(?=[\\d.]+ (?:orang|jiwa|${PEOPLE}|korban|kk|keluarga)\\b))`;

// How many more, not how many in all: "tambah 2 orang meninggal lagi", "ada 2 lagi yang hilang". "Bertambah jadi 5" and
// "tinggal 2 orang lagi" tell of all.
const BESIDE_MORE = `(?: (?:${UNITS}|${COUNT_WORDS.map(([, words]) => words).join("|")}|korban|dunia|yang|yg|ada|lagi|sebanyak|sekitar))*`;
const MORE = new RegExp(
  `\\b(?:(?:ber|di|ke)?tambah(?:an)?|nambah|lagi)${BESIDE_MORE} ${NUMBER}|(?<!\\b(?:tinggal|sisa) )${NUMBER}${BESIDE_MORE} (?:lagi|tambahan)\\b`,
  "g",
);
export const tellsMoreOf = (message: string, count: number): boolean =>
  [...withoutTokens(folded(message)).matchAll(MORE)].some(([, after, before]) =>
    findNumbers(String(after ?? before)).has(count),
  );

// The words of a correction that only say it is one: "maaf, yang tadi salah ketik, maksud saya".
const CORRECTING = [
  "(?:koreksi|ralat|maksud|harus|seharus|benar|bener|sebenar|sebener|jumlah|total|data|laporan|korban|tulisan)(?:nya|ku)?",
  "maaf|sorry|yang|yg|itu|ini|tadi|saya|kami|salah|keliru|betul|tapi|tetapi|melainkan|ternyata|cuma|hanya|jadi|ada|ya|pak|bu",
  "tulis|ketik|sebut|hitung",
].join("|");
const CORRECTING_WORD = new RegExp(`^(?:${CORRECTING})$`);
export const isCorrecting = (word: string): boolean => CORRECTING_WORD.test(word);

// The half of a correction that is not so: "bukan 3 orang meninggal", "3 orang meninggal itu salah". "Bukan hoaks, 3
// orang meninggal" and "3 orang meninggal, kalau tidak salah" refuse no figure, and "salah satu" is one of them.
const NEXT_HALF = "(?:tapi|tetapi|melainkan|yang benar|yg benar|(?:se)?harusnya)\\b";
const REFUSED = new RegExp(
  [
    `\\bbukan (?:(?:yang|yg|ada|sebanyak|jumlah|korban|orang|warga|rumah) )*(?:${NUMBER}|${COUNT_WORDS.map(([, words]) => words).join("|")})\\b(?!-).*?(?=\\b${NEXT_HALF}|[,;]|\\.(?!\\d)|$)`,
    // Begun only where a clause begins, so a long one is read once.
    `(?<![^,.;:!]|\\.(?=\\d))(?:[^,.;:!]|\\.(?=\\d))*(?<!\\b(?:tidak|tak|gak?|ngg?ak?|engg?ak?|kagak|tdk|gk) )\\b(?:salah|keliru)\\b(?= ?(?:[,.;:!]|$)| (?:\\d|(?:tulis|ketik|sebut|hitung)\\b|${NEXT_HALF}))`,
  ].join("|"),
  "g",
);
// Commas in its place keep the words around it apart, and where they stand.
export const withoutRefused = (text: string): string => text.replace(REFUSED, (half) => ",".repeat(half.length));

// The fields whose words stand in that half.
export function refusedFields(message: string): readonly FieldId[] {
  const text = withoutTokens(folded(message));
  const left = withoutRefused(text);
  return COUNT_WORDS.filter(([, words]) =>
    [...text.matchAll(new RegExp(words, "g"))].some(({ index }) => left[index] !== text[index]),
  ).map(([fieldId]) => fieldId);
}

// Every word that counts something, with the figure right before it and the one right after it. Words with no field of
// their own take theirs all the same: "korban 3 meninggal 1", "meninggal 2 rumah roboh 5". One right before those is of
// them only as houses: "meninggal 3 tertimbun" tells of three dead.
const WORDS_COUNTED = COUNT_WORDS.map(([, words]) => words).join("|");
const NO_FIELD = "korban|rusak|roboh|rubuh|ambruk|hancur|retak|putus|jebol|terbakar";
// How people are who have no field of their own either: "selamat 10 meninggal 2", "2 meninggal 5 orang selamat".
const STATE =
  "tertimbun|tertimpa|terjebak|hanyut|selamat|dievakuasi|diselamatkan|ditemukan|ketemu|sakit|kritis|dirawat|penumpang|(?:ber)?isi";
const OF_PEOPLE_UNIT = `orang|jiwa|kk|keluarga|korban|${PEOPLE}`;
const COUNTED = new RegExp(
  `(?:(?:(?<none>tidak ada (?:yang )?)|${NAMED_BY}(?<before>${NUMBER}) (?<unit>(?:${UNITS}|${PEOPLE}|korban) ?)?(?:(?:yang|yg) )?)?` +
    `(?<![a-z])(?:${COUNT_WORDS.map(([fieldId, words]) => `(?<${fieldId}>${words})`).join("|")})` +
    `|(?:${NUMBER} (?:(?:${OF_PEOPLE_UNIT}|rumah|rmh) )?(?:(?:yang|yg) )?)?(?<![a-z])(?<state>${STATE})(?![a-z])` +
    `|(?:${NAMED_BY}${NUMBER} (?:rumah|rmh) )?(?<![a-z])(?:${NO_FIELD}))` +
    `(?:(?=(?<gap>(?: ?[:=] ?| )(?:sebanyak |berjumlah |ada |jadi )?)(?<after>${DIGITS}(?!${NO_COUNT})` +
    `|${WORD}(?: ${WORD})*(?= ?(?:[,.;:!?]|$)| (?:${UNITS}|${PEOPLE}|dan|${WORDS_COUNTED}|${NO_FIELD}|${STATE})\\b)))|)`,
  "g",
);
// "Jembatan 2 rusak berat" counts bridges, and "mengungsi ke masjid 50 orang" no mosques.
const BUILT: readonly (string | undefined)[] = ["schools", "worshipPlaces", "healthFacilities", "roads"];
const HOUSES: readonly (string | undefined)[] = ["housesHeavy", "housesModerate", "housesLight", "housesFlooded"];
const DAMAGED = /^ (?:rusak|terendam)/;
const OF_PEOPLE = new RegExp(`^ (?:orang|jiwa|kk|keluarga|${PEOPLE})\\b`);
// What may follow the last figure of a list that is of the word before it.
const LIST_ENDS = /^ ?(?:[,.;:!?]|$|dan\b)/;

// Families are counted by the first of their words: "50 kk mengungsi".
const FAMILIES = /kk|keluarga/;
const kindOf = (unit: string) => [/rumah|rmh|unit|titik|buah/, FAMILIES].findIndex((kind) => kind.test(unit));
// What tells that it is not: "ditemukan 2 meninggal 1 belum".
const STILL_SOUGHT =
  /^(?: or(?:an)?g)? (?:lagi|di antara|(?:masih|msh) (?:hilang|di ?cari)|(?:belum|blm)(?: (?:di ?temukan|ketemu)| ?(?:[,.;:!?]|$)))/;

type Counted = {
  readonly fieldId: string | undefined;
  readonly at: number;
  readonly none: boolean;
  // The figure as told, and the words of it; undefined for a word that has none.
  readonly figure: string | undefined;
  readonly quote: string;
};

// A word that counts, with the figure before it and the one after it.
type Told = Omit<Counted, "figure"> & {
  readonly start: number;
  readonly isState: boolean;
  readonly before: { readonly figure: string; readonly unit: string | undefined } | undefined;
  // Whether that is of the place or the hour named before it.
  readonly isOfPlace: boolean;
  // Whether the word is of some, "ada yang meninggal".
  readonly isOfSome: boolean;
  readonly isTold: boolean;
  // Where the one after stands, and whether it is of this word whatever word follows: "jembatan 2 rusak berat".
  readonly after:
    | { readonly figure: string; readonly figureAt: number; readonly isOwn: boolean; readonly quote: string }
    | undefined;
  readonly rest: string;
};

function toldBy(text: string, match: RegExpExecArray): Told {
  const { none, before, unit, gap, after, state, ...words } = match.groups as Record<string, string | undefined>;
  const counted = Object.entries(words).find(([, word]) => word !== undefined);
  const fieldId = counted?.[0];
  const word = String(counted?.[1]);
  const end = match.index + match[0].length;
  const at = end - word.length;
  const figureAt = end + String(gap).length;
  const figureEnd = figureAt + String(after).length;
  const rest = text.slice(figureEnd);
  const isBuilt = BUILT.includes(fieldId);
  const earlier = text.slice(0, match.index);
  const isOfPeople = unit !== undefined && kindOf(unit) !== 0;
  return {
    fieldId,
    at,
    none: none !== undefined,
    quote: match[0],
    start: match.index,
    isState: state !== undefined,
    isOfSome: SOME.test(earlier),
    isTold: TOLD.test(earlier),
    isOfPlace: OF_ALL.test(earlier) || (!isOfPeople && (YEAR.test(String(before)) || OF_A_PLACE.test(earlier))),
    before:
      before === undefined || (!isOfPeople && YEAR.test(before) && OF_A_DATE.test(earlier))
        ? undefined
        : { figure: before, unit: unit ?? FAMILIES.exec(word)?.[0] },
    after:
      after === undefined || none !== undefined || (isBuilt && OF_PEOPLE.test(rest))
        ? undefined
        : { figure: after, figureAt, isOwn: isBuilt && DAMAGED.test(rest), quote: text.slice(at, figureEnd) },
    rest,
  };
}

// The first figure of a list with one too many is of something else after these: a village or a street, a magnitude, an
// hour, or how many live there.
const OF_A_PLACE = new RegExp(
  "\\b(?:gempa(?: bumi)?|m|mag|kekuatan|berkekuatan|(?:kp|kampung|desa|ds|dusun|dsn|kelurahan|kel|kec|jl|jln|jalan|gg|gang" +
    "|perum|perumahan|komplek|pasar|update)(?: \\p{L}+){1,3}) $|\\d[ ,]$",
  "u",
);
const OF_ALL = /\b(?:dari|dr|penduduk|berpenduduk|populasi|dihuni) $/;
const YEAR = /^(?:19|20)\d\d$/;
const OF_A_DATE = new RegExp(`\\b(?:${MONTH}) $`);
// Whether a figure told between two words is of the first: "meninggal 2 orang jalan putus", but "luka 2 orang meninggal"
// and "ada yang meninggal 5 luka". Its unit tells, or else the graver of the two has it.
const GRAVEST = ["dead", "missing", "injured"];
const SOME = /\b(?:ada|banyak|beberapa) (?:yang|yg) $/;
// Told already, or told of nobody: "seorang meninggal dua luka", "belum ada yang meninggal 2 luka".
const TOLD = new RegExp(
  `\\b(?:seorang(?: [a-z]+){0,2}|(?:${NO}|${NOT_YET}|tanpa|bukan)(?: (?:ada|yang|yg|korban|orang|warga))*) $`,
);
function isOfFirst(first: Told, last: Told): boolean {
  const unit = new RegExp(`^ (${UNITS}|${PEOPLE})\\b`).exec(first.rest)?.[1];
  if (kindOf(String(unit)) === 0) return false;
  if (first.fieldId === undefined) return first.isState && last.isState;
  if (last.isState) return true;
  if (first.isTold || (unit === undefined && first.isOfSome)) return false;
  const [own, others] = [first, last].map(({ fieldId }) => (GRAVEST.indexOf(String(fieldId)) + 4) % 4) as [
    number,
    number,
  ];
  return own < others;
}

// Whether each word of a list with no commas takes the figure after it: "meninggal 3 luka 5", but "1 orang meninggal 12
// luka". With a figure at both ends one is of something else: "rumah 50 rusak berat 10", "2 orang meninggal 5 anak
// hilang".
function takesAfter(list: readonly Told[]): boolean {
  const [first, last] = [list[0], list.at(-1)] as [Told, Told];
  if (last.after === undefined) return first.before === undefined && isOfFirst(first, last);
  if (first.isOfPlace) return true;
  if (first.before === undefined) return !(first.isState && STILL_SOUGHT.test(last.rest));
  // "100 rumah terendam 50 kk mengungsi 200 jiwa": the next figure counts something else.
  const nextUnit = new RegExp(`^ (${UNITS})\\b`).exec(first.rest)?.[1];
  if (first.before.unit !== undefined && nextUnit !== undefined && kindOf(nextUnit) !== kindOf(first.before.unit))
    return false;
  const isBuilt = [...HOUSES, ...BUILT].includes(last.fieldId);
  return LIST_ENDS.test(last.rest.replace(new RegExp(`^ (?:${isBuilt ? UNITS : OF_PEOPLE_UNIT})\\b`), ""));
}

// The counts told, each word with its own figure.
function countsTold(text: string): readonly Counted[] {
  const lists: Told[][] = [];
  for (const match of text.matchAll(COUNTED)) {
    const told = toldBy(text, match);
    const previous = lists.at(-1)?.at(-1);
    if (previous?.after?.figureAt !== told.start) lists.push([told]);
    else if (previous.after.isOwn) lists.push([{ ...told, before: undefined }]);
    else (lists.at(-1) as Told[]).push(told);
  }
  return lists.flatMap((list) => {
    const isAfter = takesAfter(list);
    return list.map(({ fieldId, at, none, quote, before, after }) => {
      if (none) return { fieldId, at, none, figure: "0", quote };
      return { fieldId, at, none, figure: undefined, quote, ...(isAfter ? after : before) };
    });
  });
}

// "Bukan 3 orang meninggal, tapi 2 orang": a figure left alone is of the one thing the words name.
function putRight(text: string, left: string, risks: readonly LifeWords[]) {
  const [named, another] = COUNT_WORDS.filter(([, words]) => new RegExp(words).test(text));
  const units = new Set(text.match(new RegExp(`\\b(?:${UNITS})\\b`, "g")));
  if (!named || another || units.size > 1) return [];
  const [fieldId, words] = named;
  if (fieldId === "missing" && risks.length === 0) return [];
  const alone = left
    .replace(new RegExp(`\\b(?:${words}|${UNITS}|${CORRECTING})\\b|[^a-z\\d. ]|\\.(?!\\d)`, "g"), "")
    .trim();
  if (!new RegExp(`^${NUMBER}$`).test(alone)) return [];
  const { 0: quote } = new RegExp(`${alone}(?: (?:${UNITS}))?`).exec(left) as RegExpExecArray;
  return [{ field: fieldId, value: String([...findNumbers(alone)][0]), quote }];
}

type WordsRead = {
  readonly fields: readonly { readonly field: string; readonly value: string }[];
  readonly hazardGuesses: readonly { readonly hazardType: HazardTypeId }[];
  readonly lifeAtRisk: boolean;
};
const PEOPLE_AT_RISK = ["victims", "trapped", "dead", "missing"];
const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

// Words the model declined: what code reads in them stands, and words with no hazard and no figure in
// them are no report, counted as a strike.
export function declinedParse(message: MaskedText): unknown {
  const read = templateParse(message) as WordsRead;
  return read.fields.length + read.hazardGuesses.length > 0 ? read : { ...read, topic: "steering" };
}

// The model's reading with the hazard words added after its own guesses, so a story that plainly names one
// is never left without a suggestion. A message the model refused stays refused, except where code hears someone in
// danger: it is read as one the model declined, and to a reading that left them out they are added.
export function withWordGuesses(read: unknown, message: MaskedText): unknown {
  const words = templateParse(message) as WordsRead;
  const heard = lifeWords(message).length > 0;
  if ((read as { topic?: unknown } | null)?.topic !== "disaster") return heard ? words : read;
  const model = read as { hazardGuesses?: unknown; fields?: unknown; lifeAtRisk?: unknown };
  const own = listOf(model.hazardGuesses);
  const named = new Set(own.map((guess) => (guess as { hazardType?: unknown } | null)?.hazardType));
  const guesses = words.hazardGuesses
    .filter((guess) => !named.has(guess.hazardType))
    .map((guess) => ({ ...guess, confidence: 0 }));
  const guessed = { ...model, hazardGuesses: [...own, ...guesses] };
  if (!heard || model.lifeAtRisk === true) return guessed;
  // Before the model's own, which stand where they say something else.
  const people = words.fields.filter(({ field, value }) => PEOPLE_AT_RISK.includes(field) && value !== "0");
  return { ...guessed, fields: [...people, ...listOf(model.fields)], lifeAtRisk: words.lifeAtRisk };
}

// Reads counts, hazard types and a life at risk from a message without the model, in the model's answer shape,
// so the same checks keep a value only when its quote holds it.
export function templateParse(message: MaskedText): unknown {
  const text = saidNow(message);
  const risks = lifeWords(message);
  const current = countedNow(text);
  const left = withoutRefused(current);
  const told = countsTold(left);
  const counts = COUNT_WORDS.flatMap(([field]) => {
    // Only people count as missing: "3 motor hilang" is none.
    const own = told.filter(
      ({ fieldId, figure, at }) =>
        fieldId === field && (field !== "missing" || figure === "0" || risks.some((risk) => risk.at === at)),
    );
    const count = own.find(({ none }) => none) ?? own.find(({ figure }) => figure !== undefined);
    return count ? [{ field, value: String([...findNumbers(String(count.figure))][0]), quote: count.quote }] : [];
  });
  const victims = risks[0]?.quote ?? victimWords(message);
  const held = risks.find(({ trapped }) => trapped !== null);
  const fields = [
    ...(left !== current && counts.length === 0 ? putRight(text, left, risks) : counts),
    ...(victims === null ? [] : [{ field: "victims", value: "yes", quote: victims }]),
    ...(held ? [{ field: "trapped", value: held.trapped, quote: held.quote }] : []),
  ];
  const hazardGuesses = HAZARD_WORDS.filter(([, pattern]) => pattern.test(folded(message))).map(([hazardType]) => ({
    hazardType,
    confidence: 1,
  }));
  // The dead told with a figure bring 112 and the alarm by that figure, for more of them than were told before.
  const { max } = fieldById("dead") as { readonly max: number };
  const counted = fields.some(({ field, value }) => field === "dead" && value !== "0" && Number(value) <= max);
  const lifeAtRisk = risks.some(({ dead }) => !(dead && counted));
  return { fields, hazardGuesses, lifeAtRisk, reply: null, topic: "disaster" };
}
