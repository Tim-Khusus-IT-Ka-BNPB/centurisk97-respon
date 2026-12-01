// Roughly where a client's address is, and on whose network: read on the server from DB-IP's free city
// and ASN files (CC BY 4.0, credited on the desk) and set on each request for the API to read, the way
// an edge in front would. An address is not a place: a mobile network may put a whole island on Jakarta.
export const AREA_HEADER = "x-client-area";
export const NETWORK_HEADER = "x-client-network";

type Named = { readonly names?: { readonly en?: string } };

export type CityRecord = {
  readonly city?: Named;
  readonly subdivisions?: readonly Named[];
  readonly country?: Named & { readonly iso_code?: string };
};

export type AsnRecord = { readonly autonomous_system_organization?: string };

const english = (place: Named | undefined) => place?.names?.en ?? null;

// "Bandung, West Java"; the country only when it is not Indonesia; null when the file knows nothing.
export function areaOf(found: CityRecord | null): string | null {
  if (found === null) return null;
  const country = found.country?.iso_code === "ID" ? null : english(found.country);
  const parts = [english(found.city), english(found.subdivisions?.[0]), country].filter(
    (part): part is string => part !== null,
  );
  return parts.length === 0 ? null : [...new Set(parts)].join(", ");
}

export const networkOf = (found: AsnRecord | null) => found?.autonomous_system_organization ?? null;

// Reads an address; null where the server has no files to read it with.
export type Whereabouts = (address: string) => { readonly area: string | null; readonly network: string | null };

// The request's reading of where its x-client-address is, set here and never taken from the client.
export function withWhereabouts(headers: Headers, whereabouts: Whereabouts | null): void {
  headers.delete(AREA_HEADER);
  headers.delete(NETWORK_HEADER);
  const seen = whereabouts?.(headers.get("x-client-address") ?? "");
  if (seen?.area) headers.set(AREA_HEADER, toHeader(seen.area));
  if (seen?.network) headers.set(NETWORK_HEADER, toHeader(seen.network));
}

// Header values are bytes, and a place name may not be.
export const toHeader = (text: string) => encodeURIComponent(text);

// The longest a place or network is kept.
const KEPT = 120;

export function fromHeader(value: string | undefined): string | null {
  if (value === undefined || value === "") return null;
  try {
    return decodeURIComponent(value).slice(0, KEPT);
  } catch {
    return null;
  }
}
