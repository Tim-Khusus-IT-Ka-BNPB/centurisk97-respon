import { describe, expect, test } from "vitest";
import { readPlaceQuery } from "./placeAliases";
import { editDistance, type KnownWords, knownWords, meantWord, type PlaceWord, suggestPlace } from "./placeSuggest";

const word = (text: string, level: number, count = 1): PlaceWord => ({ word: text, level, count });

const NAMES: readonly PlaceWord[] = [
  word("jakarta", 3, 5),
  word("pontianak", 3, 7),
  word("pontiak", 2, 1),
  word("bandung", 3, 3),
  word("banding", 2, 9),
  word("sukamaju", 2, 4),
  word("surakarta", 3, 1),
  word("medan", 3, 1),
];
const known: KnownWords = { all: new Set([...NAMES.map((one) => one.word), "sukamulya", "suka"]), names: NAMES };

describe("edits between two words", () => {
  test("a letter left out, added, changed, or two neighbours swapped is one edit", () => {
    expect(editDistance("jakarta", "jakarta", 2)).toBe(0);
    expect(editDistance("jakrta", "jakarta", 2)).toBe(1);
    expect(editDistance("jakartaa", "jakarta", 2)).toBe(1);
    expect(editDistance("jakerta", "jakarta", 2)).toBe(1);
    expect(editDistance("jaakrta", "jakarta", 2)).toBe(1);
    expect(editDistance("kajarta", "jakarta", 2)).toBe(2);
    expect(editDistance("ab", "ba", 2)).toBe(1);
    // Two letters that follow each other differently are not a swap.
    expect(editDistance("ab", "bc", 2)).toBe(2);
    expect(editDistance("", "abc", 3)).toBe(3);
    expect(editDistance("abc", "", 3)).toBe(3);
    // Words as far apart in length as asked are still measured.
    expect(editDistance("jakrta", "jakarta", 1)).toBe(1);
  });

  test("past the most asked for, one more than it", () => {
    expect(editDistance("jakarta", "bandung", 2)).toBe(3);
    expect(editDistance("jkt", "jakarta", 2)).toBe(3);
    expect(editDistance("jakarta", "jkt", 3)).toBe(4);
    expect(editDistance("abcd", "wxyz", 3)).toBe(4);
    expect(editDistance("abcd", "dcba", 3)).toBe(3);
  });
});

describe("the name a typed word most likely meant", () => {
  test("a name it begins, a regency's before a district's", () => {
    expect(meantWord("ponti", known, false)).toBe("pontianak");
    expect(meantWord("ponti", known, true)).toBe("pontianak");
    expect(meantWord("pont", known, true)).toBe("pontianak");
  });

  test("a name two edits off a long word, one off a short one", () => {
    expect(meantWord("kajarta", known, false)).toBe("jakarta");
    expect(meantWord("bandnug", known, false)).toBe("bandung");
    expect(meantWord("medna", known, false)).toBe("medan");
    expect(meantWord("mdan", known, false)).toBe("medan");
    expect(meantWord("mdnx", known, false)).toBeNull();
    expect(meantWord("jkrtzz", known, false)).toBeNull();
    // Six letters is long enough for two.
    expect(meantWord("xbcdey", { all: new Set(), names: [word("abcdef", 3)] }, false)).toBe("abcdef");
    expect(meantWord("xbcdy", { all: new Set(), names: [word("abcdf", 3)] }, false)).toBeNull();
  });

  test("of two as close, the regency's; of two regencies' or districts', the one more places bear", () => {
    const tie: KnownWords = {
      all: new Set(),
      names: [word("bandang", 2, 50), word("bandung", 3, 1), word("banding", 3, 9), word("bandeng", 3, 4)],
    };
    expect(meantWord("bandxng", tie, false)).toBe("banding");
    const level: KnownWords = { all: new Set(), names: [word("bandang", 2, 50), word("bandung", 3, 1)] };
    expect(meantWord("bandxng", level, false)).toBe("bandung");
    // A name begun beats one an edit away.
    const begun: KnownWords = { all: new Set(), names: [word("ponto", 3, 99), word("pontianak", 2, 1)] };
    expect(meantWord("ponti", begun, false)).toBe("pontianak");
  });

  test("a word texted without its vowels is the name with those consonants, as close as an edit", () => {
    const texted: KnownWords = {
      all: new Set(),
      names: [word("semarang", 3), word("palembang", 3), word("jombang", 3, 9), word("samarang", 1)],
    };
    expect(meantWord("smrng", texted, false)).toBe("semarang");
    expect(meantWord("plmbang", texted, false)).toBe("palembang");
    expect(meantWord("plmbng", texted, false)).toBe("palembang");
    expect(meantWord("smrng", texted, true)).toBeNull();
  });

  test("only names begun, when only those are asked for", () => {
    expect(meantWord("kajarta", known, true)).toBeNull();
  });

  test("a word the place data holds whole, or too short to judge, is left", () => {
    expect(meantWord("sukamulya", known, false)).toBeNull();
    expect(meantWord("suka", known, false)).toBeNull();
    expect(meantWord("jak", known, false)).toBeNull();
    expect(meantWord("xqzw", known, false)).toBeNull();
  });
});

describe("the place the reporter may have meant", () => {
  test("each word mended as a title, the rest as typed, a short name as its full one, the province after", () => {
    expect(suggestPlace(readPlaceQuery("kajarta"), known, false)).toBe("Jakarta");
    expect(suggestPlace(readPlaceQuery("sukamajo bandnug"), known, false)).toBe("Sukamaju Bandung");
    expect(suggestPlace(readPlaceQuery("cot bandnug"), known, false)).toBe("Cot Bandung");
    expect(suggestPlace(readPlaceQuery("sukamajo jakut"), known, false)).toBe("Sukamaju Jakarta Utara");
    expect(suggestPlace(readPlaceQuery("bandnug jabar"), known, false)).toBe("Bandung Jawa Barat");
    // A short name mistyped is asked about by its full name.
    const shorts: KnownWords = { all: new Set(), names: [word("jogja", 2, 0)] };
    expect(suggestPlace(readPlaceQuery("jgja"), shorts, false)).toBe("Yogyakarta");
  });

  test("nothing mended is nothing to ask", () => {
    expect(suggestPlace(readPlaceQuery("bandung"), known, false)).toBeNull();
    expect(suggestPlace(readPlaceQuery("jakut"), known, false)).toBeNull();
    expect(suggestPlace(readPlaceQuery("kajarta"), known, true)).toBeNull();
    expect(suggestPlace(readPlaceQuery("jabar"), known, false)).toBeNull();
  });
});

describe("the words a search knows", () => {
  test("every word of the place data, and the regencies', districts' and short names to mend to", () => {
    const known = knownWords(
      [
        word("bandung", 3, 2),
        word("coblong", 2),
        word("sukamulya", 1),
        word("kota", 3, 98),
        word("kabupaten", 3, 400),
        word("administrasi", 3, 6),
      ],
      ["jogja"],
    );
    expect([...known.all].sort()).toEqual(["administrasi", "bandung", "coblong", "kabupaten", "kota", "sukamulya"]);
    expect(known.names).toEqual([word("bandung", 3, 2), word("coblong", 2), word("jogja", 2, 0)]);
  });
});
