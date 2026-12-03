import { villageCentre } from "../adapters/postgres/places";
import { signalsAround } from "../adapters/postgres/signals";
import type { PlaceValue } from "../domain/fieldState";
import { chosenHazardType } from "../domain/fields/applicable";
import { distanceKm, type Point } from "../domain/geo";
import { quakesToPick } from "../domain/quakeTie";
import { DAY_MS } from "../domain/time";
import type { QuakePick } from "../domain/turn/content";
import type { TurnDraft } from "../domain/turn/engine";
import type { ServiceBindings } from "./bindings";

// The quakes that could be felt at the report's place in the last day, the newest first; null for none.
async function offersFor(
  bindings: Pick<ServiceBindings, "db" | "clock">,
  place: PlaceValue,
): Promise<QuakePick | null> {
  const nowMs = bindings.clock.now();
  const point = place.point ?? (await villageCentre(bindings.db, place.snapshotId, place.villageCode));
  if (point === null) return null;
  const quakes = await signalsAround(
    bindings.db,
    ["quake"],
    new Date(nowMs - DAY_MS),
    new Date(nowMs),
    place.villageCode.slice(0, 5),
  );
  const offers = quakesToPick(quakes, { point }, nowMs).map((quake) => ({
    quake,
    km: distanceKm(quake.point as Point, point),
  }));
  return offers.length === 0 ? null : { offers, answer: null };
}

// On the turn that says it was an earthquake, once per draft. An emergency and news are not asked.
export async function withQuakes(
  bindings: Pick<ServiceBindings, "db" | "clock">,
  after: TurnDraft,
): Promise<TurnDraft> {
  const { content } = after;
  if (content.quakes !== undefined || content.emergency || content.followUp) return after;
  if (chosenHazardType(content.states) !== "earthquake" || content.states.place?.state !== "value") return after;
  return {
    ...after,
    content: { ...content, quakes: await offersFor(bindings, content.states.place.value as PlaceValue) },
  };
}
