import { createHash, randomBytes, randomUUID, scryptSync } from "node:crypto";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { PRIVACY } from "../../src/domain/privacy.ts";
import { type Database, joined, type Query, row, rows, run, sql } from "../../src/platform/database.ts";
import { postgresDatabase, postgresPool } from "../../src/platform/postgres.ts";
import { readPlaceFile } from "../reference-import/read.ts";
import { emailOf, OFFICERS, officersPassword } from "./officers.ts";
import { pick } from "./visitors.ts";

type Triage = { tier: string; score: number; base: number; reasons: readonly string[] };
type Leveled = { level: string; reasons: object; order: number };
// The app's own rules, loaded by address: they are compiled with the app's settings, not the scripts'.
const rules = async <T>(name: string) =>
  (await import(new URL(`../../src/domain/${name}.ts`, import.meta.url).href)) as T;
const { emergencyStates } = await rules<{ emergencyStates(states: object, nowMs: number, zone: string): object }>(
  "emergency",
);
const { provinceZone } = await rules<{ provinceZone(code: string): string }>("eventTime");
const { completePercent } = await rules<{ completePercent(states: object): number }>("fields/applicable");
const { evidenceOf, leveled, settle } = await rules<{
  settle(first: null, second: null, wrote: boolean): object;
  evidenceOf(reasons: readonly string[], states: object, settled: object, behind: object): object;
  leveled(evidence: object): Leveled;
}>("level");
const { formatTicketNumber, ticketDay } = await rules<{
  formatTicketNumber(day: string, sequence: number): string;
  ticketDay(sentAtMs: number): string;
}>("ticketNumber");
const { triage } = await rules<{ triage(signals: object, checked: null): Triage }>("triage");

// Aceh Utara, the one regency whose every village is among the seed places. Many of its reports fell in the last hours.
const HIT = "11.08";
const HIT_SHARE = 0.4;
const HIT_HOURS = 6;
const HOUR_MS = 3_600_000;
// The groups on the public map look back 30 days.
const SPREAD_HOURS = 28 * 24;
const BATCH = 1000;

const HAZARDS = {
  flood: 30,
  landslide: 20,
  extremeWeather: 20,
  buildingFire: 10,
  forestFire: 8,
  earthquake: 5,
  tidalWaveAbrasion: 4,
  drought: 3,
};
// How far the desks are with what just came, and with what came in the last weeks.
const FRESH = { new: 60, seen: 15, under_review: 10, forwarded: 5, in_handling: 8, closed: 2 };
const OLDER = { new: 10, seen: 5, under_review: 5, forwarded: 5, in_handling: 25, closed: 40, invalid: 10 };
const STEPS = ["new", "seen", "under_review", "forwarded", "in_handling", "closed"];
const STORY =
  "Hujan deras sejak kemarin sore, lalu keadaan memburuk dengan cepat pada malam hari. Beberapa rumah warga rusak, " +
  "jalan desa tidak bisa dilewati mobil, dan listrik padam. Warga saling membantu sambil menunggu petugas datang.";

const chance = (share: number) => Math.random() < share;
const weighted = (weights: Readonly<Record<string, number>>) =>
  pick(Object.entries(weights).flatMap(([name, weight]) => Array<string>(weight).fill(name)));
const secret = () => randomBytes(32).toString("hex");
const tapped = (value: unknown) => ({ state: "value", value, origin: "tappedOption" });
const told = (count: number) =>
  count === 0 ? { state: "none", origin: "boxEntry" } : { state: "value", value: count, origin: "boxEntry" };
const upTo = (most: number) => told(chance(0.5) ? 0 : Math.ceil(Math.random() * most));

type Village = {
  readonly snapshot_id: number;
  readonly code: string;
  readonly name: string;
  readonly district_name: string;
  readonly regency_code: string;
  readonly regency_name: string;
  readonly province_name: string;
  readonly centre_lat: number;
  readonly centre_lon: number;
};
type Row = Readonly<Record<string, unknown>>;

// One made-up report by a reporter of its own, as the rows the app would have written, table by table in the order
// their keys need.
function report(index: number, sentMs: number, ticket_number: string, village: Village): Record<string, Row[]> {
  const [profile_id, draft_id, report_id, device_id, reporter_id] = Array.from({ length: 5 }, () => randomUUID());
  const at = new Date(sentMs);
  const fresh = village.regency_code === HIT;
  const oneTap = chance(fresh ? 0.1 : 0.03);
  const gps = oneTap || chance(0.8);
  const photo = !oneTap && chance(0.5);
  const lifeAtRisk = oneTap || chance(0.05);
  const hazard = oneTap ? "other" : fresh ? weighted({ flood: 80, landslide: 20 }) : weighted(HAZARDS);
  // Somewhere within about half a kilometre of the village's middle.
  const near = () => (Math.random() - 0.5) / 100;
  const point = { lat: village.centre_lat + near(), lon: village.centre_lon + near(), accuracyM: 12 };
  const place = {
    villageCode: village.code,
    precision: gps ? "gpsPoint" : "villageLevel",
    ...(gps ? { point } : {}),
    snapshotId: village.snapshot_id,
    villageName: village.name,
    districtName: village.district_name,
    regencyName: village.regency_name,
    provinceName: village.province_name,
  };
  const states = {
    ...emergencyStates(
      {
        place: { state: "value", value: place, origin: "system" },
        hazardType: oneTap ? { state: "notYetKnown" } : tapped(hazard),
      },
      sentMs - Math.random() * HOUR_MS,
      provinceZone(village.code.slice(0, 2)),
    ),
    ...(oneTap
      ? {}
      : {
          chronology: tapped({ steps: [], otherText: {}, note: STORY, text: STORY }),
          victims: lifeAtRisk ? tapped("yes") : { state: "none", origin: "tappedOption" },
          urgentNeeds: tapped({ optionIds: ["drinkingWater", "tents"], otherText: null }),
          // The figures are BPBD's to fill, so most reports come without them.
          ...(chance(0.3)
            ? { dead: upTo(3), injured: upTo(20), displacedPeople: upTo(400), housesHeavy: upTo(30) }
            : {}),
        }),
  };
  const complete_percent = completePercent(states);
  const others = fresh ? 3 : chance(0.2) ? 1 : 0;
  const { tier, score, base, reasons } = triage(
    {
      lifeAtRisk,
      place: gps ? "gps" : "searched",
      livePhotos: photo ? 1 : 0,
      otherReporters: others,
      history: "none",
      completePercent: complete_percent,
      struck: false,
    },
    null,
  );
  const behind = { otherPhones: others, freshPhoto: photo, data: null };
  const {
    level,
    reasons: level_reasons,
    order,
  } = leveled(evidenceOf(reasons, states, settle(null, null, !oneTap), behind));
  const status = weighted(fresh ? FRESH : OLDER);
  // Each status it went through, by an officer, on the way to now.
  const path =
    status === "invalid" ? ["new", "seen", "under_review", "invalid"] : STEPS.slice(0, STEPS.indexOf(status) + 1);
  const stepMs = Math.min(HOUR_MS, (Date.now() - sentMs) / path.length);
  const history = path.map((to_status, step) => ({
    ticket_number,
    from_status: path[step - 1] ?? null,
    to_status,
    actor: step === 0 ? "system" : "staff",
    actor_id: step === 0 ? null : "load",
    actor_label: step === 0 ? null : "Petugas Uji",
    at: new Date(sentMs + step * stepMs),
  }));
  const number = `+628001${String(index).padStart(7, "0")}`;
  const number_key = createHash("sha256").update(number).digest("hex");
  const [district_code, province_code] = [village.code.slice(0, 8), village.code.slice(0, 2)];
  return {
    reporter: [{ id: reporter_id, number, number_key, created_at: at }],
    device: [{ id: device_id, key_fingerprint: secret(), created_at: at, last_seen_at: at }],
    reporter_profile: [
      {
        id: profile_id,
        reporter_id,
        owner_slot: device_id,
        device_id,
        name: "Warga Uji",
        role: "citizen",
        created_at: at,
        last_used_at: at,
      },
    ],
    reporter_consent: [{ id: randomUUID(), profile_id, privacy_version: PRIVACY.version, agreed_at: at }],
    report_draft: [
      {
        id: draft_id,
        reporter_id,
        profile_id,
        owner_slot: device_id,
        state: "sent",
        village_code: village.code,
        hazard_type: hazard,
        created_at: at,
        last_acted_at: at,
        ended_at: at,
        end_reason: "sent",
      },
    ],
    report: [
      {
        id: report_id,
        ticket_number,
        draft_id,
        reporter_id,
        number_key,
        owner_slot: device_id,
        number_unverified: true,
        hazard_type: hazard,
        village_code: village.code,
        district_code,
        regency_code: village.regency_code,
        province_code,
        sent_at: at,
        tracking_hash: secret(),
        emergency: oneTap ? "oneTap" : null,
        emergency_victims: oneTap ? "unknown" : null,
        alarm: lifeAtRisk && !oneTap ? "lifeAtRisk" : null,
      },
    ],
    report_version: [
      {
        report_id,
        version: 1,
        fields: states,
        reporter_name: "Warga Uji",
        reporter_number: number,
        reporter_role: "citizen",
        privacy_version: PRIVACY.version,
        consent_agreed_at: at,
        complete_percent,
        created_at: at,
      },
    ],
    ticket: [
      {
        ticket_number,
        report_id,
        status,
        updated_at: history.at(-1)?.at,
        revision: path.length - 1,
        assigned_area: village.regency_code,
        triage_tier: tier,
        triage_score: score,
        triage_base: base,
        triage_reasons: reasons,
        level,
        level_reasons,
        level_order: order,
      },
    ],
    ticket_history: history,
    offline_send: oneTap ? [{ client_id: randomUUID(), ticket_number, at }] : [],
    // Told of, not kept: opening one of these photos finds no file.
    draft_photo: photo
      ? [
          {
            id: randomUUID(),
            draft_id,
            store_key: `photos/${draft_id}/load.jpg`,
            bytes: 180_000,
            lat: point.lat,
            lon: point.lon,
            accuracy_m: 12,
            badge: "deviceGps",
            far: false,
            taken_at: at,
            time_source: "deviceGps",
            received_at: at,
          },
        ]
      : [],
  };
}

// Many rows as one value, so a thousand go in one statement. Columns no row names keep their default.
function insert(table: string, all: readonly Row[]): Query[] {
  if (all.length === 0) return [];
  const columns = Object.keys(all[0] as Row).join(", ");
  const start = `insert into ${table} (${columns}) select ${columns} from jsonb_populate_recordset(null::${table}, `;
  return [joined([{ text: start, values: [] }, sql`${all}`, { text: ")", values: [] }], "")];
}

async function fillReports(db: Database, count: number, all: readonly Village[]): Promise<void> {
  // A regency is picked first, then a village of it, so one of many villages does not take most of the country's.
  const byRegency = Map.groupBy(all, (village) => village.regency_code);
  const hit = byRegency.get(HIT);
  if (hit === undefined) throw new Error(`No village of ${HIT} in the place data. Run pnpm db:seed on it first.`);
  const spread = [...byRegency.values()].filter((villages) => villages !== hit);
  const now = Date.now();
  const sent = Array.from({ length: count }, () =>
    chance(HIT_SHARE)
      ? // More and more of them, up to now.
        { atMs: now - HIT_HOURS * HOUR_MS * Math.random() ** 2, village: pick(hit) }
      : { atMs: now - SPREAD_HOURS * HOUR_MS * Math.random(), village: pick(pick(spread)) },
  ).sort((a, b) => a.atMs - b.atMs);
  const lastOf = new Map<string, number>();
  for (let from = 0; from < count; from += BATCH) {
    const reports = sent.slice(from, from + BATCH).map(({ atMs, village }, index) => {
      const day = ticketDay(atMs);
      const sequence = (lastOf.get(day) ?? 0) + 1;
      lastOf.set(day, sequence);
      return report(from + index, atMs, formatTicketNumber(day, sequence), village);
    });
    const tables = Object.keys(reports[0] as object);
    await db.batch(
      tables.flatMap((table) =>
        insert(
          table,
          reports.flatMap((one) => one[table] as Row[]),
        ),
      ),
    );
  }
  // The next real send of a day takes the number after these.
  await db.batch(
    [...lastOf].map(
      ([day, last]) => sql`insert into ticket_day_counter (wib_date, last_n) values (${day}::date, ${last})
        on conflict (wib_date) do update set last_n = excluded.last_n`,
    ),
  );
}

// One in 30 desks is national and one in 20 is in the hit regency; the others are shared out over the provinces and
// regencies. Mixed, so the first few signed in are such a mix too.
async function fillOfficers(auth: Database, all: readonly Village[], password: string): Promise<void> {
  const names = new Map(
    all.flatMap((one): [string, string][] => [
      [one.code.slice(0, 2), one.province_name],
      [one.regency_code, one.regency_name],
    ]),
  );
  const areas = [...names.keys()].sort((a, b) => a.length - b.length);
  const officers = Array.from({ length: OFFICERS }, (_, index) => ({
    email: emailOf(index),
    area: index % 30 === 0 ? null : index % 20 === 1 ? HIT : (areas[index % areas.length] as string),
  }));
  const organizations = [
    { kind: "bnpb", name: "BNPB", level: "national", region_code: null },
    ...[...new Set(officers.flatMap(({ area }) => area ?? []))].map((area) => ({
      kind: "bpbd",
      name: `BPBD ${names.get(area)}`,
      level: area.length === 2 ? "province" : "regency",
      region_code: area,
    })),
  ].map((one) => ({ ...one, created_at: new Date() }));
  // As auth keeps a password (auth/src/domain/passwords.ts); one hash for all of them, as making one takes a while.
  const salt = randomBytes(16);
  const key = scryptSync(password.normalize("NFKC"), salt, 32, { N: 32_768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
  const hash = ["scrypt", 32_768, 8, 3, salt.toString("base64"), key.toString("base64")].join("$");
  await auth.batch([
    ...insert("organization", organizations).map((query) => sql`${query} on conflict do nothing`),
    sql`with officer as (select * from jsonb_to_recordset(${officers}) as o(email text, area text)),
        made as (insert into person (name, email, password_hash, created_at, updated_at)
          select 'Petugas Uji', email, ${hash}, now(), now() from officer returning id, email)
      insert into membership (person_id, organization_id, role, position, created_at)
      select made.id, g.id, case when o.area is null then 'pusdalops' else 'officer' end, 'Petugas uji', now()
      from officer o join made using (email)
      join organization g on g.kind = case when o.area is null then 'bnpb' else 'bpbd' end
        and g.region_code is not distinct from o.area`,
  ]);
}

// The database a setting names, and only one made for this: asked of the database itself, as an address can say its
// name in more than one way.
async function onlyLoad(setting: string) {
  const url = process.env[setting];
  if (!url) throw new Error(`${setting} must name a database whose name ends in _load.`);
  const pool = postgresPool(url);
  const db = postgresDatabase(pool);
  const name = (await row<{ name: string }>(db, sql`select current_database() as name`))?.name ?? "";
  if (name.endsWith("_load")) return { db, close: () => pool.end() };
  await pool.end();
  throw new Error(`Refused, and nothing was written: ${setting} names ${name}, which does not end in _load.`);
}

export async function fill(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: { reports: { type: "string", default: "30000" }, places: { type: "string" } },
  });
  const count = Number(values.reports);
  if (!Number.isInteger(count) || count < 1) throw new Error("--reports takes a whole number above 0.");
  const password = officersPassword();
  const started = Date.now();
  const app = await onlyLoad("LOAD_DATABASE_URL");
  const auth = await onlyLoad("LOAD_AUTH_DATABASE_URL").catch(async (error: unknown) => {
    await app.close();
    throw error;
  });
  try {
    if (await row(app.db, sql`select 1 from report limit 1`))
      throw new Error("LOAD_DATABASE_URL already holds reports. Make it anew to fill it again.");
    if (await row(auth.db, sql`select 1 from person where email = ${emailOf(0)}`))
      throw new Error("LOAD_AUTH_DATABASE_URL already holds the officers. Make it anew to fill it again.");
    if (values.places !== undefined)
      await readPlaceFile(app.db, join(values.places, "data/desa_cari.json"), {
        source: "upstream",
        withFloor: true,
        shapesPath: join(values.places, "geo/desa"),
      });
    const villages = await rows<Village>(
      app.db,
      sql`select v.*, s.centre_lat, s.centre_lon from place_village v
        join place_village_shape s using (snapshot_id, code)
        where v.snapshot_id = (select id from place_snapshot where active)`,
    );
    await fillOfficers(auth.db, villages, password);
    await fillReports(app.db, count, villages);
    for (const { db } of [app, auth]) await run(db, sql`analyze`);
    console.log(
      `${count} reports in ${villages.length} villages and ${OFFICERS} officers, in ${Math.round((Date.now() - started) / 1000)} s`,
    );
  } finally {
    await Promise.all([app.close(), auth.close()]);
  }
}
