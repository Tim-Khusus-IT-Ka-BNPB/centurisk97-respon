import { expect, test } from "vitest";
import type { HazardTypeId } from "../domain/hazards";
import { chronologyRow } from "./summary";

// What officers read of one answered step, in the catalogue's own words.
const sentence = (hazardType: HazardTypeId, step: number, ...optionIds: string[]) =>
  chronologyRow(hazardType, { steps: [...Array.from({ length: step - 1 }, () => []), optionIds], otherText: {} }, null)
    .text;

test("a road only motorbikes get through is not told as one to walk", () => {
  expect(sentence("landslide", 6, "motorbikesOnly")).toBe("Akses ke lokasi hanya bisa dilalui sepeda motor.");
});

test("what a landslide or a hail did is told as damage, not as earth on the houses or as the wind", () => {
  expect(sentence("landslide", 4, "houses", "roads")).toBe("Longsor merusak rumah warga, menutup jalan.");
  expect(sentence("extremeWeather", 4, "roofs", "vehiclesHit")).toBe(
    "Yang rusak: atap rumah warga, kendaraan yang tertimpa.",
  );
});
