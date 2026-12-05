import { describe, expect, test } from "vitest";
import { copy } from ".";
import { TRANSLATIONS } from "./translations";

// A place of the site has one name per language: the menu label. Every line that names the place
// in Indonesian (page titles, help, footer, sheet, doors) must carry that language's menu label.
const PLACES: Readonly<Record<string, string>> = {
  "nav.about": "Tentang",
  "nav.privacy": "Kebijakan privasi",
  "nav.feed": "Situasi terkini",
  "nav.info": "Info daerah",
  "nav.numbers": "Nomor penting",
  "nav.home": "Beranda",
  "nav.missing": "Orang hilang",
  "nav.reports": "Laporan saya",
  "nav.report": "Lapor bencana",
  "nav.emergency": "Lapor darurat",
  "nav.education": "Edukasi siaga",
  "nav.more": "Lainnya",
  "help.title": "Bantuan",
  "nav.photos": "Kredit foto",
  "nav.theme": "Tema",
  "known.remove": "Hapus dari perangkat ini",
};
// Words that are lists of other things ("Lainnya" as an option) or staff's own screens.
const NOT_PLACES = [
  "desk.",
  "poster.",
  "aggregate.",
  "document.",
  "chronology.",
  "option.",
  "hazard.",
  "missing.relation.",
];
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const references = Object.entries(PLACES).flatMap(([label, name]) => {
  const named = new RegExp(`(?<!\\w)${escapeRegExp(name)}(?!\\w)`);
  return copy.keys
    .filter((key) => key !== label && !NOT_PLACES.some((prefix) => key.startsWith(prefix)))
    .filter((key) => named.test(copy.text(key)))
    .map((key) => [label, key] as const);
});

describe("menu names", () => {
  test("the Indonesian catalogue still names places the way this check expects", () => {
    expect(references.length).toBeGreaterThan(90);
    for (const [label, name] of Object.entries(PLACES)) expect(copy.text(label), label).toBe(name);
  });

  test("every language names a place with its own menu label, in every line that names it", () => {
    const wrong: string[] = [];
    for (const [language, words] of TRANSLATIONS) {
      for (const [label, key] of references) {
        const menu = words[label];
        const line = words[key];
        if (menu === undefined || line === undefined) continue;
        if (!line.toLowerCase().includes(menu.toLowerCase())) wrong.push(`${language} ${key} lacks "${menu}"`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
