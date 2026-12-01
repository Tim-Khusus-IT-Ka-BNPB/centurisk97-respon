import { join } from "node:path";
import { type AsnResponse, type CityResponse, open, validate } from "maxmind";
import type { Logger } from "../log";
import { areaOf, networkOf } from "../whereabouts";

export type Whereabouts = (address: string) => { readonly area: string | null; readonly network: string | null };

// The files the image downloads into GEOIP_DIR (scripts/geoip.ts). With no folder named, or files that
// will not open, nothing is read and the desk shows no place.
export async function openWhereabouts(dir: string | undefined, log: Logger): Promise<Whereabouts | null> {
  if (dir === undefined || dir === "") return null;
  try {
    const [city, asn] = await Promise.all([
      open<CityResponse>(join(dir, "dbip-city-lite.mmdb")),
      open<AsnResponse>(join(dir, "dbip-asn-lite.mmdb")),
    ]);
    return (address) =>
      validate(address)
        ? { area: areaOf(city.get(address)), network: networkOf(asn.get(address)) }
        : { area: null, network: null };
  } catch {
    log.warn({ event: "geoip.unavailable" });
    return null;
  }
}
