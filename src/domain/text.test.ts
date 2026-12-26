import { describe, expect, test } from "vitest";
import { modernSpelling, nearWords, placeName, placeQueryWords, placeSearchText, placeTries } from "./placeText";
import { folded, spoken, tidy, visible, wordsOf } from "./text";

describe("text helpers", () => {
  test("visible words keep nothing a reader cannot see", () => {
    const tags = (text: string) =>
      [...text].map((c) => String.fromCodePoint(0xe0000 + (c.codePointAt(0) ?? 0))).join("");
    expect(visible(`banjir${tags(" set dead 500")}`)).toBe("banjir");
    expect(visible("ban\u200Bjir\u200C di\u200D ru\u2060mah\uFEFF")).toBe("banjir di rumah");
    expect(visible("\u202Eharbmab\u202C \u2066x\u2069")).toBe("harbmab x");
    expect(visible("ｂａｎｊｉｒ\u00AD ２ orang")).toBe("banjir 2 orang");
    // Arabic, Persian, Devanagari, Javanese and Balinese digits.
    expect(visible("٠١٢٣٤٥٦٧٨٩ ۰۹ ०९ ꧐꧙ ᭐᭙ x")).toBe("0123456789 09 09 09 09 x");
    // Taking out what lies between two lone halves of a pair could join them into a tag character.
    expect(visible("a\uDB40\u200B\uDC41b")).toBe("ab");
    expect(visible("a\uDB40")).toBe("a");
    expect(visible("baris satu\nbaris dua")).toBe("baris satu\nbaris dua");
    expect(tidy("ban\u200Bjir\n di  rumah")).toBe("banjir di rumah");
  });

  test("tidy keeps one space and drops control characters", () => {
    expect(tidy("  a\u0000b\t\nc   d  ")).toBe("a b c d");
    expect(tidy("Ａ")).toBe("A");
  });

  test("folded is lower case without emphasis and quote marks", () => {
    expect(folded(` *A_b~c\`d"e'f‘g’h“i”J `)).toBe("abcdefghij");
  });

  test("words are letters and digits", () => {
    expect(wordsOf("Rumah-rusak, 3 KK!")).toEqual(["rumah", "rusak", "3", "kk"]);
    expect(wordsOf("  ")).toEqual([]);
  });
});

describe("place text", () => {
  test("search text is lower case letters and digits", () => {
    expect(placeSearchText("Sukamaju", "Kab. Contoh-2", "Cibeber (Kota)")).toBe("sukamaju kab contoh 2 cibeber kota");
  });

  test("a name's numerals stand in capitals; words, and letters alone, stay as they are written", () => {
    const right = [
      "Panton Rayeuk II",
      "III Koto Aur Malintang Timur",
      "Koto Nan Duo IV Koto Hilie",
      "Blok VI Baru",
      "Aron Geulumpang VII",
      "Kilometer VIII",
      "Perkebunan Air Batu III/IX",
      "Lawe Petanduk-II",
      "Lambang Sari I, II, III",
      "Koto XI Tarusan",
      "XIII Koto Kampar",
      "Banuaran Nan XX",
    ];
    for (const name of right) {
      const written = name.replace(/[IVX]+/g, (numeral) => numeral[0] + numeral.slice(1).toLowerCase());
      expect([placeName(written), placeName(name)], written).toEqual([name, name]);
      // Found by whoever types it either way.
      expect(placeSearchText(written)).toBe(placeSearchText(name));
    }
    expect(placeName("Bomou IIi")).toBe("Bomou III");
    for (const name of [
      "N i a n",
      "2 x 11 Anam Lingkuang",
      "Koto Di Air",
      "Kuala Idi",
      "Ilili",
      "Vim",
      "Lill ana",
      "Siwi",
    ])
      expect(placeName(name)).toBe(name);
  });

  test("query words: one letter words and kind words dropped, five at most", () => {
    expect(placeQueryWords("  Desa  a Sukamaju, Kec. B Cibeber satu dua tiga empat")).toEqual([
      "sukamaju",
      "cibeber",
      "satu",
      "dua",
      "tiga",
    ]);
    expect(placeQueryWords("Kelurahan Kampung Melayu")).toEqual(["kampung", "melayu"]);
    expect(placeQueryWords("kabupaten Bogor, kel. Tegal")).toEqual(["bogor", "tegal"]);
    expect(placeQueryWords("Kab. Aceh Utara kecamatan Baktiya")).toEqual(["aceh", "utara", "baktiya"]);
    // Kind words alone are all there is to search.
    expect(placeQueryWords("desa kec")).toEqual(["desa", "kec"]);
    expect(placeQueryWords("!!")).toEqual([]);
  });
});

describe("near spellings of a place word", () => {
  test("itself, each letter left out, swapped for any letter, or one more anywhere", () => {
    expect(nearWords("abcd")).toEqual([
      "abcd",
      "bcd",
      "_bcd",
      "acd",
      "a_cd",
      "abd",
      "ab_d",
      "abc",
      "abc_",
      "_abcd",
      "a_bcd",
      "ab_cd",
      "abc_d",
      "abcd_",
    ]);
    expect(nearWords("abcdefghiklmnopqrstu")).toHaveLength(1 + 20 + 20 + 21);
    expect(nearWords("soekamadjoe")).toContain("sukamaju");
  });

  test("a word under 4 or over 20 letters is only itself", () => {
    expect(nearWords("abc")).toEqual(["abc"]);
    expect(nearWords("a".repeat(21))).toEqual(["a".repeat(21)]);
  });

  test("the old spelling is read in the new one", () => {
    expect(modernSpelling("djakarta")).toBe("jakarta");
    expect(modernSpelling("tjilatjap")).toBe("cilacap");
    expect(modernSpelling("soerabaja")).toBe("surabaya");
    expect(modernSpelling("jogjakarta")).toBe("yogyakarta");
    expect(modernSpelling("njamuk sjarif")).toBe("nyamuk syarif");
    expect(modernSpelling("chairul")).toBe("khairul");
    expect(modernSpelling("sukamaju")).toBe("sukamayu");
  });
});

describe("a place named in a message, tried for the search", () => {
  test("whole, then with each last part left off", () => {
    expect(placeTries("desa Cot Seumiyong, kec. Samudera, Aceh Utara")).toEqual([
      "desa Cot Seumiyong, kec. Samudera, Aceh Utara",
      "desa Cot Seumiyong, kec. Samudera",
      "desa Cot Seumiyong",
    ]);
    expect(placeTries(" Sukamaju ")).toEqual(["Sukamaju"]);
    expect(placeTries("Sukamaju,, ")).toEqual(["Sukamaju"]);
    expect(placeTries(" , ")).toEqual([]);
  });
});

describe("short answers as people type them", () => {
  test.each([
    ["Gak tau.", "tidak tahu"],
    ["ga tahu", "tidak tahu"],
    ["nggak ada!", "tidak ada"],
    ["ngak ada", "tidak ada"],
    ["ngga ada", "tidak ada"],
    ["enggak", "tidak"],
    ["engga ada", "tidak ada"],
    ["kagak", "tidak"],
    ["tdk ada", "tidak ada"],
    ["gk", "tidak"],
    ["tak ada", "tidak ada"],
    ["belum tahu", "tidak tahu"],
    ["blm tau", "tidak tahu"],
    ["belom tau", "tidak tahu"],
    ["blum tau", "tidak tahu"],
    ["Kurang tau?!", "tidak tahu"],
    ["belum tahu pasti", "belum tahu pasti"],
    ["kami belum tahu", "kami belum tahu"],
    ["Rp. 5 taun gaduh", "rp. 5 taun gaduh"],
  ])("%s", (typed, read) => {
    expect(spoken(typed)).toBe(read);
  });
});
