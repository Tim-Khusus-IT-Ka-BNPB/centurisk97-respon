import { expect, test } from "vitest";
import { makeText } from "../../src/copy/text";
import { TRANSLATIONS } from "../../src/copy/translations";
import { ALL_TEXTS, text } from "../testing/render";
import { optionText, questionText } from "./questionText";

const english = makeText({ ...ALL_TEXTS, ...TRANSLATIONS.get("en") });
const near = { date: "2026-12-02", time: "15:04", zone: "WIB", reporters: 3 };
const offers = JSON.stringify([
  { ...near, hazardType: "flood" },
  { ...near, hazardType: "landslide", reporters: 1 },
]);

test("the events near a report are told in the page's language", () => {
  const key = "card.sameEvent.prompt";
  expect(questionText(text, key, { district: "Tebet", offers })).toBe(
    "Di Kec. Tebet sudah ada laporan banjir sejak 2 Desember 2026, 15.04 WIB dari 3 warga; tanah longsor sejak 2 Desember 2026, 15.04 WIB dari 1 warga. Apakah yang Anda laporkan kejadian yang sama?",
  );
  expect(questionText(english, key, { district: "Tebet", offers })).toMatch(
    /^In Kec\. Tebet there is already a report of flood since .*December.*15\.04 WIB \(residents who reported it: 3\); landslide since /,
  );
});

test("a line stored with its words keeps them, and any other question is filled as it is", () => {
  const stored = "banjir sejak 2 Desember 2026, 15.04 WIB dari 3 warga";
  expect(questionText(text, "card.sameEvent.prompt", { district: "Tebet", offers: stored })).toContain(stored);
  expect(questionText(text, "card.quake.prompt", { village: "Sukamaju" })).toContain("Sukamaju");
});

test("a quake's day is in the page's language; a plain option is its label", () => {
  const labelParams = { magnitude: "5,0", date: "2026-12-02", time: "15.04", zone: "WIB", km: 22 };
  const quake = { labelKey: "card.quake.option", labelParams };
  expect(optionText(text, quake)).toBe("Magnitudo 5,0, 2 Desember 2026 pukul 15.04 WIB, 22 km dari sini");
  expect(optionText(english, quake)).toMatch(/^Magnitude 5,0, .*December.* at 15\.04 WIB, 22 km from here$/);
  expect(optionText(text, { labelKey: "card.quake.other" })).toBe(text("card.quake.other"));
});
