import { expect, test } from "vitest";
import { copy } from "../../src/copy";
import { LANGUAGES } from "../../src/copy/languages";
import leaving from "../../src/copy/leaving.json";
import { isWarning } from "../../src/copy/translated";
import { TRANSLATIONS } from "../../src/copy/translations";
import { PAGE_TEXTS, pickTexts } from "./texts.server";

const warnings = copy.keys.filter(isWarning);
const regional = LANGUAGES.map(([id]) => id).filter((id) => id !== "id" && id !== "en");

// A machine can turn a safety instruction around: "keep away" became "go near" in one language.
test("the warnings stay Indonesian in every regional language, a report's questions do not", () => {
  // A report's 48, and the volcano's two on Pantauan.
  expect(warnings).toHaveLength(50);
  expect(warnings).toContain("watch.volcano.radius");
  expect(warnings).toContain("sigap.watch.text");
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

test("a page left open from the version before gets the words it draws, this version's own over them", () => {
  for (const page of Object.values(PAGE_TEXTS))
    for (const key of Object.keys(leaving)) expect(pickTexts(page)[key], key).toBeTruthy();
  expect(pickTexts(PAGE_TEXTS.start, null, "en")["consent.agree"]).toBe(TRANSLATIONS.get("en")?.["consent.agree"]);
});
