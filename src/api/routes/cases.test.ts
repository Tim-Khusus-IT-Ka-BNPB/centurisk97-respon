import { beforeAll, describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import { caseListSchema } from "../../contract/cases";
import { deskReportSchema } from "../../contract/desk";
import { browser, loseInserts, query, racing } from "../../testing/api";
import {
  bindings,
  DESK,
  evacuee,
  fetchApi,
  fields,
  findVillages,
  HOUSE,
  idOf,
  opened,
  type Phone,
  PROVINCE,
  REGENCY,
  SHELTER,
  save,
  sent,
  staff,
  sumut,
  tick,
  view,
} from "../../testing/cases";
import { api } from "../app";
import type { ApiBindings } from "../context";

vi.setConfig({ testTimeout: 90_000 });

beforeAll(findVillages);

describe("a follow-up file", () => {
  test("is offered on the report's desk page to the BPBD of its regency, and named there once open", async () => {
    const ticket = await sent();
    const desk = async (index: number) =>
      deskReportSchema.parse((await staff(index).call("GET", `/desk/reports/${ticket}`)).json).caseFile;
    expect(await desk(REGENCY)).toEqual({ file: null, mayOpen: true });
    expect(await desk(DESK)).toBeNull();
    const { fileId } = (await staff(REGENCY).call("POST", `/desk/reports/${ticket}/case`)).json as { fileId: string };
    expect(await desk(REGENCY)).toEqual({ file: { id: fileId, status: "open" }, mayOpen: true });
    expect(await desk(DESK)).toEqual({ file: { id: fileId, status: "open" }, mayOpen: false });
    // A file of another regency, as a desk might see it, is not named.
    await query`update case_file set regency_code = '11.09' where id = ${fileId}`;
    expect(await desk(REGENCY)).toBeNull();
  });

  test("follows the report to the regency BPBD Pusdalops gives it to, and is never a province's to keep", async () => {
    const give = async (ticket: string, area: string) => {
      tick();
      const revision = deskReportSchema.parse((await staff(DESK).call("GET", `/desk/reports/${ticket}`)).json).revision;
      return staff(DESK).call("POST", `/desk/reports/${ticket}/assignment`, { area, revision });
    };
    const caseOf = async (index: number, ticket: string) =>
      deskReportSchema.parse((await staff(index).call("GET", `/desk/reports/${ticket}`)).json).caseFile;
    const { ticket, fileId } = await opened();
    const toProvince = await give(ticket, "12");
    expect([toProvince.status, toProvince.error.fields[0]?.copyKey]).toEqual([422, "fieldError.area.caseFile"]);
    expect((await view(fileId)).access).toBe("lead");
    const elsewhere = sumut.slice(0, 5);
    expect((await give(ticket, elsewhere)).status).toBe(200);
    expect((await staff(REGENCY).call("GET", `/cases/${fileId}`)).status).toBe(404);
    expect((await view(fileId, staff(PROVINCE))).access).toBe("province");
    const listed = await staff(PROVINCE).call("GET", "/desk/cases");
    expect(caseListSchema.parse(listed.json).files.map((one) => one.id)).toContain(fileId);
    expect(await caseOf(DESK, ticket)).toEqual({ file: { id: fileId, status: "open" }, mayOpen: false });

    // A report of another regency given here: this BPBD may open its file, and keeps it.
    const theirs = await sent(sumut);
    expect((await staff(REGENCY).call("POST", `/desk/reports/${theirs}/case`)).status).toBe(404);
    expect((await give(theirs, "11.08")).status).toBe(200);
    expect(await caseOf(REGENCY, theirs)).toEqual({ file: null, mayOpen: true });
    const opening = await staff(REGENCY).call("POST", `/desk/reports/${theirs}/case`);
    expect((await view((opening.json as { fileId: string }).fileId)).file.regencyCode).toBe("11.08");
  });

  test("is not opened for a report given on in the same moment, nor a report given to a province while one opens", async () => {
    const raceWith = (text: string, first: () => Promise<unknown>) => {
      let done = false;
      const raced = racing(async (texts) => {
        if (!done && texts.some((one) => one.includes(text))) {
          done = true;
          await first();
        }
        return "pass";
      });
      return (index: number) => {
        const phone = browser((request) => api.app.fetch(request, { ...bindings, db: raced } satisfies ApiBindings));
        phone.cookies.set("seeded_session", (SEEDED_SESSIONS[index] as { token: string }).token);
        return phone;
      };
    };
    const ticket = await sent();
    const elsewhere = sumut.slice(0, 5);
    const opening = raceWith(
      "insert into case_file",
      () => query`update ticket set assigned_area = ${elsewhere} where ticket_number = ${ticket}`,
    );
    expect((await opening(REGENCY).call("POST", `/desk/reports/${ticket}/case`)).status).toBe(404);
    expect(await query`select 1 from case_file where ticket_number = ${ticket}`).toEqual([]);

    const other = await sent();
    const revision = deskReportSchema.parse((await staff(DESK).call("GET", `/desk/reports/${other}`)).json).revision;
    const giving = raceWith(
      "update ticket set assigned_area",
      () => query`insert into case_file (id, ticket_number, regency_code, opened_by, opened_at)
        values ('abcd000000000001', ${other}, '11.08', 'BPBD Uji', now())`,
    );
    tick();
    const given = await giving(DESK).call("POST", `/desk/reports/${other}/assignment`, { area: "12", revision });
    expect(given.status).toBe(409);
    expect(await query`select assigned_area from ticket where ticket_number = ${other}`).toEqual([
      { assigned_area: "11.08" },
    ]);
  });

  test("is opened once from a report by the BPBD of its regency", async () => {
    const { ticket, fileId } = await opened();
    expect((await staff(REGENCY).call("POST", `/desk/reports/${ticket}/case`)).json).toEqual({ fileId });
    const bnpb = await staff(DESK).call("POST", `/desk/reports/${ticket}/case`);
    expect([bnpb.status, bnpb.error.error.code]).toEqual([403, "desk.notAllowed"]);
    expect((await staff(PROVINCE).call("POST", `/desk/reports/${ticket}/case`)).status).toBe(404);
    const listed = (phone: Phone) => phone.call("GET", "/desk/cases").then((one) => caseListSchema.parse(one.json));
    expect((await listed(staff(REGENCY))).files.map((one) => one.id)).toContain(fileId);
    expect((await listed(staff(DESK))).files.map((one) => one.id)).toContain(fileId);
    expect((await listed(staff(PROVINCE))).files.map((one) => one.id)).not.toContain(fileId);
    const file = await view(fileId);
    expect(file).toMatchObject({
      file: { ticketNumber: ticket, regencyCode: "11.08", status: "open", fields: {}, nil: [] },
      access: "lead",
      day: "2026-11-24",
      records: [],
      members: [],
    });
    expect(file.final.status).toBe("doneNoted");
  });

  test("holds records numbered per kind, each checked, with its flags, photos still to take and totals", async () => {
    const { fileId } = await opened();
    const house = await save(fileId, HOUSE);
    expect(house.status, JSON.stringify(house.json)).toBe(200);
    expect((await save(fileId, HOUSE)).status).toBe(200);
    const wrong = await save(fileId, {
      kind: "house",
      values: { ...HOUSE.values, damage: "total", people: undefined },
    });
    expect([wrong.status, fields(wrong)]).toEqual([422, ["damage", "people"]]);
    expect(wrong.error.fields[0]).toMatchObject({ copyKey: "fieldError.case.value" });
    const file = await view(fileId);
    expect(file.records.map((one) => [one.kind, one.seq])).toEqual([
      ["house", 1],
      ["house", 2],
    ]);
    expect(file.records[0]).toMatchObject({
      id: idOf(house),
      personal: { headOfFamily: "Uji Satu" },
      flags: ["noPoint"],
      missingPhotos: { photo: 2, face: 0 },
      revision: 0,
      by: "BPBD Kabupaten Uji Satu, Petugas Uji",
    });
    expect(file.recap).toMatchObject({ housesHeavy: 2, housesFlooded: 2, dead: null });
    expect(file.filled).toEqual(expect.arrayContaining(["housesHeavy", "housesFlooded"]));
    // A typed point, the same twice, is flagged as one place.
    const placed = await save(fileId, { ...HOUSE, point: { lat: 5.1, lon: 97.2 } });
    await save(fileId, { ...HOUSE, point: { lat: 5.1, lon: 97.2 } });
    const again = (await view(fileId)).records.find((one) => one.id === idOf(placed));
    expect(again).toMatchObject({ point: { lat: 5.1, lon: 97.2 }, flags: ["samePoint"] });
  });

  test("ties an evacuee to a shelter and a head of family of its own file", async () => {
    const { fileId } = await opened();
    const other = await opened();
    const shelter = idOf(await save(fileId, SHELTER));
    const elsewhere = idOf(await save(other.fileId, SHELTER));
    const head = await save(fileId, evacuee(shelter));
    expect(head.status, JSON.stringify(head.json)).toBe(200);
    const child = await save(
      fileId,
      evacuee(shelter, { name: "Uji Tiga", age: 8, head: idOf(head), phone: undefined, nik: undefined }),
    );
    expect(child.status, JSON.stringify(child.json)).toBe(200);
    const astray = await save(fileId, evacuee(elsewhere, { head: "fedcba9876543210" }));
    expect(fields(astray)).toEqual(["head", "shelter"].sort().reverse());
    const file = await view(fileId);
    expect(file.recap).toMatchObject({ displaced: 2, displacedAdultFemale: 1, displacedChildFemale: 1 });
    expect(file.records.find((one) => one.id === idOf(head))).toMatchObject({
      flags: [],
      missingPhotos: { photo: 0, face: 1 },
      personal: { name: "Uji Dua", phone: "+6280000000001", nik: "3201010101010001" },
    });
    const twin = await save(fileId, evacuee(shelter, { name: "Uji Kembar" }));
    expect((await view(fileId)).records.find((one) => one.id === idOf(twin))?.flags).toEqual(["sameNik"]);
    // A need tied to a shelter of another file is refused.
    const need = {
      kind: "need",
      values: { shelter: elsewhere, item: "water", amount: 10, unit: "galon", urgent: true },
    };
    expect(fields(await save(fileId, need))).toEqual(["shelter"]);
  });

  test("a record is changed from the revision read, or set aside with its reason; a resend is one record", async () => {
    const { fileId } = await opened();
    const house = idOf(await save(fileId, HOUSE));
    await save(fileId, SHELTER);
    const change = (body: object) => staff(REGENCY).call("POST", `/cases/${fileId}/records/${house}`, body);
    const changed = await change({ values: { ...HOUSE.values, damage: "light" }, revision: 0 });
    expect(changed.status, JSON.stringify(changed.json)).toBe(200);
    const stale = await change({ values: HOUSE.values, revision: 0 });
    expect([stale.status, stale.error.error.code]).toEqual([409, "cases.changed"]);
    expect(fields(await change({ values: { ...HOUSE.values, people: -1 }, revision: 1 }))).toEqual(["people"]);
    const moved = await change({ values: HOUSE.values, point: { lat: 5.2, lon: 97.3 }, revision: 1 });
    expect(moved.status).toBe(200);
    expect((await view(fileId)).records[0]).toMatchObject({
      revision: 2,
      point: { lat: 5.2, lon: 97.3 },
      data: { damage: "heavy" },
    });
    const unknown = await staff(REGENCY).call("POST", `/cases/${fileId}/records/0123456789abcdef`, {
      values: HOUSE.values,
      revision: 0,
    });
    expect(unknown.status).toBe(404);
    const cancel = (reason: string, id = house) =>
      staff(REGENCY).call("POST", `/cases/${fileId}/records/${id}/cancel`, { reason });
    expect(fields(await cancel("x"))).toEqual(["reason"]);
    expect((await cancel("  salah   ketik ")).status).toBe(200);
    expect((await cancel("salah ketik lagi")).status).toBe(404);
    const file = await view(fileId);
    expect(file.records[0]).toMatchObject({ cancelledReason: "salah ketik" });
    expect(file.recap.housesHeavy).toBeNull();
    const first = await save(fileId, { ...HOUSE, clientId: "phone-0001" });
    const again = await save(fileId, { ...HOUSE, clientId: "phone-0001" });
    expect(idOf(again)).toBe(idOf(first));
    expect((await view(fileId)).records).toHaveLength(3);
    // BNPB reads a file but never fills it.
    expect(
      (await staff(DESK).call("POST", `/cases/${fileId}/records/${house}`, { values: HOUSE.values, revision: 3 }))
        .status,
    ).toBe(403);
    expect(
      (await staff(DESK).call("POST", `/cases/${fileId}/records/${house}/cancel`, { reason: "salah" })).status,
    ).toBe(403);
  });

  test("a record lost to a closing in the same moment is told the file is closed", async () => {
    const { fileId } = await opened();
    // The closing wins between the check and the write: the batch's own guard refuses it.
    const undo = await loseInserts("closed_meanwhile", "case_record", "new.by_label = 'Uji Ras'");
    const added = await staff(REGENCY).call("POST", `/cases/${fileId}/members`, {
      name: "Uji Ras",
      number: "0800 1111 0009",
    });
    const member = browser(fetchApi);
    await member.call("POST", `/case-links/${(added.json as { link: string }).link.slice(-32)}`);
    const lost = await save(fileId, HOUSE, member);
    expect([lost.status, lost.error.error.code]).toEqual([409, "cases.closed"]);
    await undo();
  });

  test("marks a metric none apart from not recorded, and a record of it drops the mark", async () => {
    const { fileId } = await opened();
    const nil = async (metric: string, value: boolean) =>
      staff(REGENCY).call("POST", `/cases/${fileId}/nil`, {
        metric,
        nil: value,
        revision: (await view(fileId)).file.revision,
      });
    expect((await nil("dead", true)).status).toBe(200);
    expect((await nil("dead", true)).status).toBe(200);
    expect((await view(fileId)).recap.dead).toBe(0);
    expect((await view(fileId)).file.nil).toEqual(["dead"]);
    expect(fields(await nil("colour", true))).toEqual(["metric"]);
    await save(fileId, HOUSE);
    expect(fields(await nil("housesHeavy", true))).toEqual(["metric"]);
    expect((await nil("housesHeavy", false)).status).toBe(200);
    const victim = {
      kind: "victim",
      values: {
        status: "dead",
        name: "Uji",
        age: 40,
        sex: "male",
        village: "Uji",
        contactName: "Uji",
        contactPhone: "none",
      },
    };
    expect((await save(fileId, victim)).status).toBe(200);
    expect((await view(fileId)).file.nil).toEqual([]);
    expect((await view(fileId)).recap.dead).toBe(1);
    const stale = await staff(REGENCY).call("POST", `/cases/${fileId}/nil`, {
      metric: "missing",
      nil: true,
      revision: 0,
    });
    expect([stale.status, stale.error.error.code]).toEqual([409, "cases.changed"]);
  });

  test("keeps the file's own values as a patch from the revision read", async () => {
    const { fileId } = await opened();
    const set = async (value: unknown, revision?: number) =>
      staff(REGENCY).call("POST", `/cases/${fileId}/fields`, {
        fields: value,
        revision: revision ?? (await view(fileId)).file.revision,
      });
    expect((await set({ emergencyStatus: "emergencyResponse", post: { name: "Posko Uji" } })).status).toBe(200);
    expect((await set({ post: { phone: "0645123456" } })).status).toBe(200);
    expect((await view(fileId)).file.fields).toEqual({
      emergencyStatus: "emergencyResponse",
      post: { name: "Posko Uji", phone: "0645123456" },
    });
    expect(fields(await set({ emergencyStatus: "panic", decreeDate: "2026-12-01" }))).toEqual([
      "emergencyStatus",
      "decreeDate",
    ]);
    const stale = await set({ efforts: "Evakuasi" }, 0);
    expect([stale.status, stale.error.error.code]).toEqual([409, "cases.changed"]);
  });
});
