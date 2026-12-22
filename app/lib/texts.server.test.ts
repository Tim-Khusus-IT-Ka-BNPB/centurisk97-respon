import { expect, test } from "vitest";
import { copy } from "../../src/copy";
import { LANGUAGES } from "../../src/copy/languages";
import { isWarning } from "../../src/copy/translated";
import { TRANSLATIONS } from "../../src/copy/translations";
import { PAGE_TEXTS, pickTexts } from "./texts.server";

const warnings = copy.keys.filter(isWarning);
const regional = LANGUAGES.map(([id]) => id).filter((id) => id !== "id" && id !== "en");

// A machine can turn a safety instruction around: "keep away" became "go near" in one language.
test("the warnings of a report stay Indonesian in every regional language, the questions do not", () => {
  expect(warnings).toHaveLength(48);
  expect(warnings).toContain("safety.tsunami");
  expect(warnings).toContain("chronology.tsunami.step6.warning");
  const question = "chronology.tsunami.step6.question";
  for (const language of regional) {
    const texts = pickTexts(PAGE_TEXTS.draft, [...warnings, question], language);
    for (const key of warnings) expect(texts[key], `${language} ${key}`).toBe(copy.text(key));
    expect(texts[question], language).toBe(TRANSLATIONS.get(language)?.[question]);
  }
});

test("the warnings are in English for who reads English", () => {
  const texts = pickTexts(PAGE_TEXTS.draft, warnings, "en");
  for (const key of warnings) expect(texts[key], key).not.toBe(copy.text(key));
});
