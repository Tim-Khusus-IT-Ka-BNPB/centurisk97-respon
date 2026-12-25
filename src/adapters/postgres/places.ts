import type { PlaceValue } from "../../domain/fieldState";
import type { Centre, Outline, Point, Ring } from "../../domain/geo";
import type { AreaLevel } from "../../domain/placeSearch";
import type { PlaceWord } from "../../domain/placeSuggest";
import type { Box as LandBox, VillageShape } from "../../domain/regencyMap";
import { type Database, empty, joined, type Query, row, rows, sql } from "../../platform/database";

type VillageRow = {
  snapshot_id: number;
  code: string;
  name: string;
  district_name: string;
  regency_name: string;
  province_name: string;
};

// A village of the active snapshot, as a place picked by search, or null when it is not there.
export async function activeVillage(db: Database, code: string): Promise<PlaceValue | null> {
  const found = await row<VillageRow>(
    db,
    sql`select v.snapshot_id, v.code, v.name, v.district_name, v.regency_name, v.province_name
      from place_village v join place_snapshot s on s.id = v.snapshot_id and s.active
      where v.code = ${code}`,
  );
  if (!found) return null;
  return {
    villageCode: found.code,
    precision: "villageLevel",
    snapshotId: found.snapshot_id,
    villageName: found.name,
    districtName: found.district_name,
    regencyName: found.regency_name,
    provinceName: found.province_name,
  };
}

// A regency of the active snapshot by its names, or null when it is not there.
export async function activeRegency(
  db: Database,
  code: string,
): Promise<Pick<PlaceValue, "regencyName" | "provinceName"> | null> {
  const found = await row<{ name: string; province_name: string }>(
    db,
    sql`select r.name, r.province_name from place_regency r
      join place_snapshot s on s.id = r.snapshot_id and s.active where r.code = ${code}`,
  );
  return found && { regencyName: found.name, provinceName: found.province_name };
}

// Names of villages of one snapshot by code, in the shape of a place picked by search.
export async function villagesOf(
  db: Database,
  snapshotId: number,
  codes: readonly string[],
): Promise<Map<string, PlaceValue>> {
  const list = codes.slice(1).reduce((fragment, code) => sql`${fragment}, ${code}`, sql`${codes[0]}`);
  const found = await rows<VillageRow>(
    db,
    sql`select snapshot_id, code, name, district_name, regency_name, province_name from place_village
      where snapshot_id = ${snapshotId} and code in (${list})`,
  );
  return new Map(
    found.map((one) => [
      one.code,
      {
        villageCode: one.code,
        precision: "villageLevel",
        snapshotId: one.snapshot_id,
        villageName: one.name,
        districtName: one.district_name,
        regencyName: one.regency_name,
        provinceName: one.province_name,
      },
    ]),
  );
}

// Outlines are found through the centre index: a village whose centre lies further than this
// from the point in latitude is not tested. No village outline upstream is that tall.
const OUTLINE_WINDOW_DEG = 1;

// Outlines whose box holds the point.
export async function outlinesAround(db: Database, snapshotId: number, point: Point): Promise<Outline[]> {
  const found = await rows<{ code: string; rings: unknown }>(
    db,
    sql`select code, rings from place_village_shape
      where snapshot_id = ${snapshotId}
        and centre_lat between ${point.lat - OUTLINE_WINDOW_DEG} and ${point.lat + OUTLINE_WINDOW_DEG}
        and min_lat <= ${point.lat} and max_lat >= ${point.lat}
        and min_lon <= ${point.lon} and max_lon >= ${point.lon}`,
  );
  return found.map((one) => ({ code: one.code, rings: one.rings as Ring[] }));
}

// Village centres within a square of `windowDeg` around the point.
export async function centresAround(
  db: Database,
  snapshotId: number,
  point: Point,
  windowDeg: number,
): Promise<Centre[]> {
  const found = await rows<{ code: string; centre_lat: number; centre_lon: number }>(
    db,
    sql`select code, centre_lat, centre_lon from place_village_shape
      where snapshot_id = ${snapshotId}
        and centre_lat between ${point.lat - windowDeg} and ${point.lat + windowDeg}
        and centre_lon between ${point.lon - windowDeg} and ${point.lon + windowDeg}`,
  );
  return found.map((one) => ({ code: one.code, centre: { lat: one.centre_lat, lon: one.centre_lon } }));
}

// The centre of a village of the snapshot a place was picked from, or null with no outline.
export async function villageCentre(db: Database, snapshotId: number, code: string): Promise<Point | null> {
  const found = await row<{ centre_lat: number; centre_lon: number }>(
    db,
    sql`select centre_lat, centre_lon from place_village_shape where snapshot_id = ${snapshotId} and code = ${code}`,
  );
  return found ? { lat: found.centre_lat, lon: found.centre_lon } : null;
}

export type ActiveSnapshot = { readonly id: number; readonly dataDate: string };

export async function activeSnapshot(db: Database): Promise<ActiveSnapshot | null> {
  const found = await row<{ id: number; data_date: string }>(
    db,
    sql`select id, data_date from place_snapshot where active`,
  );
  return found ? { id: found.id, dataDate: found.data_date } : null;
}

export type PlaceHit = {
  readonly level: "regency" | "district" | "village";
  readonly code: string;
  readonly name: string;
  readonly districtName: string | null;
  readonly regencyName: string;
  readonly provinceName: string;
};

export type PlaceHits = { readonly items: readonly PlaceHit[]; readonly total: number };

type HitRow = {
  level: PlaceHit["level"];
  code: string;
  name: string;
  district_name: string | null;
  regency_name: string;
  province_name: string;
  total: number;
};

const hits = (rows: readonly HitRow[]): PlaceHits => ({
  items: rows.map((row) => ({
    level: row.level,
    code: row.code,
    name: row.name,
    districtName: row.district_name,
    regencyName: row.regency_name,
    provinceName: row.province_name,
  })),
  total: rows[0]?.total ?? 0,
});

// A word as LIKE finds it anywhere in a place's words, a "%", "_" or backslash in it meaning itself.
const inside = (word: string) => `%${word.replace(/[\\%_]/g, "\\$&")}%`;

// Every word must appear in the place's words by one of its patterns. LIKE, so the villages' trigram index
// finds them rather than every village being read.
function everyWord(patterns: readonly (readonly string[])[]): Query {
  return patterns.reduce(
    (fragment, any) => sql`${fragment} and search_text like any (array[${joined(any.map((one) => sql`${one}`))}])`,
    empty,
  );
}

// Every typed word as it was typed.
const asTyped = (words: readonly string[]) => everyWord(words.map((word) => [inside(word)]));

const startsWith = (text: Query, word: string) => sql`starts_with(${text}, ${word})`;

// A regency's words without the kind of regency in front, so "kota" alone does not rank first.
const REGENCY_NAME = sql`case
  when search_text like 'kota administrasi %' then substr(search_text, 19)
  when search_text like 'kota %' then substr(search_text, 6)
  when search_text like 'kabupaten %' then substr(search_text, 11)
  else search_text end`;

// Regencies first, then districts, then villages; within each, names that start with the first
// word come first. The total counts every match, not only the ones listed.
export async function searchCountry(
  db: Database,
  snapshotId: number,
  // Each word by its readings, any of which matches; and the province the places must be in.
  query: { readonly words: readonly (readonly string[])[]; readonly province: string | null },
  limit: number,
): Promise<PlaceHits> {
  const first = query.words[0]?.[0] ?? "";
  // Each word by one of its readings: a near spelling, or the full name a short one stands for. Once a word
  // has more than one, a reading with "_" stands for any one letter there.
  const near = query.words.some((readings) => readings.length > 1);
  const match = everyWord(
    query.words.map((readings) => readings.map((one) => (near && one.includes("_") ? `%${one}%` : inside(one)))),
  );
  const inProvince = query.province === null ? empty : sql` and province_name = ${query.province}`;
  const found = await rows<HitRow>(
    db,
    sql`
    with found as (
      select 'regency' as level, code, name, null as district_name, name as regency_name, province_name,
        case when ${startsWith(REGENCY_NAME, first)} then 0 else 1 end as rank
      from place_regency where snapshot_id = ${snapshotId} ${match}${inProvince}
      union all
      select 'district', code, name, null, regency_name, province_name,
        case when ${startsWith(sql`search_text`, first)} then 2 else 3 end
      from place_district where snapshot_id = ${snapshotId} ${match}${inProvince}
      union all
      select 'village', code, name, district_name, regency_name, province_name,
        case when ${startsWith(sql`search_text`, first)} then 4 else 5 end
      from place_village where snapshot_id = ${snapshotId} ${match}${inProvince}
    )
    select level, code, name, district_name, regency_name, province_name, count(*) over () as total
    from found order by rank, name, code limit ${limit}`,
  );
  return hits(found);
}

// A place's own name as its search text writes it, without the district or regency after it.
const OWN_NAME = sql`regexp_replace(lower(name), '[^a-z0-9]+', ' ', 'g')`;

// The words of every place's own name, with the highest level that bears each (3 a regency, 2 a
// district, 1 a village) and how many places do.
export async function placeWords(db: Database, snapshotId: number): Promise<PlaceWord[]> {
  const found = await rows<{ word: string; level: number; count: number }>(
    db,
    sql`with named as (
        select ${REGENCY_NAME} as words, 3 as level from place_regency where snapshot_id = ${snapshotId}
        union all select ${OWN_NAME}, 2 from place_district where snapshot_id = ${snapshotId}
        union all select ${OWN_NAME}, 1 from place_village where snapshot_id = ${snapshotId})
      select word, max(level)::int as level, count(*)::int as count
      from named, unnest(string_to_array(words, ' ')) as word
      where length(word) >= 4
      group by word`,
  );
  return found;
}

export type Area = {
  readonly level: AreaLevel;
  readonly code: string;
  readonly name: string;
  readonly regencyName: string;
  readonly provinceName: string;
};

export async function areaOf(db: Database, snapshotId: number, level: AreaLevel, code: string): Promise<Area | null> {
  const found = await row<{ name: string; regency_name: string; province_name: string }>(
    db,
    level === "regency"
      ? sql`select name, name as regency_name, province_name from place_regency
          where snapshot_id = ${snapshotId} and code = ${code}`
      : sql`select name, regency_name, province_name from place_district
          where snapshot_id = ${snapshotId} and code = ${code}`,
  );
  return found
    ? { level, code, name: found.name, regencyName: found.regency_name, provinceName: found.province_name }
    : null;
}

// The villages of a regency or district, filtered by the typed words, names that start with the
// first word first. With no words every village of the area is listed by name.
export async function searchArea(
  db: Database,
  snapshotId: number,
  area: Pick<Area, "level" | "code">,
  words: readonly string[],
  limit: number,
): Promise<PlaceHits> {
  const first = words[0] ?? "";
  const regencyCode = area.code.slice(0, 5);
  const inDistrict = area.level === "district" ? sql`and ${startsWith(sql`code`, `${area.code}.`)}` : empty;
  const found = await rows<HitRow>(
    db,
    sql`select 'village' as level, code, name, district_name, regency_name, province_name, count(*) over () as total
    from place_village
    where snapshot_id = ${snapshotId} and regency_code = ${regencyCode} ${inDistrict} ${asTyped(words)}
    order by case when ${startsWith(sql`search_text`, first)} then 0 else 1 end, name, code
    limit ${limit}`,
  );
  return hits(found);
}

// The districts of a regency, filtered by the typed words, by name: a regency's villages are many,
// so the reporter may narrow to their district first.
export async function regencyDistricts(
  db: Database,
  snapshotId: number,
  regencyCode: string,
  words: readonly string[],
): Promise<PlaceHits> {
  const found = await rows<HitRow>(
    db,
    sql`select 'district' as level, code, name, null as district_name, regency_name, province_name,
      count(*) over () as total
    from place_district where snapshot_id = ${snapshotId} and regency_code = ${regencyCode} ${asTyped(words)}
    order by name, code`,
  );
  return hits(found);
}

type Box = { readonly west: number | null; readonly south: number; readonly east: number; readonly north: number };

// The box around the villages of a province ("12") or a regency ("11.08") in the active place data,
// as [[west, south], [east, north]], leaving out the few far from the rest (Tukey's fences on their
// centres), such as Kepulauan Seribu off Jakarta, so a map opens on the land the region mostly is.
// Null when the data holds none of them.
export async function regionBox(db: Database, code: string): Promise<[[number, number], [number, number]] | null> {
  const found = (await row<Box>(
    db,
    sql`with v as (
        select s.min_lon, s.min_lat, s.max_lon, s.max_lat, s.centre_lon, s.centre_lat
        from place_village_shape s join place_snapshot p on p.id = s.snapshot_id and p.active
        where s.code like ${`${code}.%`}
      ), q as (
        select percentile_cont(0.25) within group (order by centre_lon) as lon1,
          percentile_cont(0.75) within group (order by centre_lon) as lon3,
          percentile_cont(0.25) within group (order by centre_lat) as lat1,
          percentile_cont(0.75) within group (order by centre_lat) as lat3
        from v
      )
      select min(v.min_lon) as west, min(v.min_lat) as south, max(v.max_lon) as east, max(v.max_lat) as north
      from v, q
      where v.centre_lon between q.lon1 - 1.5 * (q.lon3 - q.lon1) and q.lon3 + 1.5 * (q.lon3 - q.lon1)
        and v.centre_lat between q.lat1 - 1.5 * (q.lat3 - q.lat1) and q.lat3 + 1.5 * (q.lat3 - q.lat1)`,
  )) as Box;
  return found.west === null
    ? null
    : [
        [found.west, found.south],
        [found.east, found.north],
      ];
}

type ShapeRow = {
  code: string;
  centre_lat: number;
  centre_lon: number;
  min_lat: number;
  min_lon: number;
  max_lat: number;
  max_lon: number;
  rings: unknown;
};

const shapeOf = (one: ShapeRow): VillageShape => ({
  code: one.code,
  centre: { lat: one.centre_lat, lon: one.centre_lon },
  box: { west: one.min_lon, south: one.min_lat, east: one.max_lon, north: one.max_lat },
  rings: one.rings as Ring[],
});

const SHAPE = sql`s.code, s.centre_lat, s.centre_lon, s.min_lat, s.min_lon, s.max_lat, s.max_lon, s.rings`;

// The outlines of a regency's villages.
export async function regencyShapes(db: Database, snapshotId: number, regencyCode: string): Promise<VillageShape[]> {
  const found = await rows<ShapeRow>(
    db,
    sql`select ${SHAPE} from place_village v
      join place_village_shape s on s.snapshot_id = v.snapshot_id and s.code = v.code
      where v.snapshot_id = ${snapshotId} and v.regency_code = ${regencyCode} order by s.code`,
  );
  return found.map(shapeOf);
}

export async function villageShape(db: Database, snapshotId: number, code: string): Promise<VillageShape | null> {
  const found = await row<ShapeRow>(
    db,
    sql`select ${SHAPE} from place_village_shape s where s.snapshot_id = ${snapshotId} and s.code = ${code}`,
  );
  return found ? shapeOf(found) : null;
}

// The outlines that reach into a box, through the centre index: a village whose centre lies further off than the
// window is not drawn.
export async function shapesIn(db: Database, snapshotId: number, box: LandBox): Promise<VillageShape[]> {
  const found = await rows<ShapeRow>(
    db,
    sql`select ${SHAPE} from place_village_shape s
      where s.snapshot_id = ${snapshotId}
        and s.centre_lat between ${box.south - OUTLINE_WINDOW_DEG} and ${box.north + OUTLINE_WINDOW_DEG}
        and s.centre_lon between ${box.west - OUTLINE_WINDOW_DEG} and ${box.east + OUTLINE_WINDOW_DEG}
        and s.min_lat <= ${box.north} and s.max_lat >= ${box.south}
        and s.min_lon <= ${box.east} and s.max_lon >= ${box.west}
      order by s.code`,
  );
  return found.map(shapeOf);
}
