import type { FacilityFile, FacilityKind } from "./facilities";
import { FACILITY_KINDS } from "./facilities";
import { distanceKm, type Point } from "./geo";

export type NearFacility = {
  readonly kind: FacilityKind;
  readonly name: string;
  readonly phone: string;
  // Straight-line distance, to one decimal.
  readonly km: number;
  // Where it is, for a directions link: a public place, never the reporter's.
  readonly lat: number;
  readonly lon: number;
};

// Two of each kind at most, each within 30 km, nearest first; the kinds in upstream's order.
export const NEAR = { perKind: 2, maxKm: 30 } as const;

// Stryker disable next-line EqualityOperator: a place exactly 30 km away is not writable in floats
const within = (km: number) => km <= NEAR.maxKm;

// One number written with its 0 or its country's code; one name in any case and with any marks.
const plainPhone = (phone: string) => phone.replace(/^0/, "+62");
const plainName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

// The map often holds one hospital twice, a point and its building: the same number, or the same name a short walk
// apart under another number.
const isSame = (a: NearFacility, b: NearFacility) =>
  plainPhone(a.phone) === plainPhone(b.phone) ||
  // Stryker disable next-line EqualityOperator: two places exactly 1 km apart are not writable in floats
  (plainName(a.name) === plainName(b.name) && distanceKm(a, b) < 1);

export function nearestFacilities(file: FacilityFile, from: Point): readonly NearFacility[] {
  const near = file.fasilitas
    .map(([kind, lat, lon, name, phone]) => ({ kind, name, phone, lat, lon, km: distanceKm(from, { lat, lon }) }))
    // One the map gives no name would only take the room of its twin that has one.
    .filter((one) => within(one.km) && one.name !== "")
    .sort((a, b) => a.km - b.km);
  return FACILITY_KINDS.flatMap((kind) =>
    near
      .filter((one) => one.kind === kind)
      .filter((one, index, all) => !all.slice(0, index).some((nearer) => isSame(nearer, one)))
      .slice(0, NEAR.perKind)
      .map((one) => ({ ...one, km: Math.round(one.km * 10) / 10 })),
  );
}
