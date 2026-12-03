// How strongly a quake was felt at a place, on the MMI scale, by its strength, depth and distance: the
// formula of Allen, Wald and Worden (2012) for shallow quakes in active regions.

const NEAR_KM = 30;
// BMKG's usual depth where none is told.
const USUAL_DEPTH_KM = 10;

export function shakingAt(magnitude: number, depthKm: number | null, distanceKm: number): number {
  const away = Math.hypot(distanceKm, depthKm ?? USUAL_DEPTH_KM, 14);
  const far = Math.max(0, Math.log10(away / NEAR_KM));
  const above = magnitude - 6;
  return (
    12.27 +
    2.27 * above +
    0.1304 * above ** 2 -
    1.3 * Math.log10(away) -
    0.000707 * away +
    1.95 * far -
    0.577 * magnitude * Math.log10(away)
  );
}
