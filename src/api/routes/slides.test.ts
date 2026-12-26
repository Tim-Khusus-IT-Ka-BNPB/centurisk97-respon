import { beforeEach, describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import type { Card } from "../../contract/card";
import { deskEmergenciesSchema, deskQueueSchema, deskReportSchema, deskSlideWatchSchema } from "../../contract/desk";
import { windowStart } from "../../domain/limits";
import { PRIVACY } from "../../domain/privacy";
import { hmacKey } from "../../platform/keys";
import { browser, freshNumber, manualClock, query, testBindings, testDatabase } from "../../testing/api";
import { fakeDataProcessor } from "../../testing/dataProcessor";
import { healthySources, putSignal, setSource } from "../../testing/signals";
import { sendDraft, startDraft, turn, walkTo } from "../../testing/walk";
import { api } from "../app";
import type { ApiBindings } from "../context";

vi.setConfig({ testTimeout: 90_000 });

const DAY_MS = 86_400_000;
const clock = manualClock("2074-11-24T03:00:00.000Z");
const tick = () => clock.advance(2000);

// What data-processor's AI says of the next reports' words; with none it does not answer.
const data = fakeDataProcessor();
const { bindings } = testBindings({}, { clock, signals: data.port });
const fetchApi = (request: Request) =>
  api.app.fetch(request, { ...bindings, db: testDatabase() } satisfies ApiBindings);

type Phone = ReturnType<typeof browser>;
const signedIn = (index: number): Phone => {
  const phone = browser(fetchApi);
  phone.cookies.set("seeded_session", (SEEDED_SESSIONS[index] as { token: string }).token);
  return phone;
};
// Pusdalops, the BPBD of regency 11.08, and the BPBD of province 12.
const desk = () => signedIn(2);
const regency = () => signedIn(3);
const province = () => signedIn(4);

// Desa Cot Seumiyong, Aceh Utara, and a point inside it.
const VILLAGE = "11.08.03.2031";
const INSIDE = { lat: "5.14705", lon: "97.0482", accuracy: "12" };
const NOBODY = {
  "choice:trapped": () => ({ optionIds: ["noneKnown"] }),
  "choice:medicalHelp": () => ({ optionIds: ["handled"] }),
  "choice:victims": () => ({ optionIds: ["noVictims"] }),
};
// The guided steps answered by these where they are offered, else that the slope is down and quiet.
const QUIET = ["suddenCollapse", "nothingAffected", "stopped"];
const steps = (tells: readonly string[]) => (card: Card) => {
  const ids = "options" in card ? card.options.map((option) => option.id) : [];
  return { optionIds: [[...tells, ...QUIET].find((id) => ids.includes(id)) ?? (ids[0] as string)] };
};

type Told = {
  readonly tells?: readonly string[];
  readonly gps?: boolean;
  readonly hazardType?: string;
  readonly overrides?: Parameters<typeof sendDraft>[3]["overrides"];
};

async function sent({ tells = [], gps = false, hazardType = "landslide", overrides = {} }: Told = {}): Promise<string> {
  const phone = browser(fetchApi);
  let draft = await startDraft(phone, freshNumber().typed);
  if (gps) {
    const path = `/drafts/${draft.draftId}/turns`;
    const read = await phone.call("POST", path, turn(draft, { kind: "locate", values: INSIDE }));
    draft = (await phone.call("POST", path, turn(read.draft, { optionIds: ["confirm"] }))).draft;
  }
  return sendDraft(phone, draft, VILLAGE, {
    tick,
    overrides: {
      ...NOBODY,
      "choice:hazardType": () => ({ optionIds: [hazardType] }),
      "choice:hazardSubtype": () => ({ optionIds: ["unknown"] }),
      chronologyStep: steps(tells),
      ...overrides,
    },
  });
}

const ringing = async (phone = desk()) =>
  deskEmergenciesSchema.parse((await phone.call("GET", "/desk/emergencies")).json).emergencies;
const alarmOf = async (ticket: string) => (await ringing()).find((one) => one.ticketNumber === ticket)?.alarm ?? null;

beforeEach(async () => {
  data.says.judgements = [null];
  // Reports of one test are never neighbours of another's, and none of them rings on.
  clock.advance(5 * DAY_MS);
  await query`update ticket set status = 'seen'`;
  await healthySources();
});

describe("a landslide report rings at once", () => {
  test("for a life at risk: people buried, a slope still moving, a river it closed", async () => {
    for (const tells of [["peopleBuried"], ["stillMoving"], ["riverBlocked"]]) {
      const ticket = await sent({ tells });
      expect(await ringing(), tells.join()).toMatchObject([
        {
          ticketNumber: ticket,
          alarm: "lifeAtRisk",
          kind: null,
          victims: null,
          hazardType: "landslide",
          villageName: "Cot Seumiyong",
          regencyName: "Aceh Utara",
        },
      ]);
      const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json);
      expect(report).toMatchObject({ alarm: "lifeAtRisk", triage: { tier: "darurat" } });
      await query`update ticket set status = 'seen'`;
      clock.advance(2 * DAY_MS);
    }
  });

  test("for cracks with nothing down, as tanda longsor in the list and on its page", async () => {
    const ticket = await sent({ tells: ["slowCreep", "newCracksNotMoving"] });
    expect(await alarmOf(ticket)).toBe("signs");
    const queue = deskQueueSchema.parse((await desk().call("GET", `/desk/reports?ticket=${ticket}`)).json);
    expect(queue.items).toMatchObject([{ ticketNumber: ticket, alarm: "signs", triage: { tier: "sedang" } }]);
  });

  test("when the phone itself read the place; a place searched by name alone does not", async () => {
    expect(await alarmOf(await sent())).toBeNull();
    clock.advance(2 * DAY_MS);
    expect(await alarmOf(await sent({ gps: true }))).toBe("gps");
  });

  test("when another phone told the same in its district in the last day; the first one stays as it is", async () => {
    const first = await sent();
    const second = await sent();
    expect((await ringing()).map((one) => [one.ticketNumber, one.alarm])).toEqual([[second, "phones"]]);
    expect(await alarmOf(first)).toBeNull();
  });

  test("a life at risk stands before any later landslide that rings for less", async () => {
    const risk = await sent({ tells: ["stillMoving"] });
    const later = await sent({ gps: true });
    expect((await ringing()).map((one) => one.ticketNumber)).toEqual([risk, later]);
  });

  test("and no other kind does for less than a life at risk", async () => {
    expect(await alarmOf(await sent({ hazardType: "flood", gps: true }))).toBeNull();
    const trapped = {
      "choice:victims": () => ({ optionIds: ["yes"] }),
      "choice:trapped": () => ({ optionIds: ["seen"] }),
    };
    for (const hazardType of ["flood", "buildingFire", "earthquake"]) {
      const ticket = await sent({ hazardType, overrides: trapped });
      expect(await alarmOf(ticket), hazardType).toBe("lifeAtRisk");
      const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json);
      expect(report.triage.tier).toBe("darurat");
    }
  });

  test("for someone in danger whom the AI heard, though Tidak ada was tapped", async () => {
    const told = async (victims: "yes" | "noVictims", heard: boolean) => {
      const phone = browser(fetchApi);
      const overrides = {
        ...NOBODY,
        "choice:victims": () => ({ optionIds: [victims] }),
        "choice:hazardType": () => ({ optionIds: ["flood"] }),
      };
      const { draft } = await walkTo(phone, await startDraft(phone, freshNumber().typed), VILLAGE, { tick, overrides });
      if (heard)
        await query`update report_draft set fields = fields || '{"lifeHeard": true}' where id = ${draft.draftId}`;
      return sendDraft(phone, draft, VILLAGE, { tick, overrides });
    };
    expect(await alarmOf(await told("yes", false))).toBeNull();
    for (const victims of ["yes", "noVictims"] as const) {
      const ticket = await told(victims, true);
      expect(await alarmOf(ticket), victims).toBe("lifeAtRisk");
      const { triage } = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json);
      expect(triage).toMatchObject({ tier: "darurat" });
      expect(triage.reasons.slice(0, 2)).toEqual(["lifeAtRisk", "lifeHeard"]);
    }
  });

  test("at its own region's desk and Pusdalops, until someone opens it", async () => {
    const ticket = await sent({ gps: true });
    expect((await ringing(regency())).map((one) => one.ticketNumber)).toEqual([ticket]);
    expect(await ringing(province())).toEqual([]);
    expect((await regency().call("POST", `/desk/reports/${ticket}/view`)).status).toBe(200);
    expect(await ringing()).toEqual([]);
    // Why it rang stays on it.
    const report = deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json);
    expect(report.alarm).toBe("gps");
  });

  test("no longer once it is in Diragukan", async () => {
    const ticket = await sent({ gps: true });
    await query`update ticket set doubted = true where ticket_number = ${ticket}`;
    expect(await alarmOf(ticket)).toBeNull();
    await query`update ticket set doubted = false where ticket_number = ${ticket}`;
  });

  test("once, as an emergency, when it was sent as one", async () => {
    const phone = browser(fetchApi);
    const consent = {
      role: "citizen",
      name: "Uji Satu",
      privacyVersion: PRIVACY.version,
      agree: true,
      emergency: true,
    };
    const { draft } = await phone.call("POST", "/consent", { ...consent, number: freshNumber().typed });
    const ticket = await sendDraft(phone, draft, VILLAGE, {
      tick,
      overrides: { ...NOBODY, "choice:hazardType": () => ({ optionIds: ["landslide"] }) },
    });
    const [one] = await ringing();
    expect(one).toMatchObject({ ticketNumber: ticket, kind: "chat", alarm: null });
  });
});

describe("Rawan longsor", () => {
  const at = (ms: number) => new Date(clock.now() + ms);
  const watched = async (phone = desk()) =>
    deskSlideWatchSchema.parse((await phone.call("GET", "/desk/landslides")).json);
  const level = (code: string, startsMs: number, endsMs: number, value: number) =>
    putSignal("floodLevels", "floodLevel", {
      startsAt: at(startsMs),
      endsAt: at(endsMs),
      areas: [code],
      value: { level: value },
    });
  const flood = async (status: string) => {
    const ticket = await sent({ hazardType: "flood" });
    await query`update ticket set status = ${status} where ticket_number = ${ticket}`;
    return ticket;
  };
  // Back to a November of the season's list.
  beforeEach(() => clock.set(Date.parse("2076-11-10T03:00:00.000Z") + (clock.now() % DAY_MS)));

  test("names a regency of the season's list while its flood level is above Aman now", async () => {
    await level("32.01", -DAY_MS / 2, DAY_MS / 2, 2);
    // Over, still to come, and one that is not in the list.
    await level("32.02", -2 * DAY_MS, -DAY_MS, 3);
    await level("33.02", DAY_MS, 2 * DAY_MS, 3);
    await level("11.08", -DAY_MS / 2, DAY_MS / 2, 1);
    expect(await watched()).toMatchObject({
      levelsRead: true,
      regencies: [{ code: "32.01", reasons: [{ kind: "season", level: 2, count: 238 }] }],
    });
    expect((await watched(regency())).regencies).toEqual([]);
  });

  test("goes by yesterday's levels until today's come, and by none older than a day and a half", async () => {
    await level("32.01", -1.4 * DAY_MS, -0.4 * DAY_MS, 1);
    expect((await watched()).regencies.map(({ code }) => code)).toEqual(["32.01"]);
    await level("33.02", -0.4 * DAY_MS, 0.6 * DAY_MS, 1);
    expect((await watched()).regencies.map(({ code }) => code)).toEqual(["33.02"]);
    clock.advance(1.1 * DAY_MS + 1);
    expect((await watched()).regencies).toEqual([]);
  });

  test("names one with a flood an officer took up in the last three days, by its name, to its own desk", async () => {
    await flood("in_handling");
    const [one] = (await watched(regency())).regencies;
    expect(one).toMatchObject({ code: "11.08", name: "Aceh Utara", province: "Aceh" });
    expect(one?.reasons).toMatchObject([{ kind: "flood", until: { zone: "WIB" } }]);
    expect((await watched()).regencies.map(({ code }) => code)).toEqual(["11.08"]);
    expect((await watched(province())).regencies).toEqual([]);
    clock.advance(3 * DAY_MS);
    expect((await watched()).regencies).toEqual([]);
  });

  test("not for a flood nobody took up, one marked not true, or one in Diragukan", async () => {
    for (const status of ["new", "seen", "under_review", "invalid"]) await flood(status);
    const doubted = await flood("closed");
    await query`update ticket set doubted = true where ticket_number = ${doubted}`;
    expect((await watched()).regencies).toEqual([]);
    await query`update ticket set doubted = false where ticket_number = ${doubted}`;
    expect((await watched()).regencies).toHaveLength(1);
  });

  test("names one a quake of the last three days shook hard", async () => {
    const [centre] = await query<{ lat: number; lon: number }>`
      select avg(s.centre_lat) as lat, avg(s.centre_lon) as lon from place_village_shape s
      join place_snapshot p on p.id = s.snapshot_id and p.active where left(s.code, 5) = '11.08'`;
    const quake = (magnitude: number) =>
      putSignal("quakes", "quake", {
        startsAt: at(-3_600_000),
        point: centre as { lat: number; lon: number },
        value: { magnitude, depthKm: 10, place: "Laut", felt: null, tsunami: null },
      });
    await quake(4.4);
    expect((await watched()).regencies).toEqual([]);
    await quake(6.5);
    expect((await watched(regency())).regencies).toMatchObject([
      { code: "11.08", reasons: [{ kind: "quake", magnitude: 6.5 }] },
    ]);
  });

  test("says when the flood levels cannot be read", async () => {
    await setSource("floodLevels", null);
    expect((await watched()).levelsRead).toBe(false);
  });

  test("is for staff only, and refused past the hourly limit", async () => {
    expect((await browser(fetchApi).call("GET", "/desk/landslides")).status).toBe(401);
    const key = await hmacKey(bindings.settings.keyHmacSecret, "subject", "staff:staff-desk-1");
    const window = new Date(windowStart("clockHour", clock.now())).toISOString();
    await query`insert into rate_counter (limit_id, subject_key, window_start, count) values ('desk.read', ${key}, ${window}, 1200)
      on conflict (limit_id, subject_key, window_start) do update set count = excluded.count`;
    expect((await desk().call("GET", "/desk/landslides")).status).toBe(429);
    await query`delete from rate_counter where subject_key = ${key}`;
  });
});

describe("the note to watch the slopes", () => {
  const DOUBTED = { plausible: "unlikely", concerns: [] };
  const noteOf = async (ticket: string) =>
    deskReportSchema.parse((await desk().call("GET", `/desk/reports/${ticket}`)).json).slideNote;

  test("stands on a flood's report for three days, not on one that is doubted or not true, nor on other kinds", async () => {
    const ticket = await sent({ hazardType: "flood" });
    expect(await noteOf(ticket)).toMatchObject({ kind: "flood", until: { zone: "WIB" } });
    await query`update ticket set doubted = true where ticket_number = ${ticket}`;
    await query`insert into report_doubt (ticket_number, state, kind, hazard_group, first_ai, second_ai, ai_model, checked_at, entered_at)
      values (${ticket}, 'in', 'suspect', 'B', ${DOUBTED}, ${DOUBTED}, 'uji', ${new Date(clock.now())}, ${new Date(clock.now())})`;
    expect(await noteOf(ticket)).toBeNull();
    await query`delete from report_doubt where ticket_number = ${ticket}`;
    await query`update ticket set doubted = false, status = 'invalid' where ticket_number = ${ticket}`;
    expect(await noteOf(ticket)).toBeNull();
    await query`update ticket set status = 'seen' where ticket_number = ${ticket}`;
    clock.advance(3 * DAY_MS);
    expect(await noteOf(ticket)).toBeNull();
    expect(await noteOf(await sent())).toBeNull();
  });

  test("stands on a quake's report tied to one that shook its place hard", async () => {
    const ticket = await sent({ hazardType: "earthquake" });
    expect(await noteOf(ticket)).toBeNull();
    const [centre] = await query<{ lat: number; lon: number }>`
      select s.centre_lat as lat, s.centre_lon as lon from place_village_shape s
      join place_snapshot p on p.id = s.snapshot_id and p.active where s.code = ${VILLAGE}`;
    await putSignal("quakes", "quake", {
      key: "hard",
      startsAt: new Date(clock.now() - 600_000),
      point: centre as { lat: number; lon: number },
      value: { magnitude: 6.5, depthKm: 10, place: "Laut", felt: null, tsunami: null },
    });
    await desk().call("POST", `/desk/reports/${ticket}/quake`, { source: "quakes", key: "hard" });
    expect(await noteOf(ticket)).toMatchObject({ kind: "quake" });
  });
});
