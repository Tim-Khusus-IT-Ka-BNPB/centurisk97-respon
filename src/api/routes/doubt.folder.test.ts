import pg from "pg";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { urlOf } from "../../../db/testServer.ts";
import { freshFromOthers } from "../../adapters/postgres/doubt";
import { deskEmergenciesSchema, deskGallerySchema } from "../../contract/desk";
import type { DraftBody } from "../../contract/draft";
import { copy } from "../../copy";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../../domain/time";
import { atomically, inTurn, sql } from "../../platform/database";
import { losesOnce, query, testDatabase } from "../../testing/api";
import {
  addNews,
  clock,
  data,
  decide,
  desk,
  doubt,
  emptyFolder,
  history,
  inFolder,
  NOBODY,
  on,
  own,
  type Phone,
  province,
  read,
  regency,
  reportFrom,
  run,
  said,
  signedIn,
  stored,
  tick,
  tickets,
  VILLAGE,
} from "../../testing/doubt";
import { exifDateTime } from "../../testing/jpegs";
import { cameraJpeg } from "../../testing/photoBase";
import { turn, walkTo } from "../../testing/walk";

vi.setConfig({ testTimeout: 120_000 });

beforeEach(emptyFolder);

describe("opening and working a report in the folder", () => {
  test("opening it is logged and changes nothing", async () => {
    const { ticket } = await inFolder();
    const bpbd = regency();
    tick();
    expect((await bpbd.call("POST", `/desk/reports/${ticket}/view`)).status).toBe(200);
    expect(await stored(ticket)).toMatchObject({ status: "new", doubted: true });
    const logged = await query<{ action: string }>`select action from staff_action where ticket_number = ${ticket}`;
    expect(logged).toEqual([{ action: "view" }]);
    clock.advance(HOUR_MS);
    await run();
    expect((await stored(ticket))?.doubted).toBe(true);
  });

  test("nothing but a decision is taken on it", async () => {
    const { ticket } = await inFolder();
    const revision = (await read(ticket)).revision;
    expect(await read(ticket, regency())).toMatchObject({ mayTake: false, nextStatuses: [] });
    for (const [account, path, body] of [
      [regency(), "replies", { text: "Kami segera ke lokasi" }],
      [regency(), "take", undefined],
      [regency(), "status", { to: "seen", note: "", revision }],
      [desk(), "assignment", { area: "12", revision }],
      [regency(), "checks", { result: "valid", note: "Sudah dicek di lokasi", boxes: {}, revision }],
      [regency(), "actions", { actions: [], otherAction: "Evakuasi" }],
    ] as const) {
      const refused = await account.call("POST", `/desk/reports/${ticket}/${path}`, body);
      expect([path, refused.status]).toEqual([path, 409]);
      expect(refused.error.error.code).toBe("ticket.doubted");
      expect(copy.has(refused.error.error.copyKey)).toBe(true);
    }
    expect((await read(ticket)).revision).toBe(revision);
  });

  test("its BPBD opens no follow-up file of it until it is a real report", async () => {
    const { ticket } = await inFolder();
    expect((await read(ticket, regency())).caseFile).toBeNull();
    expect((await regency().call("POST", `/desk/reports/${ticket}/case`)).status).toBe(404);
    expect(await query`select 1 from case_file where ticket_number = ${ticket}`).toEqual([]);
    expect((await decide(desk(), ticket, { decision: "real", reason: "news" })).status).toBe(200);
    expect((await read(ticket, regency())).caseFile).toEqual({ file: null, mayOpen: true });
    expect((await regency().call("POST", `/desk/reports/${ticket}/case`)).status).toBe(200);
  });

  test("another BPBD neither sees nor decides it", async () => {
    const { ticket } = await inFolder();
    expect((await province().call("GET", `/desk/reports/${ticket}`)).status).toBe(404);
    const { revision } = await read(ticket);
    const refused = await province().call("POST", `/desk/reports/${ticket}/doubt`, {
      decision: "real",
      reason: "news",
      revision,
    });
    expect(refused.status).toBe(404);
  });
});

describe("an officer's decision", () => {
  test("made a real report it is new from now, at the top, and says who knew and how", async () => {
    const { ticket, phone } = await inFolder();
    clock.advance(2 * DAY_MS);
    const newer = await reportFrom();
    const made = await decide(regency(), ticket, { decision: "real", reason: "reporterCall", note: "Sudah ditelepon" });
    expect(made.status, JSON.stringify(made.json)).toBe(200);
    expect(await stored(ticket)).toMatchObject({ status: "new", doubted: false });
    const list = await tickets(regency());
    expect(list.indexOf(ticket)).toBeLessThan(list.indexOf(newer.ticket));
    expect(list).toContain(ticket);
    // Among the new ones too, though the machine was least sure of it.
    const fresh = await tickets(regency(), "?status=new");
    expect(fresh.indexOf(ticket)).toBeLessThan(fresh.indexOf(newer.ticket));
    expect(await tickets(regency(), "?has=doubted")).not.toContain(ticket);
    // Under "Hari ini" too, though it was sent two days ago.
    expect(await tickets(regency(), "?period=today")).toContain(ticket);
    const report = await read(ticket);
    expect(report.doubt).toBeNull();
    expect(report.confirmed).toBe(true);
    expect((await read(newer.ticket)).confirmed).toBe(false);
    expect(report.doubtCase).toMatchObject({
      state: "released",
      decided: { by: expect.any(String), reason: "reporterCall", note: "Sudah ditelepon" },
    });
    expect(report.history.at(-1)).toMatchObject({
      event: "undoubted",
      status: "new",
      note: "Sudah ditelepon",
      detail: { reason: "reporterCall" },
    });
    // Its week in one status starts with the release.
    expect(report.overdue).toBe(false);
    expect(report.nextStatuses).toEqual([]);
    const told = await own(phone, ticket);
    expect(told.tracking.waiting).toBe(false);
    expect(told.news.items[0]).toMatchObject({ kind: "doubt", step: "accepted" });
    expect((await regency().call("POST", `/desk/reports/${ticket}/view`)).status).toBe(200);
    expect((await stored(ticket))?.status).toBe("seen");
    const logged = await query<{
      action: string;
    }>`select action from staff_action where ticket_number = ${ticket} order by id`;
    expect(logged.map((one) => one.action)).toEqual(["doubt", "view"]);
  });

  test("marked not true it says why to its reporter, and it can be opened again", async () => {
    const { ticket, phone } = await inFolder();
    const marked = await decide(desk(), ticket, {
      decision: "notTrue",
      reason: "bpbdCall",
      note: "BPBD sudah ke lokasi, tidak ada banjir",
    });
    expect(marked.status, JSON.stringify(marked.json)).toBe(200);
    expect(await stored(ticket)).toMatchObject({ status: "invalid", doubted: false });
    expect((await doubt(ticket))?.state).toBe("invalid");
    expect((await own(phone, ticket)).tracking.rejected?.reason).toBe("BPBD sudah ke lokasi, tidak ada banjir");
    expect(await tickets(desk(), "?status=invalid")).toContain(ticket);
    tick();
    const reopened = await desk().call("POST", `/desk/reports/${ticket}/status`, {
      to: "under_review",
      note: "Ada berita baru",
      revision: (await read(ticket)).revision,
    });
    expect(reopened.status).toBe(200);
  });

  test("names a reason, and a word where one is asked; the reporter's reason is never short", async () => {
    const { ticket } = await inFolder();
    for (const [body, field] of [
      [{ decision: "notTrue", reason: "", note: "Tidak ada kejadian" }, "reason"],
      [{ decision: "real", reason: "guess" }, "reason"],
      [{ decision: "real", reason: "other" }, "note"],
      [{ decision: "notTrue", reason: "news", note: "x" }, "note"],
    ] as const) {
      const refused = await decide(desk(), ticket, body);
      expect(refused.status).toBe(422);
      expect(refused.error.fields.map((one) => one.fieldId)).toEqual([field]);
    }
    expect((await stored(ticket))?.doubted).toBe(true);
  });

  test("is taken once: an old reading, a report out of the folder and a lost race are refused", async () => {
    const { ticket } = await inFolder();
    const old = await desk().call("POST", `/desk/reports/${ticket}/doubt`, {
      decision: "real",
      reason: "news",
      revision: (await read(ticket)).revision - 1,
    });
    expect([old.status, old.error.error.code]).toEqual([409, "ticket.changed"]);
    for (const decision of ["real", "notTrue"]) {
      const { revision } = await read(ticket);
      const db = losesOnce("set doubted = false", async () => {});
      const lost = await signedIn(2, on, db).call("POST", `/desk/reports/${ticket}/doubt`, {
        decision,
        reason: "news",
        note: "Tidak ada banjir di sana",
        revision,
      });
      expect([lost.status, lost.error.error.code]).toEqual([409, "ticket.changed"]);
      expect((await stored(ticket))?.doubted).toBe(true);
    }
    expect((await decide(desk(), ticket, { decision: "real", reason: "news" })).status).toBe(200);
    const again = await decide(desk(), ticket, { decision: "notTrue", reason: "news", note: "Tidak ada banjir" });
    expect([again.status, again.error.error.code]).toEqual([409, "ticket.transitionRefused"]);
  });

  test("starts the BPBD's time to answer when it is made a real report", async () => {
    const { ticket } = await inFolder();
    const month = new Date(clock.now()).toISOString().slice(0, 7);
    const figures = async () => {
      const { responseRows } = await import("../../adapters/postgres/taker");
      const from = new Date(`${month}-01T00:00:00Z`);
      return responseRows(testDatabase(), new Date(from.getTime() - DAY_MS), new Date(from.getTime() + 32 * DAY_MS));
    };
    const before = (await figures()).length;
    clock.advance(DAY_MS);
    await decide(desk(), ticket, { decision: "real", reason: "news" });
    const rows = await figures();
    expect(rows).toHaveLength(before + 1);
    expect(rows.some((one) => Math.abs(one.sentMs - clock.now()) < MINUTE_MS)).toBe(true);
  });
});

describe("what comes to a report in the folder", () => {
  test("the sender's own word never moves it: only a photo taken at its place is data baru", async () => {
    const waiting = await inFolder();
    const { ticket, phone } = await inFolder();
    await addNews(phone, ticket, said(phone, "ada 12 keluarga terdampak"));
    expect((await doubt(ticket))?.fresh_kinds).toEqual([]);
    expect(await stored(ticket)).toMatchObject({ status: "new", doubted: true });
    const photoOn = (point: { lat: number; lon: number } | null) => async (draft: DraftBody) => {
      tick();
      const step = await phone.call(
        "POST",
        `/drafts/${draft.draftId}/turns`,
        turn(draft, { kind: "editGroup", groupId: "photos" }),
      );
      expect(step.status, JSON.stringify(step.json)).toBe(200);
      const picture = cameraJpeg({ make: "Uji", model: "Kamera", dateTime: exifDateTime(clock.now() - 20_000, 420) });
      const form = new FormData();
      form.set("photo", new File([new Uint8Array(picture)], "foto.jpg", { type: "image/jpeg" }));
      form.set("revision", String(step.draft.revision));
      form.set("turnKey", crypto.randomUUID());
      if (point !== null) {
        form.set("lat", String(point.lat));
        form.set("lon", String(point.lon));
        form.set("accuracy", "12");
        form.set("readAt", String(clock.now()));
      }
      const added = await phone.upload(`/drafts/${draft.draftId}/photos`, form);
      expect(added.status, JSON.stringify(added.json)).toBe(200);
      tick();
      const done = await phone.call(
        "POST",
        `/drafts/${draft.draftId}/turns`,
        turn(added.draft, { optionIds: ["continue"] }),
      );
      expect(done.status, JSON.stringify(done.json)).toBe(200);
      return done.draft;
    };
    // A photo with no place on it proves nothing either.
    await addNews(phone, ticket, photoOn(null));
    expect((await doubt(ticket))?.fresh_kinds).toEqual([]);
    const [here] = await query<{ lat: number; lon: number }>`
      select s.centre_lat as lat, s.centre_lon as lon from place_village_shape s
      join place_snapshot p on p.id = s.snapshot_id and p.active where s.code = ${VILLAGE}`;
    await addNews(phone, ticket, photoOn(here as { lat: number; lon: number }));
    expect((await doubt(ticket))?.fresh_kinds).toEqual(["photo"]);
    expect(await stored(ticket)).toMatchObject({ status: "new", doubted: true });
    const list = await tickets(desk(), "?has=doubted");
    expect(list.indexOf(ticket)).toBeLessThan(list.indexOf(waiting.ticket));
    const gallery = deskGallerySchema.parse((await desk().call("GET", "/desk/photos")).json);
    expect(gallery.photos.map((one) => one.ticketNumber)).not.toContain(ticket);
  });

  test("another phone telling of the same there is data baru", async () => {
    const { ticket } = await inFolder();
    const district = VILLAGE.slice(0, 8);
    await query`update report set district_code = ${district} where ticket_number = ${ticket}`;
    const { ticket: other } = await reportFrom();
    expect((await doubt(ticket))?.fresh_kinds).toEqual(["otherPhone"]);
    expect((await stored(ticket))?.doubted).toBe(true);
    expect(other).not.toBe(ticket);
  });

  test("phones telling of the same in one moment take the folder's reports in one order, each told once", async () => {
    const [first, second] = [(await inFolder()).ticket, (await inFolder()).ticket].sort() as [string, string];
    const district = "00.99.99";
    await query`update report set district_code = ${district} where ticket_number in (${first}, ${second})`;
    // Written last, the first now lies behind the second.
    await query`update report_doubt set note = note where ticket_number = ${first}`;
    const [{ hazard, name }] = (await query`
      select hazard_type as hazard, current_database() as name from report where ticket_number = ${first}`) as [
      { hazard: string; name: string },
    ];
    const tell = (key: string, waitMs = 0) => {
      const report = { hazardType: hazard, districtCode: district, sender: { subject: "device", key } as const };
      const at = new Date(clock.now());
      return atomically(testDatabase(), [
        inTurn(key),
        // Read as they lie on the disk, which is the order a big table would give them in.
        sql`select set_config('lock_timeout', ${String(waitMs)}, true), set_config('enable_indexscan', 'off', true),
          set_config('enable_bitmapscan', 'off', true)`,
        freshFromOthers(report, new Date(at.getTime() - DAY_MS), at),
      ]);
    };
    const versions = () => query`select ticket_number, xmin::text as written from report_doubt order by ticket_number`;
    const other = new pg.Client({ connectionString: urlOf(name) });
    await other.connect();
    try {
      await other.query("begin");
      await other.query(`update report_doubt set fresh_kinds = '["data"]' where ticket_number = $1`, [first]);
      const waiting = tell("one");
      await vi.waitFor(async () => {
        const blocked = await query`select 1 from pg_stat_activity
          where datname = ${name} and wait_event_type = 'Lock'`;
        expect(blocked).not.toEqual([]);
      });
      // While it waits for the first it holds nothing of the second, so nobody waits for it in a circle.
      expect(await query`select 1 from report_doubt where ticket_number = ${second} for update nowait`).toHaveLength(1);
      await other.query("commit");
      expect(await waiting).not.toBeNull();
      // Beside what came to it while this waited.
      expect((await doubt(first))?.fresh_kinds).toEqual(["data", "otherPhone"]);
      expect((await doubt(second))?.fresh_kinds).toEqual(["otherPhone"]);
      // Told once, neither is written again, nor waited for.
      const before = await versions();
      await other.query("begin");
      await other.query("select 1 from report_doubt for update");
      expect(await tell("two", 2000)).not.toBeNull();
      await other.query("rollback");
      expect(await versions()).toEqual(before);
    } finally {
      await other.end();
    }
  });

  test("a life told at risk takes it out at once and rings, until an officer opens it", async () => {
    const { ticket, phone } = await inFolder();
    // Opening it in the folder is no opening of what comes later.
    await desk().call("POST", `/desk/reports/${ticket}/view`, {});
    await addNews(phone, ticket, said(phone, "dua orang meninggal"));
    expect(await stored(ticket)).toMatchObject({
      status: "new",
      doubted: false,
      triage_tier: "darurat",
      emergency: null,
    });
    expect((await doubt(ticket))?.state).toBe("left");
    const ringing = async (account: Phone) =>
      deskEmergenciesSchema.parse((await account.call("GET", "/desk/emergencies")).json).emergencies;
    for (const account of [desk(), regency()]) {
      expect((await ringing(account)).find((one) => one.ticketNumber === ticket)?.alarm).toBe("news");
      expect(await tickets(account)).toContain(ticket);
    }
    expect((await read(ticket)).triage.reasons).toContain("lifeAtRisk");
    expect((await read(ticket)).doubtCase).toMatchObject({ state: "left", decided: { by: null, reason: null } });
    expect((await history(ticket)).map((one) => one.event)).toEqual([null, "doubted", "followUp", "undoubted"]);
    await desk().call("POST", `/desk/reports/${ticket}/view`, {});
    expect((await ringing(regency())).map((one) => one.ticketNumber)).not.toContain(ticket);
    expect((await stored(ticket))?.status).toBe("seen");
  });

  test("victims told with no number take it out and ring too", async () => {
    const { ticket, phone } = await inFolder();
    await addNews(phone, ticket, async (draft) => {
      const path = `/drafts/${draft.draftId}/turns`;
      tick();
      const group = await phone.call("POST", path, turn(draft, { kind: "editGroup", groupId: "victims" }));
      tick();
      const yes = await phone.call("POST", path, turn(group.draft, { optionIds: ["yes"] }));
      return (await walkTo(phone, yes.draft, VILLAGE, { tick, overrides: NOBODY })).draft;
    });
    expect(await stored(ticket)).toMatchObject({ doubted: false, triage_tier: "darurat" });
    const ringing = deskEmergenciesSchema.parse((await desk().call("GET", "/desk/emergencies")).json).emergencies;
    expect(ringing.find((one) => one.ticketNumber === ticket)?.alarm).toBe("news");
  });

  test("a life told at risk before it goes in keeps it out", async () => {
    const { ticket, phone } = await reportFrom();
    data.says.away = true;
    await run();
    await addNews(phone, ticket, said(phone, "dua orang meninggal"));
    expect((await stored(ticket))?.emergency).toBeNull();
    data.says.away = false;
    await run();
    expect(await doubt(ticket)).toBeUndefined();
    expect((await stored(ticket))?.doubted).toBe(false);
    expect(await query`select level from ticket where ticket_number = ${ticket}`).toEqual([{ level: "diragukan" }]);
  });
});
