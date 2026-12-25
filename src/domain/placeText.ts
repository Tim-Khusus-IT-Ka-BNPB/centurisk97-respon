// Place names are matched word by word on lower case letters and digits only.
export function placeSearchText(...parts: readonly string[]): string {
  return parts
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Two letters at least: one alone is also a letter of a name spelled out ("N i a n") or a times sign ("2 x 11").
const NUMERAL = /\b(?=[ivx]{2})x{0,3}(?:ix|iv|v?i{0,3})\b/gi;

// A place's name with its numerals in capitals: the source writes them as words, "Aron Geulumpang Vii", "Iv Koto
// Mudiek". In the whole country's names no other word is made of these letters alone, in the order of a numeral;
// "Di", "Dim", "Lim", "Idi" and "Mili" have letters no such numeral has.
export const placeName = (name: string) => name.replace(NUMERAL, (numeral) => numeral.toUpperCase());

const MAX_QUERY_WORDS = 5;

// Words that name the kind of place, not the place: "desa sukamaju" or "kec. baktiya" is searched by
// its name, as a place's own words never hold them.
const KIND_WORDS = new Set(["desa", "kelurahan", "kel", "kecamatan", "kec", "kabupaten", "kab"]);

// The words of a place query that must all match: one letter words and kind words are ignored, five
// at most. A query of kind words alone keeps them.
export function placeQueryWords(query: string): readonly string[] {
  const words = placeSearchText(query)
    .split(" ")
    .filter((word) => word.length > 1);
  const named = words.filter((word) => !KIND_WORDS.has(word));
  return (named.length > 0 ? named : words).slice(0, MAX_QUERY_WORDS);
}

// A place word in the new spelling, from the old one still typed (Soerabaja, Djakarta, Tjilatjap,
// Jogjakarta): dj, tj, nj, sj and oe first, then the old j that is now y.
export function modernSpelling(word: string): string {
  return word
    .replaceAll("dj", "\u0001")
    .replaceAll("tj", "c")
    .replaceAll("nj", "ny")
    .replaceAll("sj", "sy")
    .replaceAll("oe", "u")
    .replaceAll("ch", "kh")
    .replaceAll("j", "y")
    .replaceAll("\u0001", "j");
}

// A word of 4 to 20 letters, close enough when the exact one finds nothing: itself in its new
// spelling, each letter left out, each letter any letter, and a letter more anywhere. "_" stands for
// any one letter, as LIKE reads it.
export function nearWords(word: string): readonly string[] {
  if (word.length < 4 || word.length > 20) return [word];
  const near = new Set([word, modernSpelling(word)]);
  for (let at = 0; at < word.length; at++) {
    near.add(word.slice(0, at) + word.slice(at + 1));
    near.add(`${word.slice(0, at)}_${word.slice(at + 1)}`);
  }
  for (let at = 0; at <= word.length; at++) near.add(`${word.slice(0, at)}_${word.slice(at)}`);
  return [...near];
}

// A place named with its district or regency after commas, tried whole, then with the last part left
// off, down to its first: a district named wrongly still finds the village.
export function placeTries(name: string): readonly string[] {
  const parts = name
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "");
  return parts.map((_, left) => parts.slice(0, parts.length - left).join(", "));
}
