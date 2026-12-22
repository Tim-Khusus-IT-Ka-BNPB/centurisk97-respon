import { beforeAll, describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import { edgeCache } from "../../adapters/cache/edgeCache";
import { caseListSchema } from "../../contract/cases";
import { deskReportSchema } from "../../contract/desk";
import { feedSchema } from "../../contract/publicFeed";
import { ERASE_AFTER_MS, erasePersonalData } from "../../services/cases";
import { browser, loseInserts, query, testBucket, testDatabase } from "../../testing/api";
import {
  bindings,
  clock,
  clockDay,
  DESK,
  evacuee,
  fetchApi,
  fields,
  findVillages,
  HOUSE,
  idOf,
  opened,
  photoForm,
  REGENCY,
  SHELTER,
  save,
  staff,
  tick,
  view,
} from "../../testing/cases";
import { api } from "../app";
import type { ApiBindings } from "../context";

vi.setConfig({ testTimeout: 90_000 });

beforeAll(findVillages);

describe("closing", () => {
  const VICTIM = {
    kind: "victim",
    values: {
      status: "missing",
      name: "Uji Hilang",
      age: 40,
      sex: "male",
      village: "Uji",
      contactName: "Uji",
      contactPhone: "none",
      lastSeenPlace: "Sungai",
      lastSeenOn: "2026-11-24",
      search: "searching",
    },
  };
  const close = async (fileId: string, endedOn: string, phone = staff(REGENCY), revision?: number) =>
    phone.call("POST", `/cases/${fileId}/close`, {
      endedOn,
      note: " Air surut ",
      revision: revision ?? (await view(fileId)).file.revision,
    });

  test("seals the totals and the state it ends in, with no personal value; BNPB accepts and the ticket closes", async () => {
    const { ticket, fileId } = await opened();
    await save(fileId, VICTIM);
    expect(fields(await close(fileId, "2026-11-23"))).toEqual(["endedOn"]);
    const member = await staff(REGENCY).call("POST", `/cases/${fileId}/members`, {
      name: "Uji Anggota",
      number: "0800 1111 0005",
    });
    expect((await close(fileId, clockDay(), browser(fetchApi))).status).toBe(401);
    expect((await close(fileId, clockDay(), staff(DESK))).status).toBe(403);
    const stale = await close(fileId, clockDay(), staff(REGENCY), 0);
    expect([stale.status, stale.error.error.code]).toEqual([409, "cases.changed"]);
    expect((await close(fileId, clockDay())).status).toBe(200);
    const sealed = await view(fileId);
    expect(sealed.file.status).toBe("proposed");
    expect(sealed.versions).toEqual([
      expect.objectContaining({
        version: 1,
        by: "BPBD Kabupaten Uji Satu, Petugas Uji",
        final: expect.objectContaining({
          status: "doneNoted",
          reasons: expect.arrayContaining([{ metric: "missing", value: 1 }]),
        }),
        closing: { endedOn: clockDay(), note: "Air surut" },
      }),
    ]);
    const [kept] = await query<{ body: unknown }>`select body from case_version where file_id = ${fileId}`;
    expect(JSON.stringify(kept?.body)).not.toContain("Uji Hilang");
    expect(kept?.body).toHaveProperty("recap");
    expect((await close(fileId, clockDay())).status).toBe(409);
    // BNPB finds it in the list of files and counted in its menu, until it accepts it.
    const waiting = async () =>
      ((await staff(DESK).call("GET", "/desk/summary")).json as { casesProposed: number }).casesProposed;
    const before = await waiting();
    expect(before).toBeGreaterThan(0);
    const listed = caseListSchema.parse((await staff(DESK).call("GET", "/desk/cases")).json).files;
    expect(listed.find((one) => one.id === fileId)).toMatchObject({ status: "proposed", regencyName: "Aceh Utara" });
    const inState = async (status: string) =>
      caseListSchema.parse((await staff(DESK).call("GET", `/desk/cases?status=${status}`)).json).files;
    expect((await inState("proposed")).every((one) => one.status === "proposed")).toBe(true);
    expect((await inState("proposed")).map((one) => one.id)).toContain(fileId);
    expect((await inState("open")).map((one) => one.id)).not.toContain(fileId);
    expect((await staff(DESK).call("GET", "/desk/cases?status=gone")).status).toBe(400);
    expect((await staff(REGENCY).call("POST", `/cases/${fileId}/accept`)).status).toBe(403);
    expect((await staff(DESK).call("POST", "/cases/0000000000000000/accept")).status).toBe(404);
    tick();
    expect((await staff(DESK).call("POST", `/cases/${fileId}/accept`)).status).toBe(200);
    expect((await view(fileId)).file.status).toBe("doneNoted");
    expect(await waiting()).toBe(before - 1);
    const report = deskReportSchema.parse((await staff(DESK).call("GET", `/desk/reports/${ticket}`)).json);
    expect(report.status).toBe("closed");
    expect(report.history.at(-1)).toMatchObject({ status: "closed", note: "Ditutup dari data lanjutan BPBD" });
    expect((await staff(DESK).call("POST", `/cases/${fileId}/accept`)).status).toBe(409);
    void member;
  });

  test("once closed it takes no new member and no new link, though a member can still be cut off", async () => {
    const { fileId } = await opened();
    const added = await staff(REGENCY).call("POST", `/cases/${fileId}/members`, {
      name: "Uji Anggota",
      number: "0800 1111 0009",
    });
    const memberId = (added.json as { memberId: string }).memberId;
    expect((await close(fileId, clockDay())).status).toBe(200);
    const late = await staff(REGENCY).call("POST", `/cases/${fileId}/members`, {
      name: "Uji Baru",
      number: "0800 1111 0008",
    });
    expect([late.status, late.error.error.code]).toEqual([409, "cases.closed"]);
    const renewed = await staff(REGENCY).call("POST", `/cases/${fileId}/members/${memberId}/link`);
    expect([renewed.status, renewed.error.error.code]).toEqual([409, "cases.closed"]);
    expect((await staff(REGENCY).call("POST", `/cases/${fileId}/members/${memberId}/remove`)).status).toBe(200);
  });

  test("ends done only with no one missing, no one displaced and nothing cut, each known", async () => {
    const { fileId } = await opened();
    for (const metric of ["missing", "displaced", "infrastructureCut"]) {
      const answer = await staff(REGENCY).call("POST", `/cases/${fileId}/nil`, {
        metric,
        nil: true,
        revision: (await view(fileId)).file.revision,
      });
      expect(answer.status, metric).toBe(200);
    }
    expect((await close(fileId, clockDay())).status).toBe(200);
    expect((await view(fileId)).versions[0]?.final.status).toBe("done");
    // Another desk accepts in the same moment: this one's batch loses and is told so.
    // A trigger takes no bound value: the file's id, 16 hex digits, goes in as text.
    const undo = await loseInserts(
      "accepted_meanwhile",
      "case_trail",
      `new.file_id = '${fileId}' and new.action = 'accept'`,
    );
    expect((await staff(DESK).call("POST", `/cases/${fileId}/accept`)).status).toBe(409);
    await undo();
    expect((await staff(DESK).call("POST", `/cases/${fileId}/accept`)).status).toBe(200);
    expect((await view(fileId)).file.status).toBe("done");
  });

  test("another BPBD account of the regency keeps a file it did not open, and closes it", async () => {
    const { fileId } = await opened();
    const second = staff(5);
    expect((await view(fileId, second)).access).toBe("lead");
    const added = await second.call("POST", `/cases/${fileId}/members`, {
      name: "Uji Rekan",
      number: "0800 1111 0011",
    });
    expect(added.status).toBe(200);
    expect((await close(fileId, clockDay(), second)).status).toBe(200);
    expect((await view(fileId)).file.status).toBe("proposed");
  });

  test("accepting the closing of a report already set aside leaves the report as it is", async () => {
    const { ticket, fileId } = await opened();
    const desk = staff(DESK);
    await desk.call("POST", `/desk/reports/${ticket}/view`);
    tick();
    const revision = deskReportSchema.parse((await desk.call("GET", `/desk/reports/${ticket}`)).json).revision;
    const setAside = await desk.call("POST", `/desk/reports/${ticket}/status`, {
      to: "invalid",
      note: "Laporan uji",
      revision,
    });
    expect(setAside.status).toBe(200);
    expect((await close(fileId, clockDay())).status).toBe(200);
    tick();
    expect((await desk.call("POST", `/cases/${fileId}/accept`)).status).toBe(200);
    const report = deskReportSchema.parse((await desk.call("GET", `/desk/reports/${ticket}`)).json);
    expect(report.status).toBe("invalid");
    expect(report.history.filter((one) => one.status === "closed")).toEqual([]);
  });

  test("the report BNPB's accepting closes is on the feed at once", async () => {
    const { fileId } = await opened();
    expect((await close(fileId, clockDay())).status).toBe(200);
    // A process that keeps the feed it reads.
    const keeping = { ...bindings, edge: edgeCache(clock) };
    const keepingApi = (request: Request) =>
      api.app.fetch(request, { ...keeping, db: testDatabase() } satisfies ApiBindings);
    const feed = async () => feedSchema.parse((await browser(keepingApi).call("GET", "/feed")).json);
    const before = await feed();
    const desk = browser(keepingApi);
    desk.cookies.set("seeded_session", (SEEDED_SESSIONS[DESK] as { token: string }).token);
    tick();
    expect((await desk.call("POST", `/cases/${fileId}/accept`)).status).toBe(200);
    const after = await feed();
    expect(after).not.toEqual(before);
    expect(after.entries[0]?.status).toBe("closed");
  });

  test("an accepted file opened again waits for a new closing, and its report stays closed", async () => {
    const { ticket, fileId } = await opened();
    expect((await close(fileId, clockDay())).status).toBe(200);
    tick();
    expect((await staff(DESK).call("POST", `/cases/${fileId}/accept`)).status).toBe(200);
    tick();
    expect((await staff(DESK).call("POST", `/cases/${fileId}/reopen`, { reason: "angka korban berubah" })).status).toBe(
      200,
    );
    expect((await view(fileId)).file.status).toBe("open");
    expect(await query`select accepted_at from case_file where id = ${fileId}`).toEqual([{ accepted_at: null }]);
    const report = deskReportSchema.parse((await staff(DESK).call("GET", `/desk/reports/${ticket}`)).json);
    expect(report.status).toBe("closed");
  });

  test("a reason and a member's name are held to their lengths", async () => {
    const { fileId } = await opened();
    const member = (name: string) =>
      staff(REGENCY).call("POST", `/cases/${fileId}/members`, { name, number: "0800 1111 0012" });
    expect(fields(await member("U".repeat(81)))).toEqual(["name"]);
    expect((await member("U".repeat(80))).status).toBe(200);
    expect((await close(fileId, clockDay())).status).toBe(200);
    const reopen = (reason: string) => staff(DESK).call("POST", `/cases/${fileId}/reopen`, { reason });
    expect(fields(await reopen("x".repeat(301)))).toEqual(["reason"]);
    expect((await reopen("x".repeat(300))).status).toBe(200);
  });

  test("BNPB opens a file again with its reason; its versions stay", async () => {
    const { fileId } = await opened();
    const reopen = (reason: string, phone = staff(DESK), id = fileId) =>
      phone.call("POST", `/cases/${id}/reopen`, { reason });
    expect((await reopen("salah tutup")).status).toBe(409);
    expect((await close(fileId, clockDay())).status).toBe(200);
    expect(fields(await reopen("x"))).toEqual(["reason"]);
    expect((await reopen("salah tutup", staff(REGENCY))).status).toBe(403);
    expect((await reopen("salah tutup", staff(DESK), "0000000000000000")).status).toBe(404);
    expect((await reopen("  korban hilang  ditemukan ")).status).toBe(200);
    expect((await view(fileId)).file.status).toBe("open");
    expect((await close(fileId, clockDay())).status).toBe(200);
    expect((await view(fileId)).versions.map((one) => one.version)).toEqual([1, 2]);
    const trail = await query<{ action: string; detail: string }>`
      select action, detail from case_trail where file_id = ${fileId} and action = 'reopen'`;
    expect(trail.map((one) => one.detail)).toEqual([{ reason: "korban hilang ditemukan" }]);
  });

  test("five years after its closing was accepted, a file's personal values, faces and photos of the missing go", async () => {
    const { fileId } = await opened();
    const shelter = idOf(await save(fileId, SHELTER));
    const person = idOf(await save(fileId, evacuee(shelter)));
    const missing = idOf(await save(fileId, VICTIM));
    const house = idOf(await save(fileId, HOUSE));
    const upload = (record: string, more: Record<string, string> = {}) => {
      tick();
      return staff(REGENCY).upload(`/cases/${fileId}/records/${record}/media`, photoForm(more));
    };
    expect((await upload(person, { face: "1" })).status).toBe(200);
    expect((await upload(missing)).status).toBe(200);
    expect((await upload(house)).status).toBe(200);
    await staff(REGENCY).call("POST", `/cases/${fileId}/members`, { name: "Uji Anggota", number: "0800 1111 0006" });
    expect((await close(fileId, clockDay())).status).toBe(200);
    expect((await staff(DESK).call("POST", `/cases/${fileId}/accept`)).status).toBe(200);
    const keys = await query<{
      object_key: string;
      record_id: string;
    }>`select object_key, record_id from case_media where file_id = ${fileId}`;
    expect(await erasePersonalData(bindings)).toBe(0);
    clock.advance(ERASE_AFTER_MS + 1000);
    expect(await erasePersonalData(bindings)).toBeGreaterThanOrEqual(1);
    const records = await query<{
      id: string;
      personal: unknown;
      data: unknown;
    }>`select id, personal, data from case_record where file_id = ${fileId}`;
    expect(records.map((one) => one.personal)).toEqual(records.map(() => ({})));
    expect(records.find((one) => one.id === house)?.data).toMatchObject({ damage: "heavy" });
    const left = await Promise.all(
      keys.map(async (one) => [one.record_id, (await testBucket().get(one.object_key)) !== null]),
    );
    expect(Object.fromEntries(left)).toEqual({ [person]: false, [missing]: false, [house]: true });
    const [member] = await query<{ number: string }>`select number from case_member where file_id = ${fileId}`;
    expect(member?.number).toBe("");
    const [trail] = await query<{
      detail: string;
    }>`select detail from case_trail where file_id = ${fileId} and action = 'erase'`;
    expect(trail?.detail).toEqual({ media: 2 });
    expect(await erasePersonalData(bindings)).toBe(0);
  });
});
