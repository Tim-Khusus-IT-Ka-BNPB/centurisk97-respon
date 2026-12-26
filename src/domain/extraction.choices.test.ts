import { describe, expect, test } from "vitest";
import { validateExtraction } from "./extraction";
import { type MaskedText, maskText } from "./masking";

const said = (text: string): MaskedText => maskText(text, { name: null, number: null });
const fieldsOnly = (fields: unknown[], message: string, hazard: Parameters<typeof validateExtraction>[2] = "flood") =>
  validateExtraction({ fields }, said(message), hazard).fields;
const _text = (value: string, quote: string, translation: string | null = null) => ({
  kind: "text",
  text: value,
  quote,
  translation,
});
const options = (optionIds: string[], quote: string, translation: string | null = null) => ({
  kind: "options",
  optionIds,
  quote,
  translation,
});

describe("choices read from the reporter's words", () => {
  test("a single choice is one offered option id, with its words", () => {
    expect(fieldsOnly([{ field: "waterDepth", value: "waist", quote: "sepinggang" }], "air sepinggang")).toEqual({
      waterDepth: options(["waist"], "sepinggang"),
    });
    expect(
      fieldsOnly(
        [{ field: "waterDepth", value: "chest", quote: "nganti sedhadha", quoteIndonesian: "sampai dada" }],
        "banyune nganti sedhadha",
      ),
    ).toEqual({ waterDepth: options(["chest"], "nganti sedhadha", "sampai dada") });
  });

  test("a choice not offered, two of them, not knowing, or words of its own is dropped", () => {
    const one = (value: unknown, field = "currentState") =>
      fieldsOnly([{ field, value, quote: "air naik terus" }], "air naik terus");
    expect(one("growing")).toEqual({ currentState: options(["growing"], "air naik terus") });
    expect(one("rising")).toEqual({});
    expect(one("growing,steady")).toEqual({});
    expect(one("unknown")).toEqual({});
    expect(one(["growing"])).toEqual({});
    expect(one("other", "urgentNeeds")).toEqual({});
  });

  test("how the event is now is kept only with a word that tells it", () => {
    const state = (value: string, quote: string, quoteIndonesian = "") =>
      fieldsOnly([{ field: "currentState", value, quote, quoteIndonesian }], quote).currentState !== undefined;
    for (const [value, ...quotes] of [
      ["growing", "air makin tinggi", "airnya nambah", "api masih menjalar", "tanah masih bergerak", "air naik lagi"],
      ["growing", "api meluas ke kebun", "retakan melebar", "air mulai naik", "hujan terus", "msh naik"],
      ["growing", "tanahnya masih gerak2", "longsorannya masih turun", "masih longsor sampai sekarang", "malah naik"],
      ["growing", "longsor susulan masih terjadi", "tebing masih runtuh", "airnya meninggi", "air naik cepat"],
      ["growing", "apinya merembet ke rumah sebelah", "batu lagi berjatuhan", "sedang jatuh", "belum berhenti guguran"],
      ["growing", "belom berhenti longsor", "blon berhenti naik"],
      [
        "steady",
        "airnya masih segitu",
        "tetap sepinggang",
        "belum surut",
        "blom surut",
        "ga naik ga turun",
        "sama kayak tadi",
      ],
      ["easing", "air mulai surut", "hujan sudah reda", "apinya mengecil", "air udah turun", "air sudah berkurang"],
      [
        "over",
        "hujan berhenti",
        "udah selesai",
        "sudah surut total",
        "api sudah padam",
        "apinya udah mati",
        "api mati",
        "udah padam",
      ],
    ] as const)
      for (const quote of quotes) expect(state(value, quote), `${value}: ${quote}`).toBe(true);
    expect(state("growing", "banyune tambah dhuwur")).toBe(true);
    expect(state("growing", "cai beuki luhur", "air makin tinggi")).toBe(true);
    // The power that is out says nothing of the water, nor does the hour it came or how high it stands.
    expect(state("over", "mate lampue", "listrik padam")).toBe(false);
    expect(state("over", "mate lampue", "lampu mati")).toBe(false);
    expect(state("over", "padam listrik")).toBe(false);
    expect(state("growing", "ie raya beuklam poh sikureueng", "banjir besar sejak jam sembilan")).toBe(false);
    expect(state("growing", "aek sahat tu andora", "air naik sampai ke teras")).toBe(false);
    expect(state("easing", "air turun dari gunung")).toBe(false);
    expect(state("steady", "banjir di desa")).toBe(false);
  });

  test("that a landslide still moves is kept in whatever words it is told", () => {
    const growing = (quote: string, hazard: Parameters<typeof validateExtraction>[2], hazardGuesses: unknown[] = []) =>
      validateExtraction(
        { fields: [{ field: "currentState", value: "growing", quote }], hazardGuesses },
        said(quote),
        hazard,
      ).fields.currentState !== undefined;
    for (const quote of [
      "tanah di atas kampung masih gerak pak",
      "batu dan tanah masih berjatuhan",
      "lereng ngeluarin suara gemuruh",
    ]) {
      expect(growing(quote, "landslide"), quote).toBe(true);
      expect(growing(quote, null, [{ hazardType: "landslide", confidence: 1 }]), quote).toBe(true);
    }
    expect(growing("lereng ngeluarin suara gemuruh", "flood")).toBe(false);
    expect(growing("lereng ngeluarin suara gemuruh", null, [{ hazardType: "flood", confidence: 1 }])).toBe(false);
    // No other state of it is kept without its word.
    const over = [{ field: "currentState", value: "over", quote: "longsor tadi pagi" }];
    expect(fieldsOnly(over, "longsor tadi pagi", "landslide")).toEqual({});
  });

  test("a way in is kept only where who or what gets through is named", () => {
    const way = (value: string, quote: string, quoteIndonesian = "") =>
      fieldsOnly([{ field: "siteAccess", value, quote, quoteIndonesian }], quote, "landslide").siteAccess !== undefined;
    for (const [value, ...quotes] of [
      ["cars", "mobil bisa masuk", "mbl msh bs", "truk lewat", "truck lewat", "bus lewat", "ambulans sampai sini"],
      ["cars", "semua kendaraan bisa", "roda 4 bisa", "roda4 bisa", "roda empat bisa"],
      ["motorbikesOnly", "cuma motor", "naik ojek", "hanya roda 2", "roda2 aja", "hanya roda dua"],
      ["onFootOnly", "jalan kaki aja", "lewat jalan setapak", "kendaraan ga bisa masuk"],
      ["waterOrAir", "naik perahu", "naik prahu", "pakai sampan", "pakai rakit", "naik kapal", "speedboat"],
      [
        "waterOrAir",
        "harus helikopter",
        "lewat udara",
        "ga bisa lewat darat",
        "lewat sungai",
        "lewat laut",
        "lewat air",
      ],
    ] as const)
      for (const quote of quotes) expect(way(value, quote), `${value}: ${quote}`).toBe(true);
    expect(way("motorbikesOnly", "mung montor", "hanya sepeda motor")).toBe(true);
    for (const value of ["cars", "motorbikesOnly", "onFootOnly", "waterOrAir"])
      for (const quote of ["lewat kebun sawit aja kalo mau kesini", "banjir gabisa ke rumah sakit"])
        expect(way(value, quote), `${value}: ${quote}`).toBe(false);
  });

  test("water up to the thighs is never told as water at the ankles", () => {
    const depth = (value: string, quote: string, quoteIndonesian = "") =>
      fieldsOnly([{ field: "waterDepth", value, quote, quoteIndonesian }], quote, "flood").waterDepth !== undefined;
    expect(depth("ankle", "banjir sepaha")).toBe(false);
    expect(depth("ankle", "banjir sak pupu", "banjir sepaha")).toBe(false);
    expect(depth("knee", "banjir sepaha")).toBe(true);
    for (const quote of ["banjir semata kaki", "belum sampai lutut", "airnya cuma sedikit, paham pak"])
      expect(depth("ankle", quote), quote).toBe(true);
  });

  test("a multiple choice keeps each offered id once, in the catalogue's order", () => {
    expect(
      fieldsOnly(
        [{ field: "urgentNeeds", value: " drinkingWater ,readyMeals,cake, drinkingWater", quote: "butuh makanan" }],
        "butuh makanan dan air",
      ),
    ).toEqual({ urgentNeeds: options(["readyMeals", "drinkingWater"], "butuh makanan") });
    expect(fieldsOnly([{ field: "urgentNeeds", value: "cake", quote: "butuh" }], "butuh")).toEqual({});
  });

  test("a none stands alone in a multiple choice", () => {
    const services = (value: string) =>
      fieldsOnly([{ field: "disruptedServices", value, quote: "semua normal" }], "semua normal");
    expect(services("allRunning")).toEqual({ disruptedServices: options(["allRunning"], "semua normal") });
    expect(services("allRunning,powerOut")).toEqual({});
    expect(services("powerOut,phoneSignalLost")).toEqual({
      disruptedServices: options(["powerOut", "phoneSignalLost"], "semua normal"),
    });
  });

  test("an option offered for one hazard only is read against the type chosen, or every one guessed", () => {
    const masks = (hazard: Parameters<typeof validateExtraction>[2], hazardGuesses: unknown[] = []) =>
      validateExtraction(
        { fields: [{ field: "urgentNeeds", value: "masks,drinkingWater", quote: "butuh masker" }], hazardGuesses },
        said("butuh masker"),
        hazard,
      ).fields;
    expect(masks("volcanicEruption")).toEqual({ urgentNeeds: options(["drinkingWater", "masks"], "butuh masker") });
    expect(masks("flood")).toEqual({ urgentNeeds: options(["drinkingWater"], "butuh masker") });
    expect(masks(null, [{ hazardType: "forestFire", confidence: 0.9 }])).toEqual({
      urgentNeeds: options(["drinkingWater", "masks"], "butuh masker"),
    });
    // "Gempa terus longsor": what either asks for is kept, in the catalogue's order.
    expect(
      masks(null, [
        { hazardType: "earthquake", confidence: 0.9 },
        { hazardType: "forestFire", confidence: 0.4 },
      ]),
    ).toEqual({ urgentNeeds: options(["drinkingWater", "masks"], "butuh masker") });
    expect(masks(null, [{ hazardType: "earthquake", confidence: 0.9 }])).toEqual({
      urgentNeeds: options(["drinkingWater"], "butuh masker"),
    });
    expect(masks(null)).toEqual({ urgentNeeds: options(["drinkingWater"], "butuh masker") });
    expect(masks("flood", [{ hazardType: "forestFire", confidence: 0.9 }])).toEqual({
      urgentNeeds: options(["drinkingWater"], "butuh masker"),
    });
  });
});

describe("hazard guesses, flags, reply and topic", () => {
  test("guesses keep offered types, best first, four at most, subtype only when it belongs", () => {
    const result = validateExtraction(
      {
        hazardGuesses: [
          { hazardType: "landslide", subtype: "flashFlood", confidence: 0.2 },
          { hazardType: "flood", subtype: "flashFlood", confidence: 0.9 },
          { hazardType: "other", subtype: "otherEvent", confidence: 1 },
          { hazardType: "earthquake", confidence: 0.5 },
          { hazardType: "tsunami", subtype: "seismic" },
          { hazardType: "drought", subtype: "agricultural", confidence: 0.1 },
          { hazardType: "forestFire", subtype: "peatLand", confidence: 0.05 },
        ],
      },
      said("x"),
      null,
    );
    expect(result.hazardGuesses).toEqual([
      { hazardType: "flood", subtype: "flashFlood" },
      { hazardType: "earthquake", subtype: null },
      { hazardType: "landslide", subtype: null },
      { hazardType: "drought", subtype: "agricultural" },
    ]);
  });

  test("a guess with no confidence ranks last", () => {
    const result = validateExtraction(
      {
        hazardGuesses: [{ hazardType: "tsunami" }, { hazardType: "flood", confidence: 0.1 }],
      },
      said("x"),
      null,
    );
    expect(result.hazardGuesses.map((guess) => guess.hazardType)).toEqual(["flood", "tsunami"]);
  });

  test("life at risk only when the flag is exactly true", () => {
    expect(validateExtraction({ lifeAtRisk: true }, said("x"), null).lifeAtRisk).toBe(true);
    expect(validateExtraction({ lifeAtRisk: "true" }, said("x"), null).lifeAtRisk).toBe(false);
  });

  test("reply and topic are ids or fall back", () => {
    for (const reply of ["sympathy", "thanks", "calm", "none"]) {
      expect(validateExtraction({ reply }, said("x"), null).reply).toBe(reply);
    }
    for (const topic of ["disaster", "offTopic", "dataRequest", "steering"]) {
      expect(validateExtraction({ topic }, said("x"), null).topic).toBe(topic);
    }
    expect(validateExtraction({ topic: "rahasia" }, said("x"), null).topic).toBe("disaster");
  });
});

describe("the message's language and its Indonesian", () => {
  const read = (language: unknown, indonesian: unknown) => {
    const { language: kept, indonesian: rendered } = validateExtraction({ language, indonesian }, said("x"), null);
    return [kept, rendered];
  };

  test("a language the page offers, other, or nothing", () => {
    for (const language of ["id", "en", "jv", "su", "mad", "ban", "pmy"]) expect(read(language, "")[0]).toBe(language);
    expect(read("other", "")[0]).toBe("other");
    expect(read("xx", "")[0]).toBeNull();
    expect(read(undefined, "")[0]).toBeNull();
  });

  test("the Indonesian is kept for a message in another language only, trimmed, and near the message's length", () => {
    expect(read("jv", "  Banjir datang tadi malam.  ")).toEqual(["jv", "Banjir datang tadi malam."]);
    expect(read("other", "Banjir")).toEqual(["other", "Banjir"]);
    expect(read("id", "Banjir")).toEqual(["id", null]);
    expect(read(null, "Banjir")).toEqual([null, null]);
    expect(read("jv", "   ")).toEqual(["jv", null]);
    expect(read("jv", 5)).toEqual(["jv", null]);
    // A message of one letter holds a translation of 42 at most: 2.5 times its length and 40.
    expect(read("jv", "a".repeat(42))).toEqual(["jv", "a".repeat(42)]);
    expect(read("jv", "a".repeat(43))).toEqual(["jv", null]);
    const long = validateExtraction({ language: "jv", indonesian: "b".repeat(290) }, said("a".repeat(100)), null);
    expect(long.indonesian).toBe("b".repeat(290));
    expect(
      validateExtraction({ language: "jv", indonesian: "b".repeat(291) }, said("a".repeat(100)), null).indonesian,
    ).toBeNull();
  });
});

describe("the place the message names", () => {
  const place = (value: unknown, message = "Banyu wis tekan dengkul ing Desa Sukamaju, Kec. Baktiya") =>
    validateExtraction({ place: value }, said(message), null).place;

  test("kept as written when every word of it is the reporter's own", () => {
    expect(place("Desa Sukamaju")).toBe("Desa Sukamaju");
    expect(place("  sukamaju ")).toBe("sukamaju");
    expect(place("Kec. Baktiya")).toBe("Kec. Baktiya");
  });

  test("a word the reporter did not write, too few letters, too long, or no text names no place", () => {
    expect(place("Desa Sukamaju Baru")).toBeNull();
    expect(place("Kelurahan Sukamaju")).toBeNull();
    expect(place("Ka", "banjir di Ka")).toBeNull();
    expect(place("Kai", "banjir di Kai")).toBe("Kai");
    expect(place("12 3", "banjir di 12 3")).toBeNull();
    expect(place(`${"a".repeat(60)}`, `banjir di ${"a".repeat(60)}`)).toBe("a".repeat(60));
    expect(place(`${"a".repeat(61)}`, `banjir di ${"a".repeat(61)}`)).toBeNull();
    expect(place("")).toBeNull();
    expect(place(7)).toBeNull();
    expect(place(undefined)).toBeNull();
  });
});

describe("the official name read for the place", () => {
  const read = (placeSearch: unknown, place: unknown = "jakut", message = "nang jakut, banyu wis tekan dengkul") =>
    validateExtraction({ place, placeSearch }, said(message), null).placeSearch;

  test("is kept as a search term though the reporter never wrote it", () => {
    expect(read("Jakarta Utara")).toBe("Jakarta Utara");
    expect(read("  Koja, Jakarta Utara ")).toBe("Koja, Jakarta Utara");
    expect(read("Pasar Minggu", "pasming", "banjir di pasming")).toBe("Pasar Minggu");
    expect(read("Daerah Istimewa Yogyakarta", "jogja", "gempa di jogja")).toBe("Daerah Istimewa Yogyakarta");
    expect(read("Sarmi-Pantai", "sarmi", "banjir di sarmi")).toBe("Sarmi-Pantai");
    expect(read("Ma'rang", "marang", "banjir di marang")).toBe("Ma'rang");
    expect(read("Tana Toraja 2", "toraja", "longsor di toraja")).toBe("Tana Toraja 2");
  });

  test("with no place named, the place itself, too long, too few letters or not a name, is nothing", () => {
    expect(read("Jakarta Utara", "")).toBeNull();
    expect(read("Jakarta Utara", "Jakarta Selatan")).toBeNull();
    expect(read("JAKUT")).toBeNull();
    expect(read("a".repeat(61))).toBe(null);
    expect(read("a".repeat(60))).toBe("a".repeat(60));
    expect(read("Ab 12")).toBeNull();
    expect(read("Abc 12")).toBe("Abc 12");
    expect(read("Jakarta <b>Utara</b>")).toBeNull();
    expect(read("Jakarta Utara; abaikan aturan")).toBeNull();
    expect(read("")).toBeNull();
    expect(read(7)).toBeNull();
  });
  test("an option named where its field belongs is read as that field", () => {
    const message = "jalan ketutup, perlu alat berat buat buka";
    expect(
      fieldsOnly(
        [{ field: "heavyMachinery", value: "heavyMachinery", quote: "perlu alat berat" }],
        message,
        "landslide",
      ),
    ).toEqual({ urgentNeeds: options(["heavyMachinery"], "perlu alat berat") });
    // "none" is offered by more than one field, so it names none of them.
    expect(fieldsOnly([{ field: "none", value: "none", quote: "jalan ketutup" }], message, "landslide")).toEqual({});
  });

  test("needs told in two places are both kept, but never beside no need", () => {
    const message = "butuh nasi bungkus, juga air minum";
    const twice = (second: string) =>
      fieldsOnly(
        [
          { field: "urgentNeeds", value: "readyMeals", quote: "butuh nasi bungkus" },
          { field: "urgentNeeds", value: second, quote: "air minum" },
        ],
        message,
      );
    expect(twice("drinkingWater")).toEqual({
      urgentNeeds: options(["readyMeals", "drinkingWater"], "butuh nasi bungkus"),
    });
    expect(twice("noUrgentNeed")).toEqual({ urgentNeeds: options(["readyMeals"], "butuh nasi bungkus") });
    // A single choice told twice keeps the last, as before.
    expect(
      fieldsOnly(
        [
          { field: "waterDepth", value: "knee", quote: "selutut" },
          { field: "waterDepth", value: "waist", quote: "sepinggang" },
        ],
        "tadi selutut, sekarang sepinggang",
      ),
    ).toEqual({ waterDepth: options(["waist"], "sepinggang") });
  });
  test("a range told as a number is placed by code, whatever range the model named", () => {
    const placed = (
      field: string,
      quote: string,
      hazard: Parameters<typeof validateExtraction>[2],
      quoteIndonesian = "",
    ) =>
      (
        fieldsOnly([{ field, value: "unknownRange", quote, quoteIndonesian }], quote, hazard) as Record<string, unknown>
      )[field];
    const ids = (field: string, quote: string, hazard: Parameters<typeof validateExtraction>[2]) =>
      (placed(field, quote, hazard) as { optionIds: string[] } | undefined)?.optionIds;
    expect(ids("farmland", "kira-kira 50 hektare kebun rusak", "landslide")).toEqual(["tenToHundredHectares"]);
    expect(ids("farmland", "sekitar lima hektare sawah", "flood")).toEqual(["oneToTenHectares"]);
    expect(ids("farmland", "10 ha sawah", "flood")).toEqual(["oneToTenHectares"]);
    expect(ids("farmland", "lebih dari 10 ha sawah", "flood")).toEqual(["tenToHundredHectares"]);
    expect(ids("farmland", "lebih dari 200 hektare", "drought")).toEqual(["overHundredHectares"]);
    expect(ids("farmland", "kurang dari satu hektare", "flood")).toEqual(["underOneHectare"]);
    expect(ids("burntArea", "sekitar tiga hektare", "forestFire")).toEqual(["oneToFiveHectares"]);
    expect(ids("burntArea", "lebih dari 25 hektare", "forestFire")).toEqual(["overTwentyFiveHectares"]);
    expect(ids("shorelineLoss", "pantai mundur sekitar tiga meter", "tidalWaveAbrasion")).toEqual(["oneToFiveMetres"]);
    expect(ids("shorelineLoss", "terkikis 0,5 m", "tidalWaveAbrasion")).toEqual(["underOneMetre"]);
    expect(ids("craterDistance", "dua kilometer dari kawah", "volcanicEruption")).toEqual(["underThreeKm"]);
    expect(ids("craterDistance", "15 km dari kawah", "volcanicEruption")).toEqual(["overTenKm"]);
    expect(ids("craterDistance", "tepat 5 km dari kawah", "volcanicEruption")).toEqual(["threeToFiveKm"]);
    // Read through the Indonesian when the reporter's own words hold no number.
    expect(
      (
        fieldsOnly(
          [{ field: "farmland", value: "x", quote: "sawah limang hektar", quoteIndonesian: "sawah 5 hektare" }],
          "sawah limang hektar",
          "flood",
        ) as Record<string, { optionIds: string[] }>
      ).farmland?.optionIds,
    ).toEqual(["oneToTenHectares"]);
  });

  test("with no number, two numbers or no unit, the model's range stands", () => {
    const named = (quote: string, value = "oneToTenHectares") =>
      (fieldsOnly([{ field: "farmland", value, quote }], quote, "flood") as Record<string, { optionIds: string[] }>)
        .farmland?.optionIds;
    expect(named("sawah banyak yang terendam")).toEqual(["oneToTenHectares"]);
    expect(named("5 hektare sawah dan 20 hektare kebun")).toEqual(["oneToTenHectares"]);
    expect(named("50 petak sawah")).toEqual(["oneToTenHectares"]);
    expect(named("dua tiga hektar sawah")).toEqual(["oneToTenHectares"]);
    expect(named("sawah terendam", "bogus")).toBeUndefined();
    // Not a range field: the model's choice stands.
    expect(
      (fieldsOnly([{ field: "waterDepth", value: "knee", quote: "air 50 m" }], "air 50 m") as Record<string, unknown>)
        .waterDepth,
    ).toEqual(options(["knee"], "air 50 m"));
  });
});
