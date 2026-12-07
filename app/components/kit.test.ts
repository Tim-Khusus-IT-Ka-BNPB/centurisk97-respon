import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

// The owner's rule of 6 December 2026 (platform's decision 0022): every atom and molecule lives in the kit, so
// one piece is used everywhere and mended once.
describe("the one kit", () => {
  test("respon keeps no small pieces of its own: a new one is written in the kit", () => {
    for (const folder of ["atoms", "molecules"]) expect(existsSync(`app/components/${folder}`)).toBe(false);
  });

  test("the pictures the kit's pieces draw are the package's own, served where the pieces name them", () => {
    for (const picture of ["bnpb-emblem.png", "kris-logo.webp", "kris-swirl.webp"]) {
      const served = readFileSync(`public/${picture}`);
      expect(served.length).toBeGreaterThan(1000);
      expect(served.equals(readFileSync(`node_modules/@centurisk97/platform/assets/${picture}`))).toBe(true);
    }
  });
});
