import type { HazardTypeId } from "../hazards";
import {
  ASH_THICKNESS,
  BURNT_AREA,
  type ChoiceOption,
  CLEAN_WATER,
  CRATER_DISTANCE,
  CURRENT_STATE,
  DISRUPTED_SERVICES,
  FARMLAND,
  ISOLATED_AREAS,
  MEDICAL_HELP,
  MOVED_BEFORE,
  OFFICERS_ON_SITE,
  ROAD_PASSABLE,
  SEA_WATER_HEIGHT,
  SHAKING_FELT,
  SHORELINE_LOSS,
  SITE_ACCESS,
  THREATENED_RESIDENTS,
  TRAPPED,
  URGENT_NEEDS,
  VICTIMS,
  VULNERABLE_GROUPS,
  WATER_DEPTH,
  WIND_DAMAGE_SPREAD,
} from "./options";

// Groups in the order the reporter is asked. Labels and prompts live under group.<id>.
export const GROUP_IDS = [
  "event",
  "victims",
  // K94, K98: rescue and medical help; K95, K96, K102, K103: how it stands now. Asked one by one.
  "rescue",
  "situation",
  "affected",
  "displacement",
  "houses",
  "vulnerable",
  "facilities",
  "services",
  "specific",
  "needs",
] as const;
export type GroupId = (typeof GROUP_IDS)[number];

type CountUnit = "people" | "families" | "houses" | "units" | "points";

type Scope = {
  readonly id: string;
  readonly group: GroupId;
  readonly required?: true;
  // BPBD's to fill: never asked of the reporter, kept when the reporter's own words tell it.
  readonly byDesk?: true;
  // Asked only when this field holds a count above 0, or a Ya.
  readonly parent?: string;
  // Once answered it stays, parent or not: an emergency asks it after "Ada korban? Ya", with no field.
  readonly keptOnceAnswered?: true;
  readonly onlyFor?: readonly HazardTypeId[];
  readonly exceptFor?: readonly HazardTypeId[];
};

export type FieldDefinition =
  | (Scope & { readonly kind: "place" | "neighbourhood" | "hazardType" | "hazardSubtype" | "eventTime" })
  | (Scope & { readonly kind: "chronology"; readonly noteMaxLength: number; readonly maxLength: number })
  | (Scope & { readonly kind: "count"; readonly unit: CountUnit; readonly max: number })
  | (Scope & { readonly kind: "text"; readonly maxLength: number })
  | (Scope & { readonly kind: "choice"; readonly unit?: "cm" | "ha" | "km"; readonly options: readonly ChoiceOption[] })
  | (Scope & { readonly kind: "multiChoice"; readonly options: readonly ChoiceOption[] });

const NOT_FOR_DROUGHT: readonly HazardTypeId[] = ["drought"];
const NO_ROADS: readonly HazardTypeId[] = ["forestFire", "drought", "buildingFire"];

// The binding field table, in the order fields are asked. Labels, definitions and questions
// live in the copy catalogue under field.<id>.
export const FIELDS = [
  { id: "place", group: "event", kind: "place", required: true },
  { id: "neighbourhood", group: "event", kind: "neighbourhood" },
  { id: "hazardType", group: "event", kind: "hazardType", required: true },
  { id: "hazardSubtype", group: "event", kind: "hazardSubtype", required: true },
  { id: "chronology", group: "event", kind: "chronology", required: true, noteMaxLength: 300, maxLength: 500 },
  { id: "eventTime", group: "event", kind: "eventTime", required: true },
  { id: "victims", group: "victims", kind: "choice", options: VICTIMS },
  { id: "dead", group: "victims", kind: "count", unit: "people", max: 100_000, byDesk: true },
  { id: "missing", group: "victims", kind: "count", unit: "people", max: 100_000, byDesk: true },
  { id: "injured", group: "victims", kind: "count", unit: "people", max: 1_000_000, byDesk: true },
  {
    id: "injuredInpatient",
    group: "victims",
    kind: "count",
    unit: "people",
    max: 1_000_000,
    parent: "injured",
    byDesk: true,
  },
  {
    id: "trapped",
    group: "rescue",
    kind: "choice",
    options: TRAPPED,
    parent: "victims",
    keptOnceAnswered: true,
    exceptFor: ["drought", "tidalWaveAbrasion"],
  },
  {
    id: "medicalHelp",
    group: "rescue",
    kind: "choice",
    options: MEDICAL_HELP,
    parent: "victims",
    keptOnceAnswered: true,
  },
  { id: "currentState", group: "situation", kind: "choice", options: CURRENT_STATE, byDesk: true },
  {
    id: "siteAccess",
    group: "situation",
    kind: "choice",
    options: SITE_ACCESS,
    exceptFor: NOT_FOR_DROUGHT,
    byDesk: true,
  },
  {
    id: "threatenedResidents",
    group: "situation",
    kind: "choice",
    options: THREATENED_RESIDENTS,
    onlyFor: ["landslide", "flood", "volcanicEruption", "forestFire", "tsunami", "extremeWeather"],
    byDesk: true,
  },
  {
    id: "movedBeforeDanger",
    group: "situation",
    kind: "choice",
    options: MOVED_BEFORE,
    onlyFor: ["volcanicEruption", "flood", "tsunami", "extremeWeather", "forestFire"],
    byDesk: true,
  },
  {
    id: "isolatedAreas",
    group: "situation",
    kind: "choice",
    options: ISOLATED_AREAS,
    onlyFor: ["flood", "landslide", "earthquake", "volcanicEruption", "tsunami", "extremeWeather", "tidalWaveAbrasion"],
    byDesk: true,
  },
  { id: "affectedFamilies", group: "affected", kind: "count", unit: "families", max: 5_000_000, byDesk: true },
  { id: "affectedPeople", group: "affected", kind: "count", unit: "people", max: 20_000_000, byDesk: true },
  { id: "displacedPeople", group: "displacement", kind: "count", unit: "people", max: 5_000_000, byDesk: true },
  { id: "displacedFamilies", group: "displacement", kind: "count", unit: "families", max: 2_000_000, byDesk: true },
  { id: "shelters", group: "displacement", kind: "text", maxLength: 300, parent: "displacedPeople", byDesk: true },
  {
    id: "housesHeavy",
    group: "houses",
    kind: "count",
    unit: "houses",
    max: 2_000_000,
    exceptFor: NOT_FOR_DROUGHT,
    byDesk: true,
  },
  {
    id: "housesModerate",
    group: "houses",
    kind: "count",
    unit: "houses",
    max: 2_000_000,
    exceptFor: NOT_FOR_DROUGHT,
    byDesk: true,
  },
  {
    id: "housesLight",
    group: "houses",
    kind: "count",
    unit: "houses",
    max: 2_000_000,
    exceptFor: NOT_FOR_DROUGHT,
    byDesk: true,
  },
  {
    id: "housesFlooded",
    group: "houses",
    kind: "count",
    unit: "houses",
    max: 5_000_000,
    onlyFor: ["flood", "tsunami", "tidalWaveAbrasion"],
    byDesk: true,
  },
  { id: "vulnerableGroups", group: "vulnerable", kind: "multiChoice", options: VULNERABLE_GROUPS, byDesk: true },
  {
    id: "schools",
    group: "facilities",
    kind: "count",
    unit: "units",
    max: 100_000,
    exceptFor: NOT_FOR_DROUGHT,
    byDesk: true,
  },
  {
    id: "healthFacilities",
    group: "facilities",
    kind: "count",
    unit: "units",
    max: 100_000,
    exceptFor: NOT_FOR_DROUGHT,
    byDesk: true,
  },
  {
    id: "worshipPlaces",
    group: "facilities",
    kind: "count",
    unit: "units",
    max: 100_000,
    exceptFor: NOT_FOR_DROUGHT,
    byDesk: true,
  },
  { id: "roads", group: "facilities", kind: "count", unit: "points", max: 100_000, exceptFor: NO_ROADS, byDesk: true },
  { id: "schoolNames", group: "facilities", kind: "text", maxLength: 300, parent: "schools", byDesk: true },
  {
    id: "healthFacilityNames",
    group: "facilities",
    kind: "text",
    maxLength: 300,
    parent: "healthFacilities",
    byDesk: true,
  },
  { id: "worshipPlaceNames", group: "facilities", kind: "text", maxLength: 300, parent: "worshipPlaces", byDesk: true },
  { id: "roadNames", group: "facilities", kind: "text", maxLength: 300, parent: "roads", byDesk: true },
  {
    id: "roadPassable",
    group: "facilities",
    kind: "choice",
    options: ROAD_PASSABLE,
    parent: "roads",
    byDesk: true,
  },
  { id: "disruptedServices", group: "services", kind: "multiChoice", options: DISRUPTED_SERVICES, byDesk: true },
  {
    id: "waterDepth",
    group: "specific",
    kind: "choice",
    unit: "cm",
    options: WATER_DEPTH,
    onlyFor: ["flood"],
    byDesk: true,
  },
  {
    id: "burntArea",
    group: "specific",
    kind: "choice",
    unit: "ha",
    options: BURNT_AREA,
    onlyFor: ["forestFire"],
    byDesk: true,
  },
  {
    id: "shakingFelt",
    group: "specific",
    kind: "choice",
    options: SHAKING_FELT,
    onlyFor: ["earthquake"],
    byDesk: true,
  },
  {
    id: "ashThickness",
    group: "specific",
    kind: "choice",
    options: ASH_THICKNESS,
    onlyFor: ["volcanicEruption"],
    byDesk: true,
  },
  {
    id: "seaWaterHeight",
    group: "specific",
    kind: "choice",
    options: SEA_WATER_HEIGHT,
    onlyFor: ["tsunami"],
    byDesk: true,
  },
  { id: "cleanWater", group: "specific", kind: "choice", options: CLEAN_WATER, onlyFor: ["drought"], byDesk: true },
  {
    id: "windDamageSpread",
    group: "specific",
    kind: "choice",
    options: WIND_DAMAGE_SPREAD,
    onlyFor: ["extremeWeather"],
    byDesk: true,
  },
  {
    id: "shorelineLoss",
    group: "specific",
    kind: "choice",
    options: SHORELINE_LOSS,
    onlyFor: ["tidalWaveAbrasion"],
    byDesk: true,
  },
  {
    id: "farmland",
    group: "specific",
    kind: "choice",
    unit: "ha",
    options: FARMLAND,
    onlyFor: ["flood", "landslide", "drought", "volcanicEruption", "extremeWeather", "tsunami", "tidalWaveAbrasion"],
    byDesk: true,
  },
  {
    id: "craterDistance",
    group: "specific",
    kind: "choice",
    unit: "km",
    options: CRATER_DISTANCE,
    onlyFor: ["volcanicEruption"],
    byDesk: true,
  },
  { id: "urgentNeeds", group: "needs", kind: "multiChoice", options: URGENT_NEEDS },
  { id: "officersOnSite", group: "needs", kind: "choice", options: OFFICERS_ON_SITE, byDesk: true },
] as const satisfies readonly FieldDefinition[];

export type FieldId = (typeof FIELDS)[number]["id"];

const BY_ID: ReadonlyMap<string, FieldDefinition> = new Map(FIELDS.map((field) => [field.id, field]));

export function isFieldId(value: unknown): value is FieldId {
  return BY_ID.has(value as string);
}

export function fieldById(id: FieldId): FieldDefinition {
  return BY_ID.get(id) as FieldDefinition;
}
