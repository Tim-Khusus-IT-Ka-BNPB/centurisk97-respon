import { describe, expect, test } from "vitest";
import type { FieldStates } from "../fieldState";
import {
  applicableFields,
  chosenHazardType,
  completePercent,
  fieldsForHazard,
  keepableFields,
  reporterFields,
} from "./applicable";
import { FIELDS } from "./catalogue";

const ids = (fields: readonly { id: string }[]) => fields.map((field) => field.id);
const tapped = (value: string) => ({ state: "value", value, origin: "tappedOption" }) as const;
const count = (value: number) => ({ state: "value", value, origin: "boxEntry" }) as const;
const none = { state: "none", origin: "boxEntry" } as const;

describe("fields that apply", () => {
  test("before a hazard type only fields open to every type apply", () => {
    const fields = ids(fieldsForHazard(null));
    expect(fields).toContain("housesHeavy");
    expect(fields).toContain("roads");
    expect(fields).not.toContain("housesFlooded");
    expect(fields).not.toContain("waterDepth");
  });

  test("drought drops house, facility and road damage", () => {
    const fields = ids(fieldsForHazard("drought"));
    for (const id of [
      "housesHeavy",
      "housesModerate",
      "housesLight",
      "schools",
      "healthFacilities",
      "worshipPlaces",
      "roads",
    ]) {
      expect(fields).not.toContain(id);
    }
    expect(fields).toContain("cleanWater");
    expect(fields).toContain("farmland");
  });

  test("flood adds flooded houses, water depth and farmland", () => {
    const fields = ids(fieldsForHazard("flood"));
    expect(fields).toEqual(expect.arrayContaining(["housesFlooded", "waterDepth", "farmland", "roads"]));
    expect(fields).not.toContain("burntArea");
  });

  test("fires have no road question; building fire also no farmland", () => {
    expect(ids(fieldsForHazard("forestFire"))).not.toContain("roads");
    expect(ids(fieldsForHazard("forestFire"))).toContain("burntArea");
    expect(ids(fieldsForHazard("buildingFire"))).not.toContain("farmland");
    expect(ids(fieldsForHazard("buildingFire"))).toContain("housesHeavy");
  });

  test("the chosen hazard type comes from a stored value only", () => {
    expect(chosenHazardType({ hazardType: tapped("flood") })).toBe("flood");
    expect(chosenHazardType({ hazardType: tapped("rahasia") })).toBeNull();
    expect(chosenHazardType({ hazardType: { state: "notYetKnown" } })).toBeNull();
    expect(chosenHazardType({})).toBeNull();
  });

  test("a follow-up applies only when its parent count is above 0", () => {
    const followUps = (states: FieldStates) =>
      ids(applicableFields(states)).filter((id) =>
        ["injuredInpatient", "shelters", "roadNames", "roadPassable"].includes(id),
      );
    expect(followUps({})).toEqual([]);
    expect(followUps({ injured: none, roads: { state: "confirmedUnknown", origin: "boxEntry" } })).toEqual([]);
    expect(followUps({ injured: count(1), displacedPeople: count(4), roads: count(2) })).toEqual([
      "injuredInpatient",
      "shelters",
      "roadNames",
      "roadPassable",
    ]);
    expect(followUps({ injured: { state: "notYetKnown" } })).toEqual([]);
  });

  test("a follow-up told in words shows while its parent is not counted, never beside a 0", () => {
    const shown = (states: FieldStates) => ids(applicableFields(states)).filter((id) => id in states);
    const shelters = { state: "value", value: "masjid al ikhlas", origin: "quote", quote: "ke masjid" } as const;
    const roadPassable = { state: "value", value: "cutOff", origin: "quote", quote: "jalan putus" } as const;
    expect(shown({ shelters, roadPassable })).toEqual(["shelters", "roadPassable"]);
    const unknown = { state: "confirmedUnknown", origin: "quote", quote: "tidak tahu" } as const;
    expect(shown({ displacedPeople: unknown, shelters })).toEqual(["displacedPeople", "shelters"]);
    expect(shown({ displacedPeople: none, shelters })).toEqual(["displacedPeople"]);
    // Not known is nothing told.
    expect(shown({ shelters: { state: "notYetKnown" } })).toEqual([]);
  });
});

describe("completeness", () => {
  const flood = { hazardType: tapped("flood") } as const;

  test("the reporter's fields count: value, none and confirmed unknown; not yet known, not asked and BPBD's do not", () => {
    const asked = reporterFields(flood).map((field) => field.id);
    expect(asked).toEqual([
      "place",
      "neighbourhood",
      "hazardType",
      "hazardSubtype",
      "chronology",
      "eventTime",
      "victims",
      "urgentNeeds",
    ]);
    expect(completePercent(flood)).toBe(13);
    expect(completePercent({ ...flood, dead: none, housesHeavy: count(2) })).toBe(13);
    expect(
      completePercent({
        ...flood,
        victims: none,
        urgentNeeds: { state: "confirmedUnknown", origin: "tappedOption" },
        eventTime: { state: "notYetKnown" },
      }),
    ).toBe(38);
  });

  test("an empty draft is 0 percent and rounding is to the nearest whole", () => {
    expect(completePercent({})).toBe(0);
    expect(reporterFields({})).toHaveLength(8);
    expect(completePercent({ victims: none, urgentNeeds: none, place: tapped("x") })).toBe(38);
  });

  test("a Ya opens rescue; an answer told in words stays whatever the Ya", () => {
    const has = (states: Record<string, unknown>, id: string) =>
      applicableFields(states as never).some((field) => field.id === id);
    const landslide = { hazardType: tapped("landslide") };
    expect(has(landslide, "medicalHelp")).toBe(false);
    expect(has({ ...landslide, victims: none }, "medicalHelp")).toBe(false);
    expect(has({ ...landslide, victims: tapped("yes") }, "medicalHelp")).toBe(true);
    expect(has({ ...landslide, victims: tapped("yes") }, "trapped")).toBe(true);
    expect(
      has({ ...landslide, medicalHelp: { state: "confirmedUnknown", origin: "tappedOption" } }, "medicalHelp"),
    ).toBe(true);
    expect(has({ hazardType: tapped("drought"), victims: tapped("yes") }, "trapped")).toBe(false);
    // Waves strand people as a flood does.
    expect(has({ hazardType: tapped("tidalWaveAbrasion"), trapped: tapped("seen") }, "trapped")).toBe(true);
  });

  test("a parent above 0 adds its follow-up to the count", () => {
    const withInjured = { ...flood, injured: count(2) };
    expect(applicableFields(withInjured).length).toBe(applicableFields(flood).length + 1);
  });

  test("before a type is chosen a value told in words may be kept for any field", () => {
    expect(keepableFields({})).toBe(FIELDS);
    expect(keepableFields({ hazardType: tapped("flood") })).toEqual(fieldsForHazard("flood"));
  });
});
