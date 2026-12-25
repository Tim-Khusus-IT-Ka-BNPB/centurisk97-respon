import { expect, test } from "vitest";
import SEED from "../../db/reference/facility-numbers.json";
import { checkFacilityFile, type FacilityFile } from "./facilities";
import { NEAR, nearestFacilities } from "./nearFacilities";

const rs = ["rs", 5.15, 97.05, "RSUD Uji", "+628001108001"];
const file = (...fasilitas: unknown[]) => ({ dibuat: "2026-11-27", sumber: "OpenStreetMap", fasilitas });

test("the seed passes; no source, date or place, or one broken place, does not", () => {
  expect(checkFacilityFile(SEED)).not.toBeNull();
  expect(checkFacilityFile(file(rs, ["damkar", 1, 2, "Damkar", "113"]))).not.toBeNull();
  for (const broken of [
    null,
    { ...file(rs), sumber: 1 },
    { ...file(rs), dibuat: "kemarin" },
    { ...file(rs), dibuat: 5 },
    file(),
    { ...file(rs), fasilitas: "x" },
    file(rs, null),
    file(["klinik", 1, 2, "X", "+628001"]),
    file(["rs", "1", 2, "X", "+6280011080"]),
    file(["rs", 1, "2", "X", "+6280011080"]),
    file(["rs", 1, 2, 3, "+6280011080"]),
    file(["rs", 1, 2, "X", "0812 345"]),
    file(["rs", 1, 2, "X", "+62"]),
    file(["rs", 1, 2, "X", "12"]),
  ])
    expect(checkFacilityFile(broken), JSON.stringify(broken)).toBeNull();
});

test("two of each kind at most within 30 km, nearest first, in upstream's order of kinds", () => {
  const here = { lat: 5.15, lon: 97.05 };
  // A tenth of a degree of latitude is 11.1 km.
  const at = (kind: string, northKm: number, name: string) => [
    kind,
    here.lat + northKm / 111.2,
    here.lon,
    name,
    `+62800${String(northKm * 1000).padStart(6, "0")}`,
  ];
  const near = nearestFacilities(
    checkFacilityFile(
      file(
        at("polisi", 2, "Polsek"),
        at("rs", 9, "RS Jauh"),
        at("rs", 1, "RS Dekat"),
        at("rs", 5, "RS Tengah"),
        at("damkar", 31, "Damkar Jauh"),
        at("puskesmas", 0.04, "Puskesmas"),
      ),
    ) as FacilityFile,
    here,
  );
  expect(near.map((one) => [one.kind, one.name, one.km])).toEqual([
    ["rs", "RS Dekat", 1],
    ["rs", "RS Tengah", 5],
    ["puskesmas", "Puskesmas", 0],
    ["polisi", "Polsek", 2],
  ]);
  // Each keeps its own place, for a directions link.
  expect(near[0]).toMatchObject({ lat: here.lat + 1 / 111.2, lon: here.lon });
  expect(NEAR).toEqual({ perKind: 2, maxKm: 30 });
  expect(nearestFacilities(checkFacilityFile(file(at("rs", 30, "Tepi"))) as FacilityFile, here)).toHaveLength(1);
});

test("a place the map holds twice is told once, so the next one has room", () => {
  const here = { lat: 5.15, lon: 97.05 };
  const names = (...places: readonly [northKm: number, name: string, phone: string, kind?: string][]) =>
    nearestFacilities(
      checkFacilityFile(
        file(...places.map(([km, name, phone, kind = "rs"]) => [kind, here.lat + km / 111.2, here.lon, name, phone])),
      ) as FacilityFile,
      here,
    ).map((one) => one.name);
  // The same number, however it is written and whatever the name, near or far.
  expect(
    names(
      [0.4, "RS HERMINA", "+622180191223"],
      [0.5, "IGD Hermina", "+622180191223"],
      [20, "Klinik Hermina", "02180191223"],
      [21, "RS Budi", "+622180191220"],
    ),
  ).toEqual(["RS HERMINA", "RS Budi"]);
  // The same name a short walk apart is one place under two numbers; farther off it is another.
  expect(
    names([1, "RS. Permata Bunda", "+62800001"], [1.9, "rs permata bunda", "+62800002"], [3, "RS C", "113"]),
  ).toEqual(["RS. Permata Bunda", "RS C"]);
  expect(names([1, "Polsek", "+62800001"], [2.1, "Polsek", "+62800002"])).toEqual(["Polsek", "Polsek"]);
  expect(names([1, "RS 1", "+62800001"], [1.1, "RS 2", "+62800002"])).toEqual(["RS 1", "RS 2"]);
  // Two kinds may share a number.
  expect(names([1, "RS A", "113"], [1, "Damkar A", "113", "damkar"])).toEqual(["RS A", "Damkar A"]);
  // With no name nobody can tell whose number it is.
  expect(names([0.1, "", "1500799"], [0.2, "RSIA Bunda", "1500799"])).toEqual(["RSIA Bunda"]);
});
