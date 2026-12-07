import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import * as kit from "@centurisk97/platform/kit";
import { describe, expect, test } from "vitest";

// The owner's rule of 6 December 2026 (platform's decisions 0022 and 0023): one kit for all of centurisk97, with
// no piece written twice, so one piece is used everywhere and mended once.
describe("the one kit", () => {
  test("respon keeps no small pieces and no page frame of its own: a new one is written in the kit", () => {
    for (const folder of ["atoms", "molecules", "templates"])
      expect(existsSync(`app/components/${folder}`), folder).toBe(false);
  });

  test("no piece of respon carries the name of a kit piece: one name, one piece", () => {
    const own = readdirSync("app/components", { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file) && !file.includes(".test."))
      .map((file) => basename(file).replace(/\.tsx?$/, ""));
    expect(own.length).toBeGreaterThan(90);
    expect(Object.keys(kit)).toEqual(expect.arrayContaining(["Button", "SiteHeader", "SitePage", "ConsoleFrame"]));
    expect(own.filter((name) => name in kit)).toEqual([]);
  });

  test("the pictures the kit's pieces draw are the package's own, served where the pieces name them", () => {
    for (const picture of ["bnpb-emblem.png", "kris-logo.webp", "kris-swirl.webp"]) {
      const served = readFileSync(`public/${picture}`);
      expect(served.length).toBeGreaterThan(1000);
      expect(served.equals(readFileSync(`node_modules/@centurisk97/platform/assets/${picture}`))).toBe(true);
    }
  });
});
