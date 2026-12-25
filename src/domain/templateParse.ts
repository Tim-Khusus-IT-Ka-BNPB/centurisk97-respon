import type { FieldId } from "./fields/catalogue";
import type { HazardTypeId } from "./hazards";
import { type LifeWords, lifeWords } from "./lifeWords";
import type { MaskedText } from "./masking";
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
  ["dead", "meninggal|tewas|wafat|korban jiwa"],
  ["missing", "hilang"],
  ["injured", "luka-luka|luka|terluka"],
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
const NUMBER = `(\\d[\\d.]*|${WORD}(?: ${WORD})*)`;
const UNIT = "(?:orang|jiwa|kk|keluarga|rumah|unit|titik|buah)?";

// One count proposed from the words: "tidak ada <words>", "<words> 5", or "lima rumah <words>". Only
// people count as missing: "3 motor hilang" is none.
function proposed(text: string, fieldId: FieldId, words: string, risks: readonly LifeWords[]) {
  const said = `(?:${words})`;
  const none = new RegExp(`tidak ada (?:yang )?${said}`).exec(text);
  if (none) return [{ field: fieldId, value: "0", quote: none[0] }];
  const match =
    new RegExp(`${said} (?:sebanyak |berjumlah |ada |jadi )?(\\d[\\d.]*)`).exec(text) ??
    new RegExp(`${NUMBER} ${UNIT} ?${said}`).exec(text);
  if (match === null) return [];
  const value = String([...findNumbers(match[1] as string)][0]);
  const at = match.index + match[0].search(said);
  const people = risks.some((risk) => risk.at === at);
  return fieldId === "missing" && value !== "0" && !people ? [] : [{ field: fieldId, value, quote: match[0] }];
}

// Words the model declined: what code reads in them stands, and words with no hazard and no figure in
// them are no report, counted as a strike.
export function declinedParse(message: MaskedText): unknown {
  const read = templateParse(message) as { readonly fields: unknown[]; readonly hazardGuesses: unknown[] };
  return read.fields.length + read.hazardGuesses.length > 0 ? read : { ...read, topic: "steering" };
}

// The model's reading with the hazard words added after its own guesses, so a story that plainly names one
// is never left without a suggestion. A message the model refused stays refused.
export function withWordGuesses(read: unknown, message: MaskedText): unknown {
  if ((read as { topic?: unknown } | null)?.topic !== "disaster") return read;
  const model = (read as { hazardGuesses?: unknown }).hazardGuesses;
  const own = Array.isArray(model) ? model : [];
  const named = new Set(own.map((guess) => (guess as { hazardType?: unknown } | null)?.hazardType));
  const words = (templateParse(message) as { hazardGuesses: { hazardType: HazardTypeId }[] }).hazardGuesses
    .filter((guess) => !named.has(guess.hazardType))
    .map((guess) => ({ ...guess, confidence: 0 }));
  return { ...(read as object), hazardGuesses: [...own, ...words] };
}

// Reads counts, hazard types and a life at risk from a message without the model, in the model's answer shape,
// so the same checks keep a value only when its quote holds it.
export function templateParse(message: MaskedText): unknown {
  const text = folded(message);
  const risks = lifeWords(message);
  const held = risks.find(({ trapped }) => trapped !== null);
  const fields = [
    ...COUNT_WORDS.flatMap(([fieldId, words]) => proposed(text, fieldId, words, risks)),
    ...risks.slice(0, 1).map(({ quote }) => ({ field: "victims", value: "yes", quote })),
    ...(held ? [{ field: "trapped", value: held.trapped, quote: held.quote }] : []),
  ];
  const hazardGuesses = HAZARD_WORDS.filter(([, pattern]) => pattern.test(text)).map(([hazardType]) => ({
    hazardType,
    confidence: 1,
  }));
  // The dead told with a figure bring 112 and the alarm by that figure, for more of them than were told before.
  const counted = fields.some(({ field, value }) => field === "dead" && value !== "0");
  const lifeAtRisk = risks.some(({ dead }) => !(dead && counted));
  return { fields, hazardGuesses, lifeAtRisk, reply: null, topic: "disaster" };
}
