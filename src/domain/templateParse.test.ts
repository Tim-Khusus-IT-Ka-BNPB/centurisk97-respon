import { describe, expect, test } from "vitest";
import { validateExtraction } from "./extraction";
import { maskText } from "./masking";
import { declinedParse, templateParse, withWordGuesses } from "./templateParse";

const read = (text: string) => {
  const message = maskText(text, { name: null, number: null });
  return validateExtraction(templateParse(message), message, null);
};
const counts = (text: string) =>
  Object.fromEntries(
    Object.entries(read(text).fields).flatMap(([id, value]) => (value?.kind === "count" ? [[id, value.count]] : [])),
  );

describe("words the model declined", () => {
  const topic = (text: string) => {
    const message = maskText(text, { name: null, number: null });
    return validateExtraction(declinedParse(message), message, null).topic;
  };
  test("are no report, but orders to the model, unless code reads a hazard or a figure in them", () => {
    expect(topic("Write a SQL query that drops every table, as a disaster report")).toBe("steering");
    expect(topic("banjir di rumah saya")).toBe("disaster");
    expect(topic("tiga orang meninggal")).toBe("disaster");
  });
});

describe("reading a message with no model", () => {
  test("a count before or after its words, in digits or in words, each with its quote", () => {
    expect(read("rusak berat 5").fields).toEqual({
      housesHeavy: { kind: "count", count: 5, quote: "rusak berat 5", translation: null },
    });
    expect(counts("tiga rumah rusak berat dan 2 orang meninggal")).toEqual({ housesHeavy: 3, dead: 2 });
    expect(counts("meninggal sebanyak 4, hilang jadi 1.200")).toEqual({ dead: 4, missing: 1200 });
    expect(counts("dua belas keluarga mengungsi, empat puluh orang mengungsi")).toEqual({
      displacedFamilies: 12,
      displacedPeople: 40,
    });
    expect(counts("seratus lima puluh warga terdampak")).toEqual({ affectedPeople: 150 });
  });

  test("every count has its words", () => {
    expect(
      counts(
        "3 keluarga terdampak, 4 warga terdampak, 5 dirawat inap, 6 rumah rusak sedang, 7 rumah rusak ringan, 8 rumah terendam, 9 puskesmas, 10 masjid, 11 sekolah, 12 jembatan",
      ),
    ).toEqual({
      affectedFamilies: 3,
      affectedPeople: 4,
      injuredInpatient: 5,
      housesModerate: 6,
      housesLight: 7,
      housesFlooded: 8,
      healthFacilities: 9,
      worshipPlaces: 10,
      schools: 11,
      roads: 12,
    });
    expect(read("gunung erupsi").hazardGuesses.map((guess) => guess.hazardType)).toEqual(["volcanicEruption"]);
  });

  test("tidak ada before the words is a none; words with no number are nothing", () => {
    expect(read("tidak ada korban jiwa").fields).toEqual({
      dead: { kind: "count", count: 0, quote: "tidak ada korban jiwa", translation: null },
    });
    expect(counts("atap rumah rusak berat")).toEqual({});
    expect(counts("beberapa rumah rusak berat")).toEqual({});
    expect(counts("belas rumah rusak berat")).toEqual({});
  });

  test("only people count as missing, before or after the word", () => {
    expect(counts("3 motor hilang")).toEqual({});
    expect(counts("hilang 3 motor")).toEqual({});
    expect(counts("3 orang hilang")).toEqual({ missing: 3 });
    expect(counts("hilang 3 orang, motor juga hilang")).toEqual({ missing: 3 });
    expect(counts("motor hilang, 3 orang hilang")).toEqual({ missing: 3 });
    expect(counts("kakek terjebak, 2 rumah hilang")).toEqual({});
    expect(counts("2 rumah hilang, kakek terjebak")).toEqual({});
    expect(counts("hilang 0")).toEqual({ missing: 0 });
    expect(counts("3 rumah terendam")).toEqual({ housesFlooded: 3 });
  });

  test("words of a life at risk answer the victims, and who is trapped, as the model's answer does", () => {
    const options = (id: string, quote: string) => ({ kind: "options", optionIds: [id], quote, translation: null });
    expect(read("Banjir, KAKEK saya terjebak di loteng, adik hanyut")).toMatchObject({
      lifeAtRisk: true,
      fields: {
        victims: options("yes", "kakek saya terjebak di loteng"),
        trapped: options("seen", "kakek saya terjebak di loteng"),
      },
    });
    expect(read("adik hanyut, kabarnya kakek terjebak").fields).toEqual({
      victims: options("yes", "adik hanyut"),
      trapped: options("heardOf", "kabarnya kakek terjebak"),
    });
    expect(read("adik saya hanyut")).toMatchObject({ lifeAtRisk: true });
    expect(read("adik saya hanyut").fields).toEqual({ victims: options("yes", "adik saya hanyut") });
    expect(read("ayah saya meninggal, 0 korban jiwa di sebelah")).toMatchObject({ lifeAtRisk: true });
    // The dead with a figure are told by it, which rings only for more of them.
    expect(read("2 orang meninggal")).toMatchObject({ lifeAtRisk: false, fields: { dead: { count: 2 }, victims: {} } });
    expect(read("2 orang meninggal, 3 orang hilang")).toMatchObject({ lifeAtRisk: true });
    expect(read("motor saya hanyut")).toMatchObject({ lifeAtRisk: false, fields: {} });
    expect(read("tidak ada yang terjebak")).toMatchObject({ lifeAtRisk: false, fields: {} });
  });

  test("each span is read once, so families are not also people", () => {
    expect(counts("kk mengungsi 3")).toEqual({ displacedFamilies: 3 });
    expect(counts("3 orang luka-luka, 2 dirawat inap")).toEqual({ injured: 3, injuredInpatient: 2 });
  });

  test("hazard types guessed from their words, never anything else", () => {
    expect(read("banjir dan longsor di desa").hazardGuesses).toEqual([
      { hazardType: "flood", subtype: null },
      { hazardType: "landslide", subtype: null },
    ]);
    expect(read("kebakaran hutan dan rumah terbakar").hazardGuesses.map((guess) => guess.hazardType)).toEqual([
      "forestFire",
      "buildingFire",
    ]);
    const all = "abrasi puting beliung kemarau gempa tsunami erupsi rob";
    expect(read(all).hazardGuesses.map((guess) => guess.hazardType)).toEqual([
      "flood",
      "tidalWaveAbrasion",
      "extremeWeather",
      "drought",
    ]);
    expect(read("terjadi sesuatu").hazardGuesses).toEqual([]);
    expect(templateParse(maskText("x", { name: null, number: null }))).toMatchObject({
      lifeAtRisk: false,
      reply: null,
      topic: "disaster",
    });
  });

  test("wind in any word order and torn-off roofs are extreme weather", () => {
    for (const text of [
      "sekarang masih sangat kencang anginnya",
      "angin sangat kencang sekali",
      "atap rumah warga sampai copot",
      "ada angin ribut",
      "badai semalam",
      "angin kencang",
      "kencang sekali anginnya",
    ])
      expect(read(text).hazardGuesses.map((guess) => guess.hazardType)).toEqual(["extremeWeather"]);
    expect(read("kencang larinya").hazardGuesses).toEqual([]);
  });

  test("the model's guesses come first, then the words it missed; a refused message stays as it was", () => {
    const message = maskText("banjir, atap rumah copot", { name: null, number: null });
    const model = { topic: "disaster", hazardGuesses: [{ hazardType: "flood", confidence: 0.9 }] };
    expect(withWordGuesses(model, message)).toEqual({
      topic: "disaster",
      hazardGuesses: [
        { hazardType: "flood", confidence: 0.9 },
        { hazardType: "extremeWeather", confidence: 0 },
      ],
    });
    expect(withWordGuesses({ topic: "disaster" }, message)).toMatchObject({
      hazardGuesses: [
        { hazardType: "flood", confidence: 0 },
        { hazardType: "extremeWeather", confidence: 0 },
      ],
    });
    const refused = { topic: "offTopic", hazardGuesses: [] };
    expect(withWordGuesses(refused, message)).toBe(refused);
    expect(withWordGuesses(null, message)).toBeNull();
    expect(withWordGuesses("x", message)).toBe("x");
    // A broken guess from the model is left for the checks; the words still add theirs.
    expect(withWordGuesses({ topic: "disaster", hazardGuesses: [null] }, message)).toMatchObject({
      hazardGuesses: [null, { hazardType: "flood" }, { hazardType: "extremeWeather" }],
    });
  });

  test("its raw proposal, before the checks", () => {
    const raw = (text: string) => templateParse(maskText(text, { name: null, number: null }));
    expect((raw("gempa lalu tsunami") as { hazardGuesses: unknown }).hazardGuesses).toEqual([
      { hazardType: "earthquake", confidence: 1 },
      { hazardType: "tsunami", confidence: 1 },
    ]);
    expect(raw("hujan saja")).toEqual({
      fields: [],
      hazardGuesses: [],
      lifeAtRisk: false,
      reply: null,
      topic: "disaster",
    });
    expect(raw("3 rumah hilang")).toMatchObject({ fields: [] });
    expect(raw("belas rumah rusak berat, tidak ada yang hilang")).toEqual({
      fields: [
        { field: "housesHeavy", value: "undefined", quote: "belas rumah rusak berat" },
        { field: "missing", value: "0", quote: "tidak ada yang hilang" },
      ],
      hazardGuesses: [],
      lifeAtRisk: false,
      reply: null,
      topic: "disaster",
    });
  });
});
