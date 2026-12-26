import { describe, expect, test } from "vitest";
import { copy } from ".";
import { LANGUAGES, languageFrom, OFFERED } from "./languages";
import { isTranslated, STAFF_ONLY, translationProblem } from "./translated";
import { TRANSLATIONS } from "./translations";

describe("a translated line", () => {
  test("keeps its placeholders and numbers, is no answer, and never calls anything safe", () => {
    expect(translationProblem("Hujan {mm} mm, 3 hari", "Ujeun {mm} mm, 3 uroe")).toBeNull();
    expect(translationProblem("Hujan {mm} mm", "")).toBe("empty");
    expect(translationProblem("Hujan {mm} mm", "Ujeun mm")).toBe("placeholders");
    expect(translationProblem("Hujan {mm} mm", "Ujeun {mm} {jam} mm")).toBe("placeholders");
    expect(translationProblem("Telepon 112", "Telepon 113")).toBe("numbers");
    expect(translationProblem("Telepon 112", "Telepon 112 atau 117")).toBe("numbers");
    expect(translationProblem("Ya", "x".repeat(46))).toBe("tooLong");
    expect(translationProblem("Ya", "x".repeat(45))).toBeNull();
    expect(translationProblem("Di sini", "Di sini aman")).toBe("safeWord");
    expect(translationProblem("Di sini", "Di sini keamanan")).toBeNull();
  });

  test("every public word is translated; staff's words and the file's own language never", () => {
    for (const key of [
      "card.placeSearch.title",
      "about.step3.title",
      "info.title",
      "help.title",
      "missing.title",
      "home.report",
      // Told on Situasi terkini too.
      "desk.impact.word.displaced",
    ])
      expect(isTranslated(key), key).toBe(true);
    for (const key of [
      "app.lang",
      "app.krisLogo",
      "desk.title",
      "missing.desk.title",
      "document.title",
      "poster.title",
      "warn.push.title",
    ])
      expect(isTranslated(key), key).toBe(false);
    expect(STAFF_ONLY.every((prefix) => copy.keys.some((key) => key.startsWith(prefix)))).toBe(true);
  });
});

describe("the language files", () => {
  test("each names its own language, holds only report words of the Indonesian catalogue, and passes each line", () => {
    for (const [language, words] of TRANSLATIONS) {
      expect(
        LANGUAGES.some(([id]) => id === language),
        language,
      ).toBe(true);
      expect(words["app.lang"]).toBe(language);
      for (const [key, line] of Object.entries(words)) {
        if (key === "app.lang") continue;
        expect(copy.has(key) && isTranslated(key), `${language} ${key}`).toBe(true);
        expect(translationProblem(copy.text(key), line), `${language} ${key}`).toBeNull();
      }
    }
  });

  test("a browser's language is one offered, or Indonesian", () => {
    expect(OFFERED[0]).toEqual(["id", "Bahasa Indonesia"]);
    expect(languageFrom(null)).toBe("id");
    expect(languageFrom("theme=dark; bahasa=xx")).toBe("id");
    expect(languageFrom("bahasa=id")).toBe("id");
    for (const [id] of OFFERED) expect(languageFrom(`theme=dark; bahasa=${id}`)).toBe(id);
  });
});

// It is told to people whose family is dead or missing: it never hopes that they are well, in any language.
test("the comfort line wishes strength", () => {
  const WELL =
    /baik|bae-bae|get-get|becik|horas|denggan|mejuah|madécéng|sae-sae|sehat|bhâghus|ba'ji|sökhi|bahalap|solah|melo|saé|\bwell\b/iu;
  const lines = [copy.text("reply.sympathy"), ...[...TRANSLATIONS.values()].map((words) => words["reply.sympathy"])];
  expect(lines.filter((line) => line === undefined || WELL.test(line))).toEqual([]);
});

test("telling of another event says in every language that what was told is kept", () => {
  const key = "card.sameEvent.noNote";
  const lines = [copy.text(key), ...[...TRANSLATIONS.values()].map((words) => words[key] ?? "")];
  expect(lines.filter((line) => !/impan|impen|saved/.test(line))).toEqual([]);
});

test("what a rescuer goes by says in every language what its answer says", () => {
  const files = [["id", Object.fromEntries(copy.keys.map((key) => [key, copy.text(key)]))] as const, ...TRANSLATIONS];
  for (const [language, words] of files) {
    const word = (step: string, part: string) => String(words[`chronology.${step}.${part}`]).toLowerCase();
    for (const step of [
      "flood.step4.option.roadsBlocked",
      "flood.step4.option.residentsTrapped",
      "flood.step7.option.upstreamWaterWarning",
      "volcanicEruption.step2.option.lahar",
    ])
      expect(word(step, "phrase"), language).toBe(word(step, "label"));
    expect(word("volcanicEruption.step5.option.allEvacuated", "phrase"), language).not.toMatch(/zon[ea]/);
    const inBrackets = /\((.+)\)/.exec(word("forestFire.step5.option.hazardousFacilities", "label"))?.[1] as string;
    for (const facility of inBrackets.split(", "))
      expect(word("forestFire.step5.option.hazardousFacilities", "phrase"), language).toContain(facility);
  }
});
