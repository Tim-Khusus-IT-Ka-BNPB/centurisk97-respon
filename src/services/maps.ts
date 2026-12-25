import { activeSnapshot, areaOf, regencyShapes, shapesIn, villageShape } from "../adapters/postgres/places";
import { referenceFile } from "../adapters/postgres/reports";
import type { Nation } from "../contract/outlook";
import { isFinal } from "../domain/draftStates";
import { localDate } from "../domain/eventTime";
import { checkForecastFile, type RegencyWarning } from "../domain/forecast";
import { besideMarks, nationMarks, nationSvg } from "../domain/nationMap";
import { regencySvg, villageBox, villageSvg } from "../domain/regencyMap";
import { warningsAhead } from "../domain/warnings";
import type { Principal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { type Owned, ownedDraft } from "./turn";

// The same for everyone, and never long behind the list beside it (publicFeed.ts).
const NATION_SECONDS = 30;
// A regency's land changes with the place data alone, whose number is in its key.
const LAND_SECONDS = 30 * 24 * 3600;
// The land around a village: a disaster brings many reports from the same few in a short time.
const VILLAGE_SECONDS = 600;

const countAt = (warnings: readonly RegencyWarning[], level: number) =>
  warnings.filter((one) => one.level === level).length;

// The outlook over the whole country, today and the days ahead: its figures, and the land at Siaga and Awas as a
// picture. Null when the file is missing, breaks its contract or is too old.
export const nationOutlook = (bindings: ServiceBindings) =>
  bindings.edge.keep("nation", NATION_SECONDS, async () => {
    const file = checkForecastFile(await referenceFile(bindings.db, "forecast"));
    const nowMs = bindings.clock.now();
    const warnings = file && warningsAhead(file, nowMs);
    if (file === null || warnings === null) return null;
    const marks = nationMarks(warnings);
    const nation: Nation = {
      madeAt: file.dibuat,
      version: `${file.dibuat} ${localDate(nowMs, "WIB")}`,
      counts: { awas: countAt(warnings, 3), siaga: countAt(warnings, 2), waspada: countAt(warnings, 1) },
      marks,
      also: besideMarks(warnings, marks),
    };
    return { nation, svg: nationSvg(warnings) };
  });

// One regency's land takes up to a second to draw. Many asked for at once are drawn one after another, and whatever
// else the server was asked meanwhile is answered between two of them.
let drawing: Promise<unknown> = Promise.resolve();
function inTurn<T>(draw: () => Promise<T>): Promise<T> {
  const next = drawing.then(() => new Promise((resolve) => setImmediate(resolve))).then(draw);
  drawing = next.catch(() => undefined);
  return next;
}

// A regency's land, or null for a code the place data has not. Only a regency there is takes room among what is kept.
export async function regencyMap(bindings: ServiceBindings, code: string): Promise<string | null> {
  const snapshot = await activeSnapshot(bindings.db);
  if (snapshot === null || (await areaOf(bindings.db, snapshot.id, "regency", code)) === null) return null;
  return bindings.regencies.keep(`${snapshot.id} ${code}`, LAND_SECONDS, () =>
    inTurn(async () => {
      const villages = await regencyShapes(bindings.db, snapshot.id, code);
      return villages.length === 0 ? null : regencySvg(villages);
    }),
  );
}

// The land around one village, or null for a code with no outline.
async function villageMap(bindings: ServiceBindings, code: string): Promise<string | null> {
  const snapshot = await activeSnapshot(bindings.db);
  if (snapshot === null) return null;
  return bindings.lands.keep(`${snapshot.id} ${code}`, VILLAGE_SECONDS, async () => {
    const village = await villageShape(bindings.db, snapshot.id, code);
    return village && villageSvg(village, await shapesIn(bindings.db, snapshot.id, villageBox(village)));
  });
}

// The land around the village an open draft names, for whom the draft itself is shown to; none while it names none.
export async function draftLand(
  bindings: ServiceBindings,
  principal: Principal,
  draftId: string,
): Promise<Exclude<Owned, { kind: "owned" }> | { readonly kind: "land"; readonly svg: string }> {
  const owned = await ownedDraft(bindings, principal, draftId);
  if (owned.kind !== "owned") return owned;
  const { state, villageCode } = owned.draft;
  const svg = isFinal(state) || villageCode === null ? null : await villageMap(bindings, villageCode);
  return svg === null ? { kind: "notFound" } : { kind: "land", svg };
}
