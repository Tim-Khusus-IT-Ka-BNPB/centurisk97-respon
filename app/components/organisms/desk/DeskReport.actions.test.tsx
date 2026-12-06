import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { envelope } from "../../../../src/api/envelope";
import { REPORT, renderDesk, SENT, SUMMARY } from "../../../testing/desk";
import { never } from "../../../testing/render";

const drawn = vi.hoisted(() => ({ points: [] as readonly unknown[] }));
vi.mock("../DeskMapCanvas", () => ({
  SMALL: {},
  DeskMapCanvas: (props: { label: string; points: readonly unknown[] }) => {
    drawn.points = props.points;
    return <section aria-label={props.label} />;
  },
}));

import { DeskReportView } from "./DeskReport";

const PATH = { path: "/desk/LA-241126-01" };

describe("a report on the desk", () => {
  test("a report opened for its news is opened once", async () => {
    const posted = vi.fn(() => null);
    const report = { ...REPORT, status: "new" as const, newsAlarm: SENT };
    await renderDesk(<DeskReportView report={report} summary={SUMMARY} />, { ...PATH, action: posted });
    await waitFor(() => expect(posted).toHaveBeenCalledTimes(1));
    await act(async () => undefined);
    expect(posted).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/^Laporan baru ini belum ditandai dilihat/)).toBeTruthy();
  });

  test("an open on its way shows the button busy", async () => {
    await renderDesk(<DeskReportView report={{ ...REPORT, status: "new" }} summary={SUMMARY} />, {
      ...PATH,
      action: never,
    });
    expect(await screen.findByRole("button", { name: "Menyimpan..." })).toBeTruthy();
  });

  test("a refused open says why: a limit names its time, anything else its fix", async () => {
    const limited = {
      ...envelope("limit.desk.write", { params: { limit: 120 } }),
      retryAt: { utc: "2099-01-01T00:00:00.000Z", zone: "WIB" as const },
    };
    const view = await renderDesk(<DeskReportView report={REPORT} summary={SUMMARY} refusal={limited} />, PATH);
    expect(screen.getByText(/paling banyak 120 tindakan per jam/)).toBeTruthy();
    view.unmount();
    const barred = await renderDesk(
      <DeskReportView report={REPORT} summary={SUMMARY} refusal={envelope("desk.notAllowed")} />,
      PATH,
    );
    expect(screen.getByRole("alert").textContent).toContain("belum berhak");
    barred.unmount();
    // Posted beside the page, it is told the same.
    const action = () => ({ envelope: limited });
    await renderDesk(<DeskReportView report={REPORT} summary={SUMMARY} />, { ...PATH, action });
    expect(await screen.findByText(/paling banyak 120 tindakan per jam/)).toBeTruthy();
  });

  test("a change kept says so once, with where the ticket is now", async () => {
    const saved = (entry: string) =>
      renderDesk(<DeskReportView report={REPORT} summary={SUMMARY} />, { ...PATH, entry: `${PATH.path}${entry}` });
    const moved = await saved("?saved=status");
    expect(screen.getByRole("status").textContent).toBe("Status tersimpan. Tiket sekarang: Sudah dilihat petugas.");
    moved.unmount();
    // Opening the report is posted beside the page: once answered, what was just done is still told.
    const opened = vi.fn(() => null);
    const kept = await renderDesk(<DeskReportView report={REPORT} summary={SUMMARY} />, {
      ...PATH,
      entry: `${PATH.path}?saved=status`,
      action: opened,
    });
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1));
    await act(async () => undefined);
    expect(screen.getByRole("status").textContent).toContain("Status tersimpan.");
    kept.unmount();
    const replied = await saved("?saved=replies");
    expect(screen.getByRole("status").textContent).toBe(
      "Balasan tersimpan. Pelapor membacanya di halaman laporannya atau halaman lacak. Status tiket: Sudah dilihat petugas.",
    );
    replied.unmount();
    await saved("?saved=nope");
    expect(screen.queryByRole("status")).toBeNull();
  });

  test("a change another officer got in before says what the ticket became, and nothing as saved", async () => {
    await renderDesk(
      <DeskReportView
        report={REPORT}
        summary={SUMMARY}
        refusal={envelope("ticket.changed", { params: { status: "stage.short.closed" } })}
      />,
      { ...PATH, entry: `${PATH.path}?saved=status` },
    );
    expect(screen.getByRole("alert").textContent).toContain("mengubah tiket ini menjadi Selesai");
    expect(screen.queryByRole("status")).toBeNull();
  });

  test("a refusal on a field is told there, not above the report", async () => {
    await renderDesk(
      <DeskReportView
        report={REPORT}
        summary={SUMMARY}
        refusal={{
          ...envelope("request.invalidFields"),
          fields: [
            {
              fieldId: "note",
              copyKey: "fieldError.staffText.tooShort",
              params: { label: "desk.move.note.reason", min: 5 },
            },
          ],
        }}
        typed={{ values: { to: "invalid", note: "dup" }, actions: [] }}
      />,
      PATH,
    );
    expect(screen.queryByRole("alert")).toBeNull();
    const actions = within(screen.getByRole("region", { name: "Tindak lanjut" }));
    expect(actions.getByText(/Alasan untuk pelapor terlalu pendek/)).toBeTruthy();
  });

  test("an account that must ask for identity sees none, is told it is logged, and asks with a button", async () => {
    const hidden = { ...REPORT, reporter: { role: "citizen" as const, identity: null } };
    const posted = vi.fn(never);
    const view = await renderDesk(<DeskReportView report={hidden} summary={SUMMARY} />, { ...PATH, action: posted });
    const reporter = within(screen.getByRole("region", { name: "Pelapor" }));
    expect(reporter.queryByRole("link")).toBeNull();
    expect(reporter.getByText("Warga")).toBeTruthy();
    expect(reporter.getByText(/Nama dan nomor pelapor disembunyikan/).textContent).toContain(
      "akun Anda dan waktunya dicatat",
    );
    reporter.getByRole("button", { name: "Tampilkan identitas pelapor" }).click();
    expect(await reporter.findByRole("button", { name: "Membuka..." })).toBeTruthy();
    view.unmount();
    await renderDesk(<DeskReportView report={hidden} summary={SUMMARY} identity={REPORT.reporter.identity} />, PATH);
    expect(screen.getByRole("link", { name: "Telepon +62 800-0000-0001" })).toBeTruthy();
  });

  test("the tracking link is asked for with a button that says it is logged, then shown with what to check and a copy", async () => {
    const posted = vi.fn(never);
    const view = await renderDesk(<DeskReportView report={REPORT} summary={SUMMARY} />, { ...PATH, action: posted });
    const reporter = within(screen.getByRole("region", { name: "Pelapor" }));
    expect(reporter.getByText(/kehilangan tautan lacaknya/).textContent).toContain("akun Anda dan waktunya dicatat");
    expect(reporter.queryByTestId("desk-tracking-link")).toBeNull();
    const show = reporter.getByRole("button", { name: "Tampilkan tautan lacak" }) as HTMLButtonElement;
    expect(new FormData(show.form as HTMLFormElement).get("action")).toBe("trackingLink");
    show.click();
    expect(await reporter.findByRole("button", { name: "Membuka..." })).toBeTruthy();
    view.unmount();
    const link = "https://respon.example/track#t=00112233445566778899aabbccddeeff";
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    await renderDesk(<DeskReportView report={REPORT} summary={SUMMARY} trackingLink={link} />, PATH);
    const shown = within(screen.getByRole("region", { name: "Pelapor" }));
    expect(shown.getByTestId("desk-tracking-link").textContent).toBe(link);
    expect(shown.getByText(/cocokkan nama dan nomor penelepon/)).toBeTruthy();
    expect(shown.queryByRole("button", { name: "Tampilkan tautan lacak" })).toBeNull();
    fireEvent.click(shown.getByRole("button", { name: "Salin tautan lacak LA-241126-01" }));
    expect(await shown.findByText("Tautan tersalin")).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(link);
    vi.unstubAllGlobals();
  });

  test("an emergency is marked in its header", async () => {
    const emergency = { kind: "chat" as const, victims: "no" as const };
    const triage = { ...REPORT.triage, tier: "darurat" as const };
    await renderDesk(<DeskReportView report={{ ...REPORT, emergency, triage }} summary={SUMMARY} />, PATH);
    const header = within(screen.getByRole("heading", { level: 1 }).closest("header") as HTMLElement);
    expect(header.getByText("Darurat")).toBeTruthy();
    expect(header.getByText("tidak ada korban")).toBeTruthy();
  });

  test("the history names the regency a report was forwarded to", async () => {
    const history = [
      ...REPORT.history,
      {
        status: "forwarded" as const,
        at: SENT,
        actor: "Petugas Uji",
        note: null,
        forwardedTo: "Aceh Utara",
        event: null,
        detail: null,
      },
    ];
    await renderDesk(<DeskReportView report={{ ...REPORT, history }} summary={SUMMARY} />, PATH);
    expect(
      within(screen.getByRole("region", { name: "Riwayat tiket" })).getByText("Diteruskan ke meja BPBD Aceh Utara"),
    ).toBeTruthy();
  });
});
