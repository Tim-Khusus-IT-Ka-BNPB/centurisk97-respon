// What a machine translated line of a preparedness topic must keep, checked by code: its numbers
// in their order, with amounts the Indonesian writes in words counted as numbers; the names that
// are never translated; the level names of a warning; and no word that calls anything safe. Only
// the glossary and the catalogue's own rules are imported, so the translation tool shares this file.
import glossary from "./topicGlossary.json" with { type: "json" };
import { translationProblem } from "./translated.ts";

// A topic's translation: its lines in the order of the Indonesian lists. A line that failed the
// checks is null and stays Indonesian.
export type TopicTranslation = {
  readonly title: string;
  readonly summary: string;
  readonly lists: Readonly<Record<string, readonly (string | null)[]>>;
};

// One language's topics, each under the version of the Indonesian text it was made from. A topic
// that was tried and given up is null, so it is told from one never tried.
export type TopicTranslations = Readonly<Record<string, TopicTranslation | null>>;

// Amounts the Indonesian text writes in words. The model is told to write them as digits, so the
// numbers check holds them as it holds any number.
const AMOUNT_WORDS: Readonly<Record<string, string>> = {
  satu: "1",
  dua: "2",
  tiga: "3",
  empat: "4",
  lima: "5",
  enam: "6",
  tujuh: "7",
  delapan: "8",
  sembilan: "9",
  sepuluh: "10",
  setengah: "1/2",
  seperempat: "1/4",
};
// "Salah satu" is one of several, not an amount.
const AMOUNT = new RegExp(
  `(?<![\\p{L}\\p{N}-])(?<!salah )(${Object.keys(AMOUNT_WORDS).join("|")})(?![\\p{L}\\p{N}-])`,
  "giu",
);

export const amountsAsDigits = (line: string): string =>
  line.replace(AMOUNT, (word) => AMOUNT_WORDS[word.toLowerCase()] as string);

// A line's numbers in the order they stand, a fraction as one number.
const numbersOf = (line: string): string => (line.match(/\d+(?:[.,/]\d+)*/g) ?? []).join(" ");

// The level names of a warning (BMKG, PVMBG): a reader must know them from a siren or the news.
const LEVEL_WORDS = ["Normal", "Waspada", "Siaga", "Awas"] as const;

const places = (line: string, word: string, flags: string): number[] =>
  [
    ...line.matchAll(
      new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, flags),
    ),
  ].map((found) => found.index);

// A level name is written with a capital inside a sentence. The same word opening one is a verb
// ("Waspada longsor susulan"), and in small letters it may be either ("kuning waspada").
const opensSentence = (line: string, at: number): boolean => at === 0 || /[.!?]\s+$/.test(line.slice(0, at));
const levelNames = (line: string, word: string): number =>
  places(line, word, "gu").filter((at) => !opensSentence(line, at)).length;

// Why a translated line of a topic is refused, or null. A refused line stays Indonesian.
export function topicLineProblem(source: string, translated: string, language: string): string | null {
  const counted = amountsAsDigits(source);
  const problem = translationProblem(counted, translated);
  if (problem !== null) return problem;
  // An amount stays with its thing: 2 of sugar and 1/2 of salt, never the other way round.
  if (numbersOf(counted) !== numbersOf(translated)) return "numberOrder";
  if (glossary.keptNames.some((name) => places(source, name, "gu").length !== places(translated, name, "gu").length))
    return "keptName";
  // No level name is lost. One more is no fault: a translation may write "kuning waspada" as a name.
  if (LEVEL_WORDS.some((word) => levelNames(translated, word) < levelNames(source, word))) return "levelWord";
  const safe = (glossary.safeWords as Readonly<Record<string, readonly string[]>>)[language] ?? [];
  return safe.some((word) => places(translated, word, "giu").length > 0) ? "safeWord" : null;
}
