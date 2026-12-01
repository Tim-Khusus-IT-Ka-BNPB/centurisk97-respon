import { fullNameOf, type PlaceQuery } from "./placeAliases";

// A word of the place data's own names: the highest level that bears it (3 a regency, 2 a district,
// 1 a village) and how many places do.
export type PlaceWord = { readonly word: string; readonly level: number; readonly count: number };

export type KnownWords = {
  // Every word the place data holds whole.
  readonly all: ReadonlySet<string>;
  // The words a typed one may be mended to: regencies' and districts' only, which people name most
  // and mistype least alike; a village's slip is left to the close-spelling search.
  readonly names: readonly PlaceWord[];
};

const MENDABLE_LEVEL = 2;
// Words of a regency's name that name no place: never mended to, nor mended.
const KIND_NAMES: ReadonlySet<string> = new Set(["kota", "kabupaten", "administrasi"]);

// The words a search knows, from the place data's and the short names people type, which a slip of the
// keyboard may also have meant ("jgja").
export function knownWords(words: readonly PlaceWord[], shortNames: readonly string[]): KnownWords {
  const names = words.filter((one) => one.level >= MENDABLE_LEVEL && !KIND_NAMES.has(one.word));
  const shorts = shortNames.map((word) => ({ word, level: MENDABLE_LEVEL, count: 0 }));
  return { all: new Set(words.map((one) => one.word)), names: [...names, ...shorts] };
}
// Shorter words are too alike to judge.
const MIN_LETTERS = 4;
// Up to five letters one edit, from six two.
const LONG_WORD = 6;
const COMPLETION = 0.5;
// The same consonants in the same order, as words are texted without their vowels (smrng: semarang):
// as close as one edit.
const SKELETON = 1;
const VOWELS = /[aiueo]/g;
const skeleton = (word: string) => word.replace(VOWELS, "");

// Edits between two words, a swap of two neighbouring letters counted as one; above max, max + 1.
export function editDistance(one: string, other: string, max: number): number {
  // Stryker disable next-line ConditionalExpression: a shortcut; the distance is capped the same without it
  if (Math.abs(one.length - other.length) > max) return max + 1;
  let previous = Array.from({ length: other.length + 1 }, (_, at) => at);
  // The row before the previous one, read only from the second letter on.
  let before = previous;
  for (let i = 1; i <= one.length; i++) {
    const current = [i];
    for (let j = 1; j <= other.length; j++) {
      const cost = one[i - 1] === other[j - 1] ? 0 : 1;
      let best = Math.min(
        (previous[j] as number) + 1,
        (current[j - 1] as number) + 1,
        (previous[j - 1] as number) + cost,
      );
      // Before the first letter there is none, so the first letters never read as swapped.
      if (one[i - 1] === other[j - 2] && one[i - 2] === other[j - 1])
        best = Math.min(best, (before[j - 2] as number) + 1);
      current.push(best);
    }
    before = previous;
    previous = current;
  }
  return Math.min(previous[other.length] as number, max + 1);
}

type Candidate = PlaceWord & { readonly score: number };

// Closer first, then a regency's word before a district's, then the one more places bear.
const ahead = (one: Candidate, other: Candidate) =>
  one.score - other.score || other.level - one.level || other.count - one.count;

// The name a typed word most likely meant: one it begins (ponti: pontianak), else, unless only those
// are asked for, one with its consonants (smrng: semarang) or an edit or two away (kajarta: jakarta). None for a word the place data holds
// whole, or one too short to judge.
export function meantWord(typed: string, known: KnownWords, completionsOnly: boolean): string | null {
  if (typed.length < MIN_LETTERS || known.all.has(typed)) return null;
  const max = typed.length >= LONG_WORD ? 2 : 1;
  const candidates: Candidate[] = [];
  for (const name of known.names) {
    const score = name.word.startsWith(typed)
      ? COMPLETION
      : completionsOnly
        ? Number.POSITIVE_INFINITY
        : skeleton(typed) === skeleton(name.word)
          ? SKELETON
          : editDistance(typed, name.word, max);
    if (score <= max) candidates.push({ ...name, score });
  }
  return candidates.sort(ahead)[0]?.word ?? null;
}

const titled = (words: readonly string[]) =>
  words
    .join(" ")
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

// The query with each word it could mend mended, for "Apakah maksudnya ...?": short names as their full
// name, the province after; null when no word was mended.
export function suggestPlace(read: PlaceQuery, known: KnownWords, completionsOnly: boolean): string | null {
  let mended = false;
  const words = read.words.map(([typed, full]) => {
    if (full !== undefined) return full;
    const meant = meantWord(typed as string, known, completionsOnly);
    mended ||= meant !== null;
    return meant === null ? (typed as string) : fullNameOf(meant);
  });
  if (!mended) return null;
  return [titled(words), ...(read.province === null ? [] : [read.province])].join(" ");
}
