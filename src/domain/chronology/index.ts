import type { HazardTypeId } from "../hazards";
import { DROUGHT, EARTHQUAKE, FOREST_FIRE } from "./dryAndFire";
import { BUILDING_FIRE, TSUNAMI, VOLCANIC_ERUPTION } from "./seaVolcanoBuilding";
import type { ChronologyStep } from "./step";
import { EXTREME_WEATHER, FLOOD, LANDSLIDE, TIDAL_WAVE_ABRASION } from "./waterAndWeather";

export type { ChronologyOption, ChronologyStep } from "./step";
export { isExclusive } from "./step";

// The legacy type "other" has no guided steps: its chronology is typed freely.
const STEPS: Readonly<Record<HazardTypeId, readonly ChronologyStep[]>> = {
  flood: FLOOD,
  landslide: LANDSLIDE,
  tidalWaveAbrasion: TIDAL_WAVE_ABRASION,
  extremeWeather: EXTREME_WEATHER,
  drought: DROUGHT,
  forestFire: FOREST_FIRE,
  earthquake: EARTHQUAKE,
  tsunami: TSUNAMI,
  volcanicEruption: VOLCANIC_ERUPTION,
  buildingFire: BUILDING_FIRE,
  other: [],
};

export function chronologySteps(hazardType: HazardTypeId): readonly ChronologyStep[] {
  return STEPS[hazardType];
}

// The steps a reporter with no story of their own is asked, by index: how it happened, what it hit,
// and how it is now. The other steps stay for words that tell them and for the desk's reading.
const CORE: Readonly<Record<HazardTypeId, readonly number[]>> = {
  flood: [1, 2, 5],
  landslide: [2, 3, 4],
  tidalWaveAbrasion: [1, 3, 4],
  extremeWeather: [1, 3, 5],
  drought: [2, 3, 4],
  forestFire: [0, 3, 4],
  earthquake: [0, 3, 5],
  tsunami: [1, 2, 5],
  volcanicEruption: [1, 2, 5],
  buildingFire: [2, 3, 5],
  other: [],
};

export const coreSteps = (hazardType: HazardTypeId): readonly number[] => CORE[hazardType];

// The core step asked once this many steps hold an answer; null when none is left.
export function nextCoreStep(hazardType: HazardTypeId, answered: number): number | null {
  return CORE[hazardType].find((index) => index >= answered) ?? null;
}
