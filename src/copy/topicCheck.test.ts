import { describe, expect, test } from "vitest";
import seeded from "../../db/reference/education.json";
import { type EducationFile, shownTopics, topicLists } from "../domain/education";
import { LANGUAGES } from "./languages";
import { amountsAsDigits, topicLineProblem } from "./topicCheck";
import glossary from "./topicGlossary.json" with { type: "json" };

// Every shown line of the seeded topics, by its topic, its list (or its title or summary) and its place.
const lines = shownTopics(seeded as EducationFile).flatMap((topic) => [
  [topic.id, "judul", null, topic.judul] as const,
  [topic.id, "ringkas", null, topic.ringkas] as const,
  ...topicLists(topic).flatMap(({ kind, lines: told }) => told.map((line, at) => [topic.id, kind, at, line] as const)),
]);

describe("amounts written in words", () => {
  test("are read as digits, in any case, and never inside another word or after 'salah'", () => {
    expect(amountsAsDigits("Tiga hari, SETENGAH gelas dan seperempat sendok")).toBe("3 hari, 1/2 gelas dan 1/4 sendok");
    expect(amountsAsDigits("satu dua tiga empat lima enam tujuh delapan sembilan sepuluh")).toBe(
      "1 2 3 4 5 6 7 8 9 10",
    );
    for (const kept of ["Salah satu syarat", "satu-satunya jalan", "bersatu", "tigaratus", "ke-dua"])
      expect(amountsAsDigits(kept)).toBe(kept);
  });

  test("the lines of the seeded topics that hold one are the nine the glossary marks", () => {
    const found = lines
      .filter(([, , , line]) => amountsAsDigits(line) !== line)
      .map(([id, list, at]) => [id, list, at]);
    expect(found).toEqual(glossary.amountLines);
    expect(found).toHaveLength(9);
  });

  test("must be the same numbers in the translation", () => {
    const water = "Siapkan air minum untuk sedikitnya tiga hari.";
    expect(topicLineProblem(water, "Prepare drinking water for at least 3 days.", "en")).toBeNull();
    expect(topicLineProblem(water, "Prepare drinking water for at least three days.", "en")).toBe("numbers");
    const salts = "Pakai larutan 2 sendok teh gula dan setengah sendok teh garam dalam satu gelas air matang.";
    expect(
      topicLineProblem(salts, "Use 2 teaspoons of sugar and 1/2 teaspoon of salt in 1 glass of boiled water.", "en"),
    ).toBeNull();
    expect(
      topicLineProblem(salts, "Use 2 teaspoons of sugar and half a teaspoon of salt in 1 glass of boiled water.", "en"),
    ).toBe("numbers");
    // The same numbers in another order may be another dose.
    expect(
      topicLineProblem(salts, "Use 1/2 teaspoon of sugar and 2 teaspoons of salt in 1 glass of boiled water.", "en"),
    ).toBe("numberOrder");
    const rule = "Salah satu syarat peringatan: 21 hari tanpa hujan.";
    expect(topicLineProblem(rule, "One of the conditions for a warning: 21 days with no rain.", "en")).toBeNull();
    expect(topicLineProblem(rule, "1 of the conditions for a warning: 21 days with no rain.", "en")).toBe("numbers");
  });
});

describe("a translated line of a topic", () => {
  test("still passes the catalogue's own rules", () => {
    expect(topicLineProblem("Jauhi kaca.", "", "en")).toBe("empty");
    expect(topicLineProblem("Ya", "x".repeat(46), "en")).toBe("tooLong");
    expect(topicLineProblem("Jauhi kaca.", "Papan iku aman.", "jv")).toBe("safeWord");
  });

  test("keeps every name that is never translated, as often and as written", () => {
    const source = "Informasi resmi kekuatan gempa hanya dari BMKG.";
    expect(topicLineProblem(source, "Official word on a quake's strength comes only from BMKG.", "en")).toBeNull();
    expect(topicLineProblem(source, "Official word on a quake's strength comes only from the agency.", "en")).toBe(
      "keptName",
    );
    expect(topicLineProblem(source, "Official word on a quake's strength comes only from bmkg.", "en")).toBe(
      "keptName",
    );
    expect(topicLineProblem("Jauhi kaca.", "BMKG says keep away from glass.", "en")).toBe("keptName");
    const account = "Ikuti @infoBMKG dan bmkg.go.id.";
    expect(topicLineProblem(account, "Follow @infoBMKG and bmkg.go.id.", "en")).toBeNull();
    expect(topicLineProblem(account, "Follow @info BMKG and bmkg.go.id.", "en")).toBe("keptName");
    expect(topicLineProblem("Status Level II berlaku.", "Level II is in force.", "en")).toBeNull();
    expect(topicLineProblem("Status Level II berlaku.", "Level III is in force.", "en")).toBe("keptName");
  });

  test("keeps the name of a warning level where the Indonesian uses it as one", () => {
    const level = "Level II Waspada: ada kelainan yang tampak.";
    expect(topicLineProblem(level, "Level II Waspada: a change can be seen.", "en")).toBeNull();
    expect(topicLineProblem(level, "Level II Alert: a change can be seen.", "en")).toBe("levelWord");
    const both = "Ada tingkat seperti Siaga I sampai Siaga IV.";
    expect(topicLineProblem(both, "There are levels such as Siaga I to Siaga IV.", "en")).toBeNull();
    expect(topicLineProblem(both, "There are levels such as Siaga I to IV.", "en")).toBe("levelWord");
    // The same word opening a sentence is a verb, which a language may say its own way or keep.
    const verb = "Tetap di luar. Waspada longsor susulan bila hujan turun lagi.";
    expect(topicLineProblem(verb, "Stay outside. Watch for more landslides if it rains again.", "en")).toBeNull();
    expect(
      topicLineProblem(verb, "Tetap di lua. Waspada tanah runtuh susulan bila hujan turun lagi.", "msa"),
    ).toBeNull();
    expect(topicLineProblem("Waspada hoaks bencana", "Beware of disaster hoaxes", "en")).toBeNull();
    // In small letters the Indonesian may mean the level too: a translation that writes it as a name
    // adds one, which is no fault.
    const colours = "Arti warna peringatan cuaca BMKG: kuning waspada, oranye siaga, merah awas.";
    expect(
      topicLineProblem(colours, "What BMKG's warning colours mean: yellow Waspada, orange Siaga, red Awas.", "en"),
    ).toBeNull();
    expect(
      topicLineProblem(colours, "What BMKG's warning colours mean: yellow alert, orange standby.", "en"),
    ).toBeNull();
  });

  test("in the seeded topics, a level name stands in 7 lines and the same words open 8 others as verbs", () => {
    const words = /(?<![\p{L}\p{N}])(Normal|Waspada|Siaga|Awas)(?![\p{L}\p{N}])/gu;
    // Each such line with its amounts as digits and the words gone, as a translation that lost them.
    const outcomes = lines
      .filter(([, , , line]) => line.match(words) !== null)
      .map(([, , , line]) => topicLineProblem(line, amountsAsDigits(line).replace(words, "Xyz"), "en"));
    expect(outcomes.filter((outcome) => outcome === "levelWord")).toHaveLength(7);
    expect(outcomes.filter((outcome) => outcome === null)).toHaveLength(8);
    expect(outcomes).toHaveLength(15);
  });

  test("never uses its language's own words for safe", () => {
    const source = "Pindah ke tempat yang lebih tinggi.";
    expect(topicLineProblem(source, "Move to higher ground.", "en")).toBeNull();
    expect(topicLineProblem(source, "Move to a safe place.", "en")).toBe("safeWord");
    expect(topicLineProblem(source, "Move to a SAFE place.", "en")).toBe("safeWord");
    expect(topicLineProblem(source, "Move to higher ground for your safety.", "en")).toBeNull();
    expect(topicLineProblem(source, "Pindhah menyang papan sing slamet.", "jv")).toBe("safeWord");
    // A language with no list of its own is held by the catalogue's rule alone.
    expect(topicLineProblem(source, "Move to a safe place.", "id")).toBeNull();
  });

  test("every language but Indonesian has its words for safe", () => {
    expect(Object.keys(glossary.safeWords).sort()).toEqual(
      LANGUAGES.map(([id]) => id as string)
        .filter((id) => id !== "id")
        .sort(),
    );
  });
});
