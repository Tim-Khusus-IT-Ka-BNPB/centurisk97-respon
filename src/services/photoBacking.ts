import type { PhotoRecord } from "../adapters/postgres/photos";
import { outlinesAround, villageCentre } from "../adapters/postgres/places";
import { photoBacks } from "../domain/doubt";
import type { FieldStates, PlaceValue } from "../domain/fieldState";
import { insideRings, type Point } from "../domain/geo";
import type { ServiceBindings } from "./bindings";

// A photo taken inside the village the report names, as its outline has it.
async function insideVillage(bindings: Pick<ServiceBindings, "db">, place: PlaceValue, point: Point): Promise<boolean> {
  const outlines = await outlinesAround(bindings.db, place.snapshotId, point);
  return outlines.some((outline) => outline.code === place.villageCode && insideRings(point, outline.rings));
}

// Whether any of these photos backs a report up: fresh, and at its place.
export async function photosBack(
  bindings: Pick<ServiceBindings, "db">,
  photos: readonly PhotoRecord[],
  states: FieldStates,
  sentMs: number,
): Promise<boolean> {
  const place = (states.place as { readonly value: PlaceValue }).value;
  const centre = place.point ?? (await villageCentre(bindings.db, place.snapshotId, place.villageCode));
  const backing = await Promise.all(
    photos.map(async (photo) =>
      photoBacks(
        photo,
        { point: centre, sentMs },
        photo.point !== null && (await insideVillage(bindings, place, photo.point)),
      ),
    ),
  );
  return backing.includes(true);
}
