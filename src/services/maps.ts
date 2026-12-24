import { activeSnapshot, areaOf, regencyShapes, shapesIn, villageShape } from "../adapters/postgres/places";
import { referenceFile } from "../adapters/postgres/reports";
import type { Nation } from "../contract/outlook";
import { checkForecastFile, type RegencyWarning, warningsOf } from "../domain/forecast";
import { nationMarks, nationSvg } from "../domain/nationMap";
import { regencySvg, villageBox, villageSvg } from "../domain/regencyMap";
import type { ServiceBindings } from "./bindings";

// The same for everyone, and new a few times a day at most.
const NATION_SECONDS = 300;
// A regency's land changes with the place data alone, and drawing it takes a moment.
const LAND_SECONDS = 3600;

const countAt = (warnings: readonly RegencyWarning[], level: number) =>
  warnings.filter((one) => one.level === level).length;

// The three-day outlook over the whole country: its figures, and the land at Siaga and Awas as a picture. Null when
// the file is missing or breaks its contract.
export const nationOutlook = (bindings: ServiceBindings) =>
  bindings.edge.keep("nation", NATION_SECONDS, async () => {
    const file = checkForecastFile(await referenceFile(bindings.db, "forecast"));
    if (file === null) return null;
    const warnings = warningsOf(file);
    const nation: Nation = {
      madeAt: file.dibuat,
      counts: { awas: countAt(warnings, 3), siaga: countAt(warnings, 2), waspada: countAt(warnings, 1) },
      marks: nationMarks(warnings),
    };
    return { nation, svg: nationSvg(warnings) };
  });

// A regency's land, or null for a code the place data has not. Only a regency there is takes room among what is kept.
export async function regencyMap(bindings: ServiceBindings, code: string): Promise<string | null> {
  const snapshot = await activeSnapshot(bindings.db);
  if (snapshot === null || (await areaOf(bindings.db, snapshot.id, "regency", code)) === null) return null;
  return bindings.edge.keep(`land ${snapshot.id} ${code}`, LAND_SECONDS, async () => {
    const villages = await regencyShapes(bindings.db, snapshot.id, code);
    return villages.length === 0 ? null : regencySvg(villages);
  });
}

// The land around one village, or null for a code with no outline. Drawn for each who asks: there are too many
// villages to keep.
export async function villageMap(bindings: ServiceBindings, code: string): Promise<string | null> {
  const snapshot = await activeSnapshot(bindings.db);
  const village = snapshot && (await villageShape(bindings.db, snapshot.id, code));
  return village ? villageSvg(village, await shapesIn(bindings.db, snapshot.id, villageBox(village))) : null;
}
