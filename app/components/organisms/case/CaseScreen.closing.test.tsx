import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { CaseView } from "../../../../src/contract/cases";
import type { ErrorEnvelope } from "../../../../src/contract/errors";
import { CASE_VIEW } from "../../../testing/cases";
import { never, renderPage } from "../../../testing/render";
import { type CaseAnswered, CaseScreen } from "./CaseScreen";

const NOTHING: CaseAnswered = { envelope: null, typed: null, link: null, revealed: null };
const draw = (
  view: CaseView = CASE_VIEW,
  tab: { kind: CaseView["records"][number]["kind"]; editing: string | null } = { kind: "house", editing: null },
  answered: CaseAnswered = NOTHING,
  entry = "/cases/f000000000000001",
) =>
  renderPage(<CaseScreen view={view} tab={tab} answered={answered} />, {
    path: "/cases/:fileId",
    entry,
    action: never,
  });
const _envelope = (code: ErrorEnvelope["error"]["code"], fields: ErrorEnvelope["fields"] = []): ErrorEnvelope => ({
  error: { code, copyKey: `error.${code}`, params: {} },
  fields,
  retryAt: { utc: new Date(Date.now() + 20 * 60_000).toISOString(), zone: "WIB" },
  draft: null,
});
const fields = (form: HTMLFormElement) =>
  Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, String(value)]));

describe("what is being saved", () => {
  test("each form says so while it is posted", async () => {
    const quiet = { ...CASE_VIEW, file: { ...CASE_VIEW.file, fields: {} }, members: [] };
    const view = draw(quiet, { kind: "shelter", editing: "b000000000000001" });
    const [shelter] = (await screen.findAllByRole("article")) as [HTMLElement];
    expect(within(shelter).getByText("Tidak")).toBeTruthy();
    expect(within(shelter).getByText("Meunasah Uji")).toBeTruthy();
    expect((screen.getByLabelText("Butuh air") as unknown as HTMLSelectElement).value).toBe("no");
    expect((screen.getByLabelText("Nama posko") as HTMLInputElement).value).toBe("");
    expect(screen.getByText("Belum ada anggota tim.")).toBeTruthy();
    fireEvent.change(within(shelter).getByLabelText("Alasan pembatalan"), { target: { value: "salah ketik" } });
    fireEvent.click(within(shelter).getByRole("button", { name: "Batalkan data ini" }));
    expect(await within(shelter).findByText("Menyimpan...")).toBeTruthy();
    view.unmount();
    const fields = draw(CASE_VIEW, { kind: "house", editing: null });
    fireEvent.click(
      within(await screen.findByRole("region", { name: "Status penanganan" })).getByRole("button", { name: "Simpan" }),
    );
    expect(await screen.findByText("Menyimpan...")).toBeTruthy();
    fields.unmount();
    const member = draw(CASE_VIEW, { kind: "house", editing: null });
    fireEvent.click(await screen.findByRole("button", { name: "Tambah anggota" }));
    expect(await screen.findByText("Menyimpan...")).toBeTruthy();
    member.unmount();
    const renew = draw(CASE_VIEW, { kind: "house", editing: null });
    const [first] = await screen.findAllByRole("button", { name: "Tautan baru" });
    fireEvent.click(first as HTMLElement);
    expect(await screen.findByText("Menyimpan...")).toBeTruthy();
    renew.unmount();
    const remove = draw(CASE_VIEW, { kind: "house", editing: null });
    const [cut] = await screen.findAllByRole("button", { name: "Cabut" });
    fireEvent.click(cut as HTMLElement);
    expect(await screen.findByText("Menyimpan...")).toBeTruthy();
    remove.unmount();
    draw(CASE_VIEW, { kind: "house", editing: "a000000000000001" });
    const [house] = (await screen.findAllByRole("article")) as [HTMLElement];
    expect((screen.getByLabelText("Lintang") as HTMLInputElement).value).toBe("5.1");
    expect(within(house).getByRole("button", { name: "Unggah foto" })).toBeTruthy();
  });

  test("a record with nothing to flag has no chips", async () => {
    const clean = {
      ...CASE_VIEW,
      records: [
        { ...(CASE_VIEW.records[0] as CaseView["records"][number]), flags: [], missingPhotos: { photo: 0, face: 0 } },
      ],
    };
    draw(clean, { kind: "house", editing: null });
    const [house] = (await screen.findAllByRole("article")) as [HTMLElement];
    expect(within(house).queryByRole("list", { name: "Foto" })).toBeNull();
  });
});

describe("closing the file", () => {
  const VERSION = {
    version: 1,
    at: { utc: "2026-11-26T03:00:00.000Z", zone: "WIB" as const },
    by: "Petugas Uji",
    fingerprint: "a".repeat(64),
    final: { status: "doneNoted" as const, reasons: [{ metric: "missing", value: 2 }], notRecorded: [] },
    closing: { endedOn: "2026-11-26", note: "Air surut" },
  };

  test("its keeper is asked if the event ended, shown what keeps it noted, and closes it", async () => {
    draw(CASE_VIEW, { kind: "house", editing: null }, NOTHING, "/cases/f000000000000001?saved=close");
    expect((await screen.findByText("Berkas ditutup dan menunggu diterima BNPB.")).getAttribute("role")).toBe("status");
    const closing = await screen.findByRole("region", { name: "Kejadian sudah selesai?" });
    expect(within(closing).getByText(/selesai dengan catatan/)).toBeTruthy();
    expect(within(closing).getByText("Hilang: belum didata")).toBeTruthy();
    expect((within(closing).getByLabelText("Tanggal kejadian selesai") as HTMLInputElement).value).toBe("2026-11-24");
    const close = within(closing).getByRole("button", { name: "Tutup berkas" });
    expect(fields(close.closest("form") as HTMLFormElement)).toMatchObject({ intent: "close", revision: "3" });
    fireEvent.click(close);
    expect(await within(closing).findByText("Menyimpan...")).toBeTruthy();
  });

  test("a clean preview says so; a team member is told who closes", async () => {
    const clean = { ...CASE_VIEW, final: { status: "done" as const, reasons: [], notRecorded: [] } };
    const view = draw(clean, { kind: "house", editing: null });
    expect(await screen.findByText(/Bila ditutup hari ini: selesai\./)).toBeTruthy();
    view.unmount();
    draw({ ...CASE_VIEW, access: "team" }, { kind: "house", editing: null });
    expect(await screen.findByText("Berkas ditutup oleh BPBD kabupaten/kota yang mengelolanya.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tutup berkas" })).toBeNull();
  });

  test("BNPB accepts a proposed closing or opens it again; each version is listed", async () => {
    const proposed: CaseView = {
      ...CASE_VIEW,
      access: "bnpb",
      file: { ...CASE_VIEW.file, status: "proposed" },
      versions: [VERSION],
    };
    const view = draw(proposed, { kind: "house", editing: null });
    const closing = await screen.findByRole("region", { name: "Menunggu diterima BNPB" });
    const accept = within(closing).getByRole("button", { name: "Terima penutupan" });
    fireEvent.click(accept);
    expect(await within(closing).findByText("Menyimpan...")).toBeTruthy();
    view.unmount();
    const again = draw(proposed, { kind: "house", editing: null });
    const reopen = await screen.findByRole("button", { name: "Buka lagi" });
    fireEvent.change(screen.getByLabelText("Alasan membuka lagi"), { target: { value: "salah tutup" } });
    fireEvent.click(reopen);
    expect(await screen.findByText("Menyimpan...")).toBeTruthy();
    again.unmount();
    const done: CaseView = {
      ...proposed,
      file: { ...proposed.file, status: "done" },
      versions: [
        {
          ...VERSION,
          closing: { endedOn: "2026-11-26", note: null },
          final: { status: "done", reasons: [], notRecorded: [] },
        },
      ],
    };
    draw(done, { kind: "house", editing: null });
    const versions = await screen.findByRole("list", { name: "Versi beku" });
    expect(within(versions).getByText("Versi 1: Selesai, kejadian selesai 2026-11-26")).toBeTruthy();
    expect(within(versions).getByText("a".repeat(64))).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Terima penutupan" })).toBeNull();
    expect(screen.getByRole("button", { name: "Buka lagi" })).toBeTruthy();
  });

  test("a version noted lists why, with its note", async () => {
    draw(
      { ...CASE_VIEW, file: { ...CASE_VIEW.file, status: "doneNoted" }, versions: [VERSION] },
      { kind: "house", editing: null },
    );
    const versions = await screen.findByRole("list", { name: "Versi beku" });
    expect(within(versions).getByText("Hilang: 2")).toBeTruthy();
    expect(within(versions).getByText("Air surut")).toBeTruthy();
  });
});
