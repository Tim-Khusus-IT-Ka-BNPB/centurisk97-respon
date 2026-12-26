import { expect, test } from "vitest";
import { copy } from "../copy";
import type { ChronologyValue } from "../domain/fieldState";
import type { HazardTypeId } from "../domain/hazards";
import { type DraftContent, EMERGENCY_CONTENT } from "../domain/turn/content";
import { chronologyRow, withToldStory } from "./summary";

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

test("an answer that is true of one thing or another never tells officers both", () => {
  expect(sentence("tsunami", 7, "powerAndRoadsCut")).toBe(
    "Fenomena lain yang terlihat: listrik padam atau jalan terputus.",
  );
  expect(sentence("volcanicEruption", 7, "soreEyesCoughing", "cropsAndLivestockCovered")).toMatch(
    /mata perih atau batuk, tanaman atau ternak tertutup abu\.$/,
  );
  expect(sentence("volcanicEruption", 3, "poorVisibilityBreathing")).toBe(
    "Jarak pandang pendek atau warga sesak napas.",
  );
  const told = copy.keys
    .filter((key) => key.startsWith("chronology.") && key.endsWith(".phrase"))
    .filter((key) => {
      const either = [...copy.text(key.replace(/phrase$/, "label")).matchAll(/(\S+) atau (?=(\S+))/g)];
      return either.some(([, one, other]) => new RegExp(`${one} (?:dan|serta) ${other}`, "i").test(copy.text(key)));
    });
  expect(told).toEqual([]);
});

test("whoever goes there reads no less and no more than was tapped", () => {
  expect(sentence("flood", 4, "roadsBlocked", "residentsTrapped")).toBe(
    "Dampak yang terlihat: jalan tidak bisa dilewati kendaraan, warga terjebak di rumah atau di atap.",
  );
  expect(sentence("flood", 7, "upstreamWaterWarning")).toBe(
    "Potensi bahaya lanjutan: ada kabar air kiriman dari hulu.",
  );
  expect(sentence("volcanicEruption", 2, "lahar")).toBe("Erupsi disertai lahar atau lumpur di sungai.");
  expect(sentence("volcanicEruption", 5, "allEvacuated")).toBe("Seluruh warga sudah mengungsi.");
  expect(sentence("forestFire", 5, "hazardousFacilities")).toBe(
    "Api mengancam fasilitas berbahaya seperti SPBU, gudang, atau tabung gas.",
  );
  expect(sentence("forestFire", 6, "breathingTrouble")).toBe("Asap tebal, warga sesak napas.");
});

// A report begun with taps and gone on with as an emergency, before its chronology was reviewed.
const begun = (value: HazardTypeId, extra: Partial<DraftContent>): DraftContent => ({
  ...EMERGENCY_CONTENT,
  states: { hazardType: { state: "value", value, origin: "tappedOption" } },
  ...extra,
});
const chronologyOf = (content: DraftContent) => withToldStory(content).states.chronology;
const textOf = (content: DraftContent) => (chronologyOf(content) as { value: ChronologyValue } | undefined)?.value.text;

test("the steps tapped before a report became an emergency are its chronology, before the words told", () => {
  const slope = begun("landslide", {
    chronology: { steps: [[], [], ["slowCreep"], ["riverBlocked"], ["stillMoving"]], otherText: {} },
  });
  expect(textOf(slope)).toMatch(
    /^Tanah bergerak perlahan menuruni lereng\. Longsor menyumbat sungai .* masih bergerak/,
  );
  expect(chronologyOf(slope)).toMatchObject({ value: { note: null }, origin: "tappedOption" });
  const steps = [[], ["slowRise"], ["homes"], [], [], ["stillRising"]];
  const rising = begun("flood", { chronology: { steps, otherText: {} }, told: ["tolong cepat pak, air makin naik"] });
  expect(chronologyOf(rising)).toMatchObject({ value: { steps, note: "tolong cepat pak, air makin naik." } });
  expect(textOf(rising)).toBe(
    "Air naik perlahan. Genangan merendam permukiman warga. Saat dilaporkan, air masih naik. tolong cepat pak, air makin naik.",
  );
});

test("an emergency told nothing of how it happened has no chronology, and one it has stays; a note is told too", () => {
  const silent = { steps: [[], [], [], ["nothingAffected"]], otherText: {} };
  expect(chronologyOf(begun("landslide", { chronology: silent }))).toBeUndefined();
  expect(chronologyOf(begun("landslide", {}))).toBeUndefined();
  expect(textOf(begun("landslide", { note: "tebing di atas rumah" }))).toBe("tebing di atas rumah.");
  const held = withToldStory(begun("landslide", { note: "tebing di atas rumah" }));
  expect(withToldStory({ ...held, told: ["tolong"] })).toEqual({ ...held, told: ["tolong"] });
  const report = begun("landslide", { emergency: null, note: "tebing di atas rumah" });
  expect(withToldStory(report)).toBe(report);
});
