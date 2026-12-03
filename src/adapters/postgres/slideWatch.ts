import type { Signal } from "../../domain/backing";
import type { StaffScope } from "../../domain/deskRights";
import type { Point } from "../../domain/geo";
import { type Database, empty, type Query, rows, sql } from "../../platform/database";
import { signalsAround } from "./signals";

// What the "Rawan longsor" list is made of, for the regencies an account may read.

const inScope = (code: Query, scope: StaffScope): Query => {
  if (scope.level === "national") return empty;
  return scope.level === "regency" ? sql` and ${code} = ${scope.code}` : sql` and left(${code}, 2) = ${scope.code}`;
};

// Each regency's flood level, where it is above Aman: of the newest day there is, since a new day's levels come
// hours after its midnight. None from a day that began before `since`.
export async function floodLevels(
  db: Database,
  scope: StaffScope,
  since: Date,
  now: Date,
): Promise<Map<string, number>> {
  const found = await rows<{ code: string; level: number }>(
    db,
    sql`select a.code, max((s.value ->> 'level')::int) as level
      from signal s, jsonb_array_elements_text(s.areas) a(code)
      where s.kind = 'floodLevel' and s.starts_at > ${since} and s.starts_at = (
        select max(n.starts_at) from signal n where n.kind = 'floodLevel' and n.starts_at <= ${now})${inScope(sql`a.code`, scope)}
      group by a.code`,
  );
  return new Map(found.map(({ code, level }) => [code, level]));
}

// When each regency's newest flood that an officer took up was sent.
export async function floodsTaken(db: Database, scope: StaffScope, since: Date): Promise<Map<string, number>> {
  const found = await rows<{ code: string; at: string }>(
    db,
    sql`select r.regency_code as code, max(r.sent_at) as at from report r join ticket t on t.report_id = r.id
      where r.hazard_type = 'flood' and r.sent_at > ${since} and not t.doubted
        and t.status in ('forwarded', 'in_handling', 'closed')${inScope(sql`r.regency_code`, scope)}
      group by r.regency_code`,
  );
  return new Map(found.map(({ code, at }) => [code, Date.parse(at)]));
}

// Quakes of the last days strong enough to be felt hard somewhere.
export async function strongQuakes(db: Database, since: Date, now: Date, magnitude: number): Promise<Signal[]> {
  const found = await signalsAround(db, ["quake"], since, now, "");
  return found.filter((quake) => Number(quake.value.magnitude) >= magnitude);
}

// Each regency's middle: the mean of its villages' centres.
export async function regencyCentres(db: Database, scope: StaffScope): Promise<Map<string, Point>> {
  const found = await rows<{ code: string; lat: number; lon: number }>(
    db,
    sql`select left(s.code, 5) as code, avg(s.centre_lat) as lat, avg(s.centre_lon) as lon
      from place_village_shape s join place_snapshot p on p.id = s.snapshot_id and p.active
      where true${inScope(sql`left(s.code, 5)`, scope)} group by 1`,
  );
  return new Map(found.map(({ code, lat, lon }) => [code, { lat, lon }]));
}

export async function regencyNames(
  db: Database,
  codes: readonly string[],
): Promise<Map<string, { readonly name: string; readonly province: string }>> {
  const found = await rows<{ code: string; name: string; province_name: string }>(
    db,
    sql`select r.code, r.name, r.province_name from place_regency r join place_snapshot p on p.id = r.snapshot_id and p.active
      where r.code in (select jsonb_array_elements_text(${[...codes]}::jsonb))`,
  );
  return new Map(found.map(({ code, name, province_name }) => [code, { name, province: province_name }]));
}
