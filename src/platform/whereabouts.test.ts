import { describe, expect, test } from "vitest";
import { AREA_HEADER, areaOf, fromHeader, NETWORK_HEADER, networkOf, toHeader, withWhereabouts } from "./whereabouts";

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

  test("the server's reading replaces whatever the client sent; with no files, nothing is left", () => {
    const sent = () =>
      new Headers({ "x-client-address": "114.124.200.10", [AREA_HEADER]: "Monaco", [NETWORK_HEADER]: "Spoofed" });
    const read: string[] = [];
    const known = sent();
    withWhereabouts(known, (address) => {
      read.push(address);
      return { area: "Central Jakarta, Jakarta", network: "PT. Telekomunikasi Selular" };
    });
    expect(read).toEqual(["114.124.200.10"]);
    expect(fromHeader(known.get(AREA_HEADER) ?? undefined)).toBe("Central Jakarta, Jakarta");
    expect(fromHeader(known.get(NETWORK_HEADER) ?? undefined)).toBe("PT. Telekomunikasi Selular");
    const unknown = sent();
    withWhereabouts(unknown, () => ({ area: null, network: null }));
    expect([unknown.get(AREA_HEADER), unknown.get(NETWORK_HEADER)]).toEqual([null, null]);
    const none = sent();
    none.delete("x-client-address");
    withWhereabouts(none, null);
    expect([none.get(AREA_HEADER), none.get(NETWORK_HEADER)]).toEqual([null, null]);
    const noAddress = new Headers();
    withWhereabouts(noAddress, (address) => ({ area: address === "" ? null : "x", network: null }));
    expect(noAddress.get(AREA_HEADER)).toBeNull();
  });
});
