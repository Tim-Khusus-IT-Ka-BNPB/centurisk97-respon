import { describe, expect, test } from "vitest";
import { fullNameOf, readPlaceQuery, SHORT_NAMES } from "./placeAliases";

const AREAS: readonly (readonly [string, readonly string[]])[] = [
  ["jakut", ["Jakarta Utara"]],
  ["jaksel", ["Jakarta Selatan"]],
  ["jakbar", ["Jakarta Barat"]],
  ["jaktim", ["Jakarta Timur"]],
  ["jakpus", ["Jakarta Pusat"]],
  ["jkt", ["Jakarta"]],
  ["kepseribu", ["Kepulauan Seribu"]],
  ["tangsel", ["Tangerang Selatan"]],
  ["tng", ["Tangerang"]],
  ["tgr", ["Tangerang"]],
  ["bks", ["Bekasi"]],
  ["bgr", ["Bogor"]],
  ["dpk", ["Depok"]],
  ["bdg", ["Bandung"]],
  ["kbb", ["Bandung Barat"]],
  ["cmh", ["Cimahi"]],
  ["crb", ["Cirebon"]],
  ["smi", ["Sukabumi"]],
  ["tasik", ["Tasikmalaya"]],
  ["krw", ["Karawang"]],
  ["pwk", ["Purwakarta"]],
  ["imy", ["Indramayu"]],
  ["mjl", ["Majalengka"]],
  ["grt", ["Garut"]],
  ["cjr", ["Cianjur"]],
  ["srg", ["Serang"]],
  ["clg", ["Cilegon"]],
  ["smg", ["Semarang"]],
  ["jogja", ["Yogyakarta"]],
  ["jogya", ["Yogyakarta"]],
  ["solo", ["Surakarta"]],
  ["pwt", ["Purwokerto"]],
  ["tgl", ["Tegal"]],
  ["pkl", ["Pekalongan"]],
  ["mgl", ["Magelang"]],
  ["klt", ["Klaten"]],
  ["byl", ["Boyolali"]],
  ["kra", ["Karanganyar"]],
  ["wng", ["Wonogiri"]],
  ["sltg", ["Salatiga"]],
  ["clp", ["Cilacap"]],
  ["kbm", ["Kebumen"]],
  ["kds", ["Kudus"]],
  ["kulpro", ["Kulon Progo"]],
  ["kulonprogo", ["Kulon Progo"]],
  ["fakfak", ["Fak Fak"]],
  ["sby", ["Surabaya"]],
  ["mlg", ["Malang"]],
  ["sda", ["Sidoarjo"]],
  ["sdo", ["Sidoarjo"]],
  ["gsk", ["Gresik"]],
  ["mjk", ["Mojokerto"]],
  ["jbr", ["Jember"]],
  ["bwi", ["Banyuwangi"]],
  ["kdr", ["Kediri"]],
  ["psr", ["Pasuruan"]],
  ["pbl", ["Probolinggo"]],
  ["lmj", ["Lumajang"]],
  ["lmg", ["Lamongan"]],
  ["tlg", ["Tulungagung"]],
  ["ngw", ["Ngawi"]],
  ["pnr", ["Ponorogo"]],
  ["bjn", ["Bojonegoro", "Banjarnegara"]],
  ["dps", ["Denpasar"]],
  ["mtr", ["Mataram"]],
  ["lobar", ["Lombok Barat"]],
  ["loteng", ["Lombok Tengah"]],
  ["lotim", ["Lombok Timur"]],
  ["klu", ["Lombok Utara"]],
  ["kpg", ["Kupang"]],
  ["bna", ["Banda Aceh"]],
  ["lsm", ["Lhokseumawe"]],
  ["mdn", ["Medan"]],
  ["plg", ["Palembang"]],
  ["pdg", ["Padang"]],
  ["bkt", ["Bukittinggi"]],
  ["pku", ["Pekanbaru"]],
  ["btm", ["Batam"]],
  ["tpi", ["Tanjung Pinang"]],
  ["tanjungpinang", ["Tanjung Pinang"]],
  ["pgk", ["Pangkal Pinang"]],
  ["pangkalpinang", ["Pangkal Pinang"]],
  ["jbi", ["Jambi"]],
  ["bkl", ["Bengkulu"]],
  ["bdl", ["Bandar Lampung"]],
  ["balam", ["Bandar Lampung"]],
  ["bandarlampung", ["Bandar Lampung"]],
  ["ptk", ["Pontianak"]],
  ["skw", ["Singkawang"]],
  ["bjm", ["Banjarmasin"]],
  ["bjb", ["Banjarbaru"]],
  ["bpn", ["Balikpapan"]],
  ["smd", ["Samarinda", "Sumedang"]],
  ["plk", ["Palangkaraya"]],
  ["trk", ["Tarakan"]],
  ["mks", ["Makassar"]],
  ["makasar", ["Makassar"]],
  ["upg", ["Makassar"]],
  ["ujungpandang", ["Makassar"]],
  ["mdo", ["Manado"]],
  ["mnd", ["Manado"]],
  ["kdi", ["Kendari"]],
  ["gtlo", ["Gorontalo"]],
  ["amq", ["Ambon"]],
  ["tte", ["Ternate"]],
  ["jpr", ["Jayapura"]],
  ["soq", ["Sorong"]],
  ["mkw", ["Manokwari"]],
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

const NICKNAMES: readonly (readonly [string, string])[] = [
  ["kota kembang", "Bandung"],
  ["kota pahlawan", "Surabaya"],
  ["kota gudeg", "Yogyakarta"],
  ["kota pelajar", "Yogyakarta"],
  ["kota hujan", "Bogor"],
  ["kota apel", "Malang"],
  ["kota atlas", "Semarang"],
  ["kota lumpia", "Semarang"],
  ["kota bengawan", "Surakarta"],
  ["kota batik", "Pekalongan"],
  ["kota udang", "Cirebon"],
  ["kota reog", "Ponorogo"],
  ["kota ukir", "Jepara"],
  ["kota kretek", "Kudus"],
  ["kota daeng", "Makassar"],
  ["kota angin mamiri", "Makassar"],
  ["kota manise", "Ambon"],
  ["kota khatulistiwa", "Pontianak"],
  ["kota minyak", "Balikpapan"],
  ["kota beriman", "Balikpapan"],
  ["kota tepian", "Samarinda"],
  ["kota seribu sungai", "Banjarmasin"],
  ["kota bertuah", "Pekanbaru"],
  ["kota pempek", "Palembang"],
  ["kota tapis berseri", "Bandar Lampung"],
  ["kota gurindam", "Tanjung Pinang"],
];

describe("a place query as the search reads it", () => {
  test("words with no short name are searched as typed", () => {
    expect(readPlaceQuery("Desa Sukamaju, Kec. Baktiya")).toEqual({
      words: [["sukamaju"], ["baktiya"]],
      province: null,
      readAs: null,
    });
  });

  test.each(AREAS)("%s is searched as typed or as %s", (short, fulls) => {
    expect(readPlaceQuery(short)).toEqual({
      words: [[short, ...fulls.map((full) => full.toLowerCase())]],
      province: null,
      readAs: fulls.join(" atau "),
    });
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
    // A province of one word too, alone or not; its words apart are words of the search.
    expect(readPlaceQuery("denpasar bali")).toEqual({ words: [["denpasar"]], province: "Bali", readAs: null });
    expect(readPlaceQuery("bali")).toEqual({ words: [], province: "Bali", readAs: null });
    // The longer name is read first.
    expect(readPlaceQuery("batam kepulauan riau").province).toBe("Kepulauan Riau");
    expect(readPlaceQuery("jawa sukamaju barat").province).toBeNull();
  });

  test.each(NICKNAMES)("%s is searched as the nickname or as %s", (nickname, city) => {
    expect(readPlaceQuery(nickname)).toEqual({ words: [[nickname, city.toLowerCase()]], province: null, readAs: city });
  });

  test("a city's nickname is searched as the name or the city, wherever it stands", () => {
    expect(readPlaceQuery("kota kembang coblong")).toEqual({
      words: [["kota kembang", "bandung"], ["coblong"]],
      province: null,
      readAs: "Bandung",
    });
    expect(readPlaceQuery("kota kembang")).toEqual({
      words: [["kota kembang", "bandung"]],
      province: null,
      readAs: "Bandung",
    });
    expect(readPlaceQuery("Coblong, Kota Kembang")).toEqual({
      words: [["coblong"], ["kota kembang", "bandung"]],
      province: null,
      readAs: "Bandung",
    });
    expect(readPlaceQuery("kota seribu sungai").readAs).toBe("Banjarmasin");
    expect(readPlaceQuery("kota tapis berseri").readAs).toBe("Bandar Lampung");
    // Its words apart, or half of it, are words of the search.
    expect(readPlaceQuery("kota sungai kembang").readAs).toBeNull();
    expect(readPlaceQuery("kota").words).toEqual([["kota"]]);
    // The same city read twice is said once.
    expect(readPlaceQuery("bdg kota kembang").readAs).toBe("Bandung");
  });

  test("short names a slip may have meant, mended to their full name", () => {
    expect(SHORT_NAMES).toContain("jogja");
    expect(SHORT_NAMES).toContain("jabar");
    expect(SHORT_NAMES).toHaveLength(AREAS.length + PROVINCES.length);
    expect(fullNameOf("jogja")).toBe("Yogyakarta");
    expect(fullNameOf("jabar")).toBe("Jawa Barat");
    expect(fullNameOf("smd")).toBe("Samarinda");
    expect(fullNameOf("bandung")).toBe("bandung");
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
