import { describe, expect, test } from "vitest";
import { readPlaceQuery } from "./placeAliases";

const AREAS: readonly (readonly [string, string])[] = [
  ["jakut", "Jakarta Utara"],
  ["jaksel", "Jakarta Selatan"],
  ["jakbar", "Jakarta Barat"],
  ["jaktim", "Jakarta Timur"],
  ["jakpus", "Jakarta Pusat"],
  ["jkt", "Jakarta"],
  ["tangsel", "Tangerang Selatan"],
  ["tng", "Tangerang"],
  ["bks", "Bekasi"],
  ["bgr", "Bogor"],
  ["dpk", "Depok"],
  ["bdg", "Bandung"],
  ["smg", "Semarang"],
  ["jogja", "Yogyakarta"],
  ["solo", "Surakarta"],
  ["sby", "Surabaya"],
  ["mlg", "Malang"],
  ["dps", "Denpasar"],
  ["mtr", "Mataram"],
  ["kpg", "Kupang"],
  ["mdn", "Medan"],
  ["plg", "Palembang"],
  ["pdg", "Padang"],
  ["pku", "Pekanbaru"],
  ["btm", "Batam"],
  ["ptk", "Pontianak"],
  ["bjm", "Banjarmasin"],
  ["bpn", "Balikpapan"],
  ["smd", "Samarinda"],
  ["mks", "Makassar"],
  ["jpr", "Jayapura"],
];

const PROVINCES: readonly (readonly [string, string])[] = [
  ["dki", "DKI Jakarta"],
  ["jabar", "Jawa Barat"],
  ["jateng", "Jawa Tengah"],
  ["jatim", "Jawa Timur"],
  ["diy", "DI Yogyakarta"],
  ["sumut", "Sumatera Utara"],
  ["sumbar", "Sumatera Barat"],
  ["sumsel", "Sumatera Selatan"],
  ["kalbar", "Kalimantan Barat"],
  ["kalteng", "Kalimantan Tengah"],
  ["kalsel", "Kalimantan Selatan"],
  ["kaltim", "Kalimantan Timur"],
  ["kaltara", "Kalimantan Utara"],
  ["sulut", "Sulawesi Utara"],
  ["sulteng", "Sulawesi Tengah"],
  ["sulsel", "Sulawesi Selatan"],
  ["sultra", "Sulawesi Tenggara"],
  ["sulbar", "Sulawesi Barat"],
  ["ntb", "Nusa Tenggara Barat"],
  ["ntt", "Nusa Tenggara Timur"],
  ["babel", "Kepulauan Bangka Belitung"],
  ["kepri", "Kepulauan Riau"],
  ["malut", "Maluku Utara"],
];

describe("a place query as the search reads it", () => {
  test("words with no short name are searched as typed", () => {
    expect(readPlaceQuery("Desa Sukamaju, Kec. Baktiya")).toEqual({
      words: [["sukamaju"], ["baktiya"]],
      province: null,
      readAs: null,
    });
  });

  test.each(AREAS)("%s is searched as typed or as %s", (short, full) => {
    expect(readPlaceQuery(short)).toEqual({ words: [[short, full.toLowerCase()]], province: null, readAs: full });
  });

  test.each(PROVINCES)("%s keeps the search in %s", (short, full) => {
    expect(readPlaceQuery(`sukamaju ${short}`)).toEqual({ words: [["sukamaju"]], province: full, readAs: full });
  });

  test("a story's place reads all its short names, in the order typed", () => {
    expect(readPlaceQuery("koja jakut")).toEqual({
      words: [["koja"], ["jakut", "jakarta utara"]],
      province: null,
      readAs: "Jakarta Utara",
    });
    expect(readPlaceQuery("bdg, jabar")).toEqual({
      words: [["bdg", "bandung"]],
      province: "Jawa Barat",
      readAs: "Bandung, Jawa Barat",
    });
    // A province alone lists the places in it.
    expect(readPlaceQuery("jabar")).toEqual({ words: [], province: "Jawa Barat", readAs: "Jawa Barat" });
  });

  test("a province written out keeps the search in it with nothing to say, wherever it stands", () => {
    expect(readPlaceQuery("bandung jawa barat")).toEqual({
      words: [["bandung"]],
      province: "Jawa Barat",
      readAs: null,
    });
    expect(readPlaceQuery("jawa barat bandung")).toEqual({
      words: [["bandung"]],
      province: "Jawa Barat",
      readAs: null,
    });
    expect(readPlaceQuery("Sorong, Papua Barat Daya")).toEqual({
      words: [["sorong"]],
      province: "Papua Barat Daya",
      readAs: null,
    });
    expect(readPlaceQuery("manokwari papua barat")).toEqual({
      words: [["manokwari"]],
      province: "Papua Barat",
      readAs: null,
    });
    // Its words apart, or a province of one word, are words of the search.
    expect(readPlaceQuery("jawa sukamaju barat").province).toBeNull();
    expect(readPlaceQuery("denpasar bali")).toEqual({ words: [["denpasar"], ["bali"]], province: null, readAs: null });
  });

  test("a second province is left out: a place is in one", () => {
    expect(readPlaceQuery("bandung jabar jatim")).toEqual({
      words: [["bandung"]],
      province: "Jawa Barat",
      readAs: "Jawa Barat",
    });
    expect(readPlaceQuery("bandung jawa barat jatim")).toEqual({
      words: [["bandung"]],
      province: "Jawa Barat",
      readAs: null,
    });
  });
});
