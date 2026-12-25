import { describe, expect, test } from "vitest";
import { advicePoints, reachesFarther } from "./volcano";

describe("PVMBG's advice as points", () => {
  test("each way of numbering, with spare spaces tidied", () => {
    expect(advicePoints("1. Jauhi  sungai.  2. Waspada [ APG ].")).toEqual([["Jauhi sungai."], ["Waspada [APG]."]]);
    expect(advicePoints("(1)Jauhi sungai. (2) Waspada.")).toEqual([["Jauhi sungai."], ["Waspada."]]);
    expect(advicePoints("1) Jauhi sungai. 2) Waspada.")).toEqual([["Jauhi sungai."], ["Waspada."]]);
  });

  test("a phone number, a distance and a mention of a point open no point", () => {
    const text = "1. Radius 1.5 km (lihat poin 1), telepon (022) 7272606. 2. Waspada.";
    expect(advicePoints(text)).toEqual([["Radius 1.5 km (lihat poin 1), telepon (022) 7272606."], ["Waspada."]]);
    expect(advicePoints("1. Lihat tabel 1.2. Waspada.")).toEqual([["Lihat tabel 1.2.", "Waspada."]]);
  });

  test("a sentence to a line, never cut after an initial or a title; no numbers is one point", () => {
    expect(advicePoints("Jauhi G. Merapi sejauh 5 km. Pada sektor lain 7 km.")).toEqual([
      ["Jauhi G. Merapi sejauh 5 km.", "Pada sektor lain 7 km."],
    ]);
    expect(advicePoints("Hubungi Prof. Dr. Uji di pos.")).toEqual([["Hubungi Prof. Dr. Uji di pos."]]);
    expect(advicePoints("Hubungi pos (Dr. Uji).")).toEqual([["Hubungi pos (Dr. Uji)."]]);
    // Only the last word before the full stop can be a title, and only a capital first letter opens a sentence.
    expect(advicePoints("Jauhi G.Merapi. Waspada.")).toEqual([["Jauhi G.Merapi.", "Waspada."]]);
    expect(advicePoints("Jauhi sungai. pH air berubah.")).toEqual([["Jauhi sungai. pH air berubah."]]);
    expect(advicePoints("Telepon 117. Waspada.")).toEqual([["Telepon 117.", "Waspada."]]);
    expect(advicePoints("Lihat 1. Waspada.")).toEqual([["Lihat 1.", "Waspada."]]);
    expect(advicePoints(" ")).toEqual([]);
  });

  test("a farther reach than the radius is told", () => {
    expect(reachesFarther(3, "radius 3 km, sejauh maksimal 7 km")).toBe(true);
    expect(reachesFarther(3, "radius 3 km, 500 meter dari sungai")).toBe(false);
    expect(reachesFarther(1.5, "sejauh 2,5 km")).toBe(true);
    expect(reachesFarther(3, "sejauh 2,75 km")).toBe(false);
    expect(reachesFarther(15, "sejauh 20km")).toBe(true);
    expect(reachesFarther(null, "7 km")).toBe(false);
    expect(reachesFarther(3, null)).toBe(false);
  });
});
