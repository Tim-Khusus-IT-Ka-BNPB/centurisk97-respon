import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { LEVEL_EDGE, LEVEL_FILL, volcanoLevel } from "./levels";

const css = readFileSync("app/app.css", "utf8");
const themes = {
  light: css.slice(css.indexOf(":root {"), css.indexOf(':root[data-theme="dark"]')),
  dark: css.slice(css.indexOf(':root[data-theme="dark"]'), css.indexOf("@theme inline")),
};

// A token's relative luminance, from its OKLCH value.
function luminance(theme: keyof typeof themes, token: string): number {
  const value = new RegExp(`--${token}: oklch\\(([\\d.]+)% ([\\d.]+) ([\\d.]+)\\)`).exec(themes[theme]);
  expect(value, `${theme} ${token}`).not.toBeNull();
  const [lightness, chroma, hue] = (value as RegExpExecArray).slice(1).map(Number) as [number, number, number];
  const [a, b] = [chroma * Math.cos((hue * Math.PI) / 180), chroma * Math.sin((hue * Math.PI) / 180)];
  const L = lightness / 100;
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channel = (one: number) => Math.min(1, Math.max(0, one));
  return (
    0.2126 * channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) +
    0.7152 * channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) +
    0.0722 * channel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
  );
}
const contrast = (one: number, two: number) => (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);

describe("the forecast's level colours", () => {
  test.each(["light", "dark"] as const)("a level's word is read on its colour in the %s theme", (theme) => {
    for (const level of ["waspada", "siaga", "awas"])
      expect(contrast(luminance(theme, level), luminance(theme, `on-${level}`)), level).toBeGreaterThanOrEqual(4.5);
  });

  test("no level borrows the emergency red, which is for 112 and Lapor darurat alone", () => {
    for (const look of [...Object.values(LEVEL_FILL), ...Object.values(LEVEL_EDGE)])
      expect(look).not.toContain("signal");
  });

  test("a volcano's four levels are the forecast's four, counted from 1", () => {
    expect(([1, 2, 3, 4] as const).map(volcanoLevel)).toEqual([0, 1, 2, 3]);
  });
});
