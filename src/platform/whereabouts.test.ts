import { describe, expect, test } from "vitest";
import { areaOf, fromHeader, networkOf, toHeader } from "./whereabouts";

const named = (en: string) => ({ names: { en, de: `${en} (de)` } });

describe("where an address roughly is", () => {
  test("city and province in Indonesia, the country elsewhere; a name said twice once", () => {
    expect(
      areaOf({
        city: named("Bandung"),
        subdivisions: [named("West Java")],
        country: { ...named("Indonesia"), iso_code: "ID" },
      }),
    ).toBe("Bandung, West Java");
    expect(
      areaOf({
        city: named("Singapore"),
        subdivisions: [named("Singapore")],
        country: { ...named("Singapore"), iso_code: "SG" },
      }),
    ).toBe("Singapore");
    expect(areaOf({ country: { ...named("Malaysia"), iso_code: "MY" } })).toBe("Malaysia");
  });

  test("an address the file does not know, or knows without names, is nowhere", () => {
    expect(areaOf(null)).toBeNull();
    expect(areaOf({})).toBeNull();
    expect(areaOf({ city: {}, subdivisions: [], country: { iso_code: "ID" } })).toBeNull();
  });

  test("the network is its owner's name", () => {
    expect(networkOf({ autonomous_system_organization: "PT Telekomunikasi Selular" })).toBe(
      "PT Telekomunikasi Selular",
    );
    expect(networkOf({})).toBeNull();
    expect(networkOf(null)).toBeNull();
  });

  test("a name goes through a header and back whole, cut at its length; a broken one is nothing", () => {
    expect(fromHeader(toHeader("Bekasi, Jawa Barat · Ünïcode"))).toBe("Bekasi, Jawa Barat · Ünïcode");
    expect(fromHeader(toHeader("x".repeat(200)))).toHaveLength(120);
    expect(fromHeader("%E0%A4%A")).toBeNull();
    expect(fromHeader("")).toBeNull();
    expect(fromHeader(undefined)).toBeNull();
  });
});
