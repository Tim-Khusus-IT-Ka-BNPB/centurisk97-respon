import seedIdentities from "../../db/seed/0002_identities.ts";
import { PRIVACY } from "../../src/domain/privacy.ts";
import { row, sql } from "../../src/platform/database.ts";
import { hmacKey } from "../../src/platform/keys.ts";
import { appEnv, required, seedAllowed } from "./env.ts";
import { localDatabase } from "./local.ts";

// Made-up reports for the local desk, sent through the running app (pnpm dev) as a reporter taps
// them, so each is routed to its regency's BPBD and triaged like any other. Each tells one event a
// reporter there could have seen, step by step. Names and numbers are synthetic: 0800 is a
// toll-free prefix, never a person's phone. Safe to run again: a demo number that already sent a
// report is skipped.
type Demo = {
  readonly number: string;
  readonly name: string;
  readonly regency: string;
  // A village of that regency, by name; its first village when this database has no such name.
  readonly village: string;
  readonly hazard: string;
  readonly counts: Readonly<Record<string, number>>;
  // Choice and multiple choice answers by field, and words typed on a text question.
  readonly answers: Readonly<Record<string, string | readonly string[]>>;
  // The guided story, step by step, as the reporter taps it.
  readonly story: readonly (readonly string[])[];
};

const DEMOS: readonly Demo[] = [
  {
    number: "080099000201",
    name: "Warga Demo Satu",
    regency: "31.75",
    village: "Kampung Melayu",
    hazard: "flood",
    counts: { housesFlooded: 120, displacedPeople: 340, displacedFamilies: 85 },
    answers: {
      waterDepth: "chest",
      trapped: "noneKnown",
      medicalHelp: "handled",
      currentState: "steady",
      siteAccess: "waterOrAir",
      threatenedResidents: "hamlet",
      movedBeforeDanger: "some",
      isolatedAreas: "roadCut",
      roadPassable: "cutOff",
      vulnerableGroups: ["infantsToddlers", "elderly"],
      disruptedServices: ["powerOut", "cleanWaterStopped"],
      urgentNeeds: ["readyMeals", "drinkingWater", "sleepingMats"],
      officersOnSite: "bpbd",
      shelters: "Masjid dan sekolah terdekat",
    },
    story: [
      ["riverRising"],
      ["fastRise"],
      ["homes", "roads"],
      ["roadsBlocked", "powerOut"],
      ["threeToTwelveHours"],
      ["holding"],
      ["heavyRainContinues", "upstreamWaterWarning"],
      ["strongCurrent"],
    ],
  },
  {
    number: "080099000202",
    name: "Warga Demo Dua",
    regency: "31.72",
    village: "Penjaringan",
    hazard: "tidalWaveAbrasion",
    counts: { housesFlooded: 40 },
    answers: {
      seaWaterHeight: "knee",
      trapped: "noneKnown",
      currentState: "easing",
      siteAccess: "motorbikesOnly",
      threatenedResidents: "fewHouses",
      movedBeforeDanger: "noOrder",
      isolatedAreas: "noneCut",
      roadPassable: "motorbikesAndWalkers",
      vulnerableGroups: ["elderly"],
      disruptedServices: ["cleanWaterStopped"],
      urgentNeeds: ["drinkingWater"],
      officersOnSite: "noneYet",
    },
    story: [
      ["fullMoonTide"],
      ["seaWaterInSettlement"],
      ["everyHighWaveSeason"],
      ["coastalHomes", "coastalRoad"],
      ["easing"],
      ["tideStillHigh"],
      ["saltWaterInFields"],
    ],
  },
  {
    number: "080099000203",
    name: "Warga Demo Tiga",
    regency: "31.74",
    village: "Tebet Timur",
    hazard: "buildingFire",
    counts: { housesHeavy: 12, injured: 3 },
    answers: {
      trapped: "noneKnown",
      medicalHelp: "handled",
      currentState: "easing",
      siteAccess: "motorbikesOnly",
      threatenedResidents: "fewHouses",
      movedBeforeDanger: "many",
      isolatedAreas: "noneCut",
      roadPassable: "motorbikesAndWalkers",
      vulnerableGroups: ["infantsToddlers", "elderly"],
      disruptedServices: ["powerOut"],
      urgentNeeds: ["readyMeals", "clothingParcels", "sleepingMats"],
      officersOnSite: "fireBrigade",
    },
    story: [
      ["residentsShouting"],
      ["electricalShortCircuit"],
      ["homes"],
      ["hardToReach"],
      ["thickBlackSmoke", "gasOrExplosives"],
      ["outStillSmoking"],
      ["notEnoughWater", "residentsWithBuckets"],
    ],
  },
  {
    number: "080099000204",
    name: "Warga Demo Empat",
    regency: "35.07",
    village: "Pujon Kidul",
    hazard: "landslide",
    counts: { housesHeavy: 3, dead: 1, missing: 2 },
    answers: {
      trapped: "seen",
      medicalHelp: "seriousInjuries",
      currentState: "steady",
      siteAccess: "onFootOnly",
      threatenedResidents: "hamlet",
      movedBeforeDanger: "some",
      isolatedAreas: "roadCut",
      roadPassable: "cutOff",
      vulnerableGroups: ["elderly"],
      disruptedServices: ["powerOut", "phoneSignalLost"],
      urgentNeeds: ["medicalCare", "tents", "readyMeals"],
      officersOnSite: "sar",
    },
    story: [
      ["rumblingFromSlope"],
      ["rainForDays"],
      ["suddenCollapse"],
      ["houses", "peopleBuried"],
      ["newCracksNotMoving"],
      ["onFootOnly"],
      ["residentsBelowSlope"],
      ["none"],
    ],
  },
  {
    number: "080099000205",
    name: "Warga Demo Lima",
    regency: "35.78",
    village: "Karang Pilang",
    hazard: "extremeWeather",
    counts: { housesModerate: 25, housesLight: 40 },
    answers: {
      trapped: "noneKnown",
      medicalHelp: "handled",
      currentState: "over",
      siteAccess: "cars",
      threatenedResidents: "noneThreatened",
      movedBeforeDanger: "noOrder",
      isolatedAreas: "noneCut",
      roadPassable: "allVehicles",
      windDamageSpread: "oneHamlet",
      vulnerableGroups: ["none"],
      disruptedServices: ["powerOut"],
      urgentNeeds: ["tents"],
      officersOnSite: "bpbd",
    },
    story: [
      ["hotHumid", "darkClouds"],
      ["whirlwind"],
      ["fewMinutes"],
      ["roofs", "fallenTrees", "polesOrBillboards"],
      ["liveCablesDown"],
      ["easedCloudy"],
      ["powerOut"],
    ],
  },
  {
    number: "080099000206",
    name: "Warga Demo Enam",
    regency: "35.22",
    village: "Ledok Kulon",
    hazard: "flood",
    counts: { housesFlooded: 300, displacedPeople: 120 },
    answers: {
      waterDepth: "waist",
      trapped: "noneKnown",
      currentState: "growing",
      siteAccess: "waterOrAir",
      threatenedResidents: "villages",
      movedBeforeDanger: "some",
      isolatedAreas: "roadCut",
      roadPassable: "cutOff",
      farmland: "tenToHundredHectares",
      vulnerableGroups: ["elderly", "infantsToddlers"],
      disruptedServices: ["cleanWaterStopped", "marketsClosed"],
      urgentNeeds: ["foodParcels", "drinkingWater", "familyKits"],
      officersOnSite: "bpbd",
      shelters: "Balai desa",
    },
    story: [
      ["riverRising"],
      ["slowRise"],
      ["homes", "farmland", "roads"],
      ["roadsBlocked", "cleanWaterDisrupted"],
      ["overOneDay"],
      ["stillRising"],
      ["upstreamWaterWarning"],
      ["wellWaterPolluted"],
    ],
  },
  {
    number: "080099000207",
    name: "Warga Demo Tujuh",
    regency: "18.71",
    village: "Kedaton",
    hazard: "flood",
    counts: { housesFlooded: 60 },
    answers: {
      waterDepth: "knee",
      trapped: "noneKnown",
      medicalHelp: "handled",
      currentState: "easing",
      siteAccess: "cars",
      threatenedResidents: "fewHouses",
      movedBeforeDanger: "noOrder",
      isolatedAreas: "noneCut",
      roadPassable: "motorbikesAndWalkers",
      vulnerableGroups: ["none"],
      disruptedServices: ["allRunning"],
      urgentNeeds: ["familyKits"],
      officersOnSite: "noneYet",
    },
    story: [
      ["heavyRain"],
      ["fastRise"],
      ["homes", "roads"],
      ["roadsBlocked"],
      ["underThreeHours"],
      ["startingToRecede"],
      ["none"],
      ["debrisAtBridge"],
    ],
  },
  {
    number: "080099000208",
    name: "Warga Demo Delapan",
    regency: "18.01",
    village: "Hajimena",
    hazard: "earthquake",
    counts: { housesLight: 10, injured: 2 },
    answers: {
      shakingFelt: "lightDamage",
      trapped: "noneKnown",
      medicalHelp: "handled",
      currentState: "over",
      siteAccess: "cars",
      threatenedResidents: "fewHouses",
      movedBeforeDanger: "noOrder",
      isolatedAreas: "noneCut",
      roadPassable: "allVehicles",
      vulnerableGroups: ["elderly"],
      disruptedServices: ["powerOut"],
      urgentNeeds: ["tents"],
      officersOnSite: "noneYet",
    },
    story: [
      ["suddenJolt"],
      ["aboutHalfMinute"],
      ["nearlyAllRanOut"],
      ["powerOutOrCablesDown"],
      ["oneOrTwoSmall"],
      ["inOpenField"],
      ["none"],
    ],
  },
  // Outside the pilot's provinces: none of their BPBD accounts sees it.
  {
    number: "080099000209",
    name: "Warga Demo Sembilan",
    regency: "32.76",
    village: "Pancoran Mas",
    hazard: "flood",
    counts: { housesFlooded: 15 },
    answers: {
      waterDepth: "knee",
      trapped: "noneKnown",
      medicalHelp: "handled",
      currentState: "over",
      siteAccess: "cars",
      threatenedResidents: "noneThreatened",
      movedBeforeDanger: "noOrder",
      isolatedAreas: "noneCut",
      roadPassable: "allVehicles",
      vulnerableGroups: ["none"],
      disruptedServices: ["allRunning"],
      urgentNeeds: ["familyKits"],
      officersOnSite: "noneYet",
    },
    story: [
      ["heavyRain"],
      ["slowRise"],
      ["homes"],
      ["nothingDisrupted"],
      ["underThreeHours"],
      ["receded"],
      ["none"],
      ["none"],
    ],
  },
];

type Card = {
  readonly kind: string;
  readonly cardId: string;
  readonly fieldId?: string;
  readonly step?: number;
  readonly options?: readonly { readonly id: string }[];
  readonly fields?: readonly { readonly id: string }[];
};
type Draft = { readonly draftId: string; readonly revision: number; readonly card: Card };

// A person takes a few seconds per card: below the limit of 20 messages a minute for one number.
const PACE_MS = 3200;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const QUIET = ["no", "none", "unknown"];

// The answer a reporter of this demo taps on each card: its hazard, village, counts, answers and
// story; nothing known or nothing happened on any card it leaves out.
function answerFor(card: Card, demo: Demo, villageCode: string): Record<string, unknown> {
  const ids = (card.options ?? []).map((option) => option.id);
  const own = card.fieldId === undefined ? undefined : demo.answers[card.fieldId];
  switch (card.kind) {
    case "placeSearch":
    case "regencyVillages":
      return { villageCode };
    case "choice":
      if (card.fieldId === "hazardType") return { optionIds: [demo.hazard] };
      if (typeof own === "string") return { optionIds: [own] };
      return { optionIds: [QUIET.find((id) => ids.includes(id)) ?? ids[0]] };
    case "multiChoice":
      return { optionIds: Array.isArray(own) ? own : ["unknown"] };
    case "textQuestion":
      return typeof own === "string"
        ? { optionIds: [], values: { [card.fieldId as string]: own } }
        : { optionIds: ["unknown"] };
    case "chronologyStep":
      return { optionIds: demo.story[(card.step as number) - 1] ?? [ids[ids.length - 1]] };
    case "chronologyReview":
      return { optionIds: ["done"] };
    case "timeCard":
      return { optionIds: ["today", "hourUnknown"] };
    case "numberForm": {
      const fields = (card.fields ?? []).map((field) => field.id);
      if (!fields.some((id) => id in demo.counts)) return { optionIds: ["allNone"] };
      return { optionIds: [], values: Object.fromEntries(fields.map((id) => [id, String(demo.counts[id] ?? 0)])) };
    }
    case "photos":
      return { optionIds: ["cannotSend"] };
    default:
      return { optionIds: ["unknown"] };
  }
}

// One phone against the running app: its own cookies and its own address.
function phone(origin: string, address: string) {
  const cookies = new Map<string, string>();
  return async (method: string, path: string, body?: unknown) => {
    const headers: Record<string, string> = { "x-client-address": address, origin, "x-respon-client": "1" };
    if (cookies.size > 0) headers.cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    if (body !== undefined) headers["content-type"] = "application/json";
    const response = await fetch(`${origin}/api${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    for (const line of response.headers.getSetCookie()) {
      const [name, value] = (line.split(";")[0] as string).split("=");
      cookies.set(name as string, value as string);
    }
    const text = await response.text();
    return { status: response.status, json: (text === "" ? null : JSON.parse(text)) as Record<string, unknown> };
  };
}

async function sendDemo(origin: string, demo: Demo, villageCode: string, index: number): Promise<string> {
  const call = phone(origin, `2001:db8:99:${index + 1}::1`);
  const consent = await call("POST", "/consent", {
    role: "citizen",
    name: demo.name,
    number: demo.number,
    privacyVersion: PRIVACY.version,
    agree: true,
  });
  if (consent.status !== 201) throw new Error(`${demo.name}: consent answered ${consent.status}`);
  let draft = consent.json as unknown as Draft;
  for (let turns = 0; draft.card.kind !== "summary"; turns += 1) {
    if (turns > 80) throw new Error(`${demo.name}: no summary after 80 cards`);
    await pause(PACE_MS);
    const answer = await call("POST", `/drafts/${draft.draftId}/turns`, {
      revision: draft.revision,
      turnKey: crypto.randomUUID(),
      cardId: draft.card.cardId,
      kind: "answer",
      ...answerFor(draft.card, demo, villageCode),
    });
    if (answer.status !== 200) throw new Error(`${demo.name}: ${draft.card.kind} answered ${answer.status}`);
    draft = answer.json as unknown as Draft;
  }
  const sent = await call("POST", `/drafts/${draft.draftId}/send`, {
    revision: draft.revision,
    turnKey: crypto.randomUUID(),
  });
  if (sent.status !== 201) throw new Error(`${demo.name}: send answered ${sent.status}`);
  return (sent.json as { ticketNumber: string }).ticketNumber;
}

const env = appEnv();
if (!seedAllowed(env)) {
  console.error(`db:seed:reports refused: APP_ENV is ${env}. Seeding runs only in local, test and staging.`);
  process.exit(1);
}
const origin = process.env.APP_ORIGIN ?? "http://localhost:5173";
const secret = required("KEY_HMAC_SECRET");
const { db, close } = await localDatabase();
try {
  // The desk accounts that look at these reports, the pilot's provinces among them.
  await seedIdentities(db);
  const pending: { readonly demo: Demo; readonly index: number; readonly village: { code: string; name: string } }[] =
    [];
  for (const [index, demo] of DEMOS.entries()) {
    const stored = `+62${demo.number.slice(1)}`;
    const numberKey = await hmacKey(secret, "number", stored);
    if (await row(db, sql`select 1 from report where number_key = ${numberKey}`)) {
      console.log(`${demo.name}: already sent, skipped`);
      continue;
    }
    const village = await row<{ code: string; name: string }>(
      db,
      sql`select code, name from place_village where regency_code = ${demo.regency}
        order by name = ${demo.village} desc, code limit 1`,
    );
    if (village) pending.push({ demo, index, village });
    else console.log(`${demo.name}: no village of ${demo.regency} in this database, skipped`);
  }
  // Each number has its own limit, so the reports are told side by side.
  const results = await Promise.allSettled(
    pending.map(async ({ demo, index, village }) => {
      const ticket = await sendDemo(origin, demo, village.code, index);
      console.log(`${demo.name}: ${ticket}, ${demo.hazard} in ${village.name} (${demo.regency})`);
    }),
  );
  for (const result of results) if (result.status === "rejected") throw result.reason;
} catch (error) {
  console.error(
    error instanceof TypeError ? `db:seed:reports needs the app running at ${origin} (pnpm dev)` : String(error),
  );
  process.exitCode = 1;
} finally {
  await close();
}
