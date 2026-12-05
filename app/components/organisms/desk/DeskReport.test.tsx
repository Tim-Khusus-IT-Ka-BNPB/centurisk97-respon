import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, test, vi } from "vitest";
import type { DeskIdentity, DeskReport } from "../../../../src/contract/desk";
import { REPORT, renderDesk, SENT, SUMMARY } from "../../../testing/desk";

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

// The page as it stays while its report is read again.
let readAgain: (report: DeskReport) => void = () => {};
function ReadAgain() {
  const [report, setReport] = useState<DeskReport>(REPORT);
  readAgain = setReport;
  return <DeskReportView report={report} summary={SUMMARY} />;
}

describe("a report on the desk", () => {
  test("each version has its files, posted for as each download is logged; a refused one is told", async () => {
    const view = await renderDesk(<DeskReportView report={REPORT} summary={SUMMARY} />, PATH);
    const documents = within(screen.getByRole("region", { name: "Dokumen laporan" }));
    expect(documents.getByText("Setiap unduhan", { exact: false })).toBeTruthy();
    const pdf = documents.getByRole("button", { name: "Unduh PDF versi 2" }) as HTMLButtonElement;
    expect([pdf.name, pdf.value]).toEqual(["format", "pdf"]);
    expect(pdf.form?.getAttribute("action")).toBe("/desk/LA-241126-01/documents");
    expect(pdf.form?.getAttribute("method")).toBe("post");
    expect(new FormData(pdf.form as HTMLFormElement).get("version")).toBe("2");
    expect(documents.getByRole("button", { name: "Unduh Word versi 1" })).toBeTruthy();
    expect(documents.getByText(/Koreksi pengecekan lapangan/)).toBeTruthy();
    view.unmount();
    await renderDesk(<DeskReportView report={REPORT} summary={SUMMARY} />, {
      ...PATH,
      entry: `${PATH.path}?refused=document`,
    });
    expect(screen.getByRole("alert").textContent).toContain("Dokumen belum bisa diunduh.");
  });

  test("a claimed officer is named by role", async () => {
    const officer = { ...REPORT, reporter: { ...REPORT.reporter, role: "claimedOfficer" as const } };
    await renderDesk(<DeskReportView report={officer} summary={SUMMARY} />, PATH);
    expect(screen.getAllByText("Petugas BPBD (belum dikonfirmasi)").length).toBeGreaterThan(0);
  });

  test("its point on a small map, or none where its village has no outline", async () => {
    const view = await renderDesk(<DeskReportView report={REPORT} summary={SUMMARY} />, PATH);
    expect(drawn.points).toEqual([REPORT.point]);
    view.unmount();
    const photo = {
      ticketNumber: "LA-241126-01",
      badge: "none" as const,
      far: false,
      takenAt: SENT,
      receivedAt: SENT,
      doubts: [],
    };
    const photos = ["1", "2"].map((n) => ({ ...photo, photoId: `${n}1111111-1111-4111-8111-111111111111` }));
    const many = await renderDesk(<DeskReportView report={{ ...REPORT, photos }} summary={SUMMARY} />, PATH);
    const shown = within(screen.getByRole("region", { name: "Foto pelapor" }));
    expect(shown.getAllByRole("img")).toHaveLength(2);
    // The photos are on their own report's page, so nothing leads to it.
    expect(shown.queryByRole("link", { name: "LA-241126-01" })).toBeNull();
    many.unmount();
    await renderDesk(<DeskReportView report={{ ...REPORT, point: null }} summary={SUMMARY} />, PATH);
    expect(screen.queryByRole("region", { name: /Titik laporan/ })).toBeNull();
  });

  test("its header, every value with where it came from, the reporter, the history and the reporter's answers", async () => {
    await renderDesk(<DeskReportView report={{ ...REPORT, flagged: true }} summary={SUMMARY} />, PATH);
    const heading = screen.getByRole("heading", { level: 1, name: "LA-241126-01" });
    const header = within(heading.closest("header") as HTMLElement);
    expect(header.getByText("Dilihat")).toBeTruthy();
    expect(header.getByText("Nomor belum diverifikasi")).toBeTruthy();
    // A number with a message refused as misuse this week is tagged, the reason said in full.
    const flagged = header.getByText("Nomor ditandai").closest("span") as HTMLElement;
    expect(flagged.getAttribute("title")).toBe(
      "Pesan dari perangkat atau akun pelapor ini pernah ditolak sebagai penyalahgunaan dalam 7 hari terakhir.",
    );
    expect(screen.getByText("Desa/Kel. Sukamaju, Kec. Contoh, Aceh Utara")).toBeTruthy();
    // Every figure, known or not; the houses' is at least that many.
    const figures = [...(heading.closest("header") as HTMLElement).querySelectorAll("dl > div")];
    expect(figures.map((one) => [one.querySelector("dt")?.textContent, one.querySelector("dd")?.textContent])).toEqual([
      ["Meninggal", "2"],
      ["Hilang", "belum didata"],
      ["Luka-luka", "tidak ada"],
      ["Mengungsi", "belum didata"],
      ["Rumah rusak", "3+, Sebagian jenis kerusakan belum didata"],
    ]);
    expect(screen.getByRole("region", { name: "Titik laporan LA-241126-01" })).toBeTruthy();
    expect(screen.getByText("titik GPS")).toBeTruthy();
    cleanup();
    // A flood asks for houses under water: a sixth figure.
    await renderDesk(
      <DeskReportView report={{ ...REPORT, impact: { ...REPORT.impact, flooded: 60 } }} summary={SUMMARY} />,
      PATH,
    );
    const flooded = [
      ...(screen.getByRole("heading", { level: 1 }).closest("header") as HTMLElement).querySelectorAll("dl > div"),
    ];
    expect(flooded.map((one) => one.querySelector("dt")?.textContent)).toHaveLength(6);
    expect([flooded[5]?.querySelector("dt")?.textContent, flooded[5]?.querySelector("dd")?.textContent]).toEqual([
      "Rumah terendam",
      "60",
    ]);
    cleanup();
    await renderDesk(<DeskReportView report={REPORT} summary={SUMMARY} />, PATH);
    const values = within(screen.getByRole("region", { name: "Isian laporan" }));
    expect(values.getByText("Lengkap 62 persen")).toBeTruthy();
    expect(values.getByText("Jenis bencana")).toBeTruthy();
    expect(values.getByText("Banjir")).toBeTruthy();
    expect(values.getByText("Dipilih pelapor")).toBeTruthy();
    expect(values.getByText("2 orang")).toBeTruthy();
    // A value read from Javanese words keeps them, and how they read in Indonesian.
    expect(values.getByText("wong loro mati")).toBeTruthy();
    expect(values.getByText("Terjemahan: dua orang meninggal")).toBeTruthy();
    expect(values.getByText("Diisi pelapor di kotak isian")).toBeTruthy();
    expect(values.getByText("tidak tahu")).toBeTruthy();
    expect(values.getByText("belum didata")).toBeTruthy();
    const reporter = within(screen.getByRole("region", { name: "Pelapor" }));
    expect(reporter.getByText("Petugas BPBD (belum dikonfirmasi)")).toBeTruthy();
    expect(reporter.getByText("Mengaku petugas BPBD Kabupaten Uji, jabatan Staf")).toBeTruthy();
    expect(reporter.getByRole("link", { name: "Telepon +62 800-0000-0001" }).getAttribute("href")).toBe(
      "tel:+6280000000001",
    );
    expect(reporter.getByText("Nomor ini diketik pelapor tanpa kode, jadi belum terbukti miliknya.")).toBeTruthy();
    const history = within(screen.getByRole("region", { name: "Riwayat tiket" }));
    expect(history.getByText("Sistem")).toBeTruthy();
    expect(history.getByText("Pusdalops BNPB, Petugas Uji")).toBeTruthy();
    expect(history.getByText("Dicek")).toBeTruthy();
    const words = within(screen.getByRole("region", { name: "Jawaban pelapor" }));
    expect(words.getByText("banjir, dua orang meninggal")).toBeTruthy();
    expect(words.getByText("banjir, wong loro mati")).toBeTruthy();
    expect(words.getByText("Terjemahan dari Bahasa Jawa: banjir, dua orang meninggal")).toBeTruthy();
    expect(words.getByText("Terjemahan dari bahasa lain: banjir, dua meninggal")).toBeTruthy();
    expect(
      within(screen.getByRole("region", { name: "Foto pelapor" })).getByText("Pelapor tidak mengirim foto."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tandai sudah dilihat" })).toBeNull();
    // On a report page no view or queue is the current one.
    const menu = within(screen.getAllByRole("navigation", { name: "Laporan" })[0] as HTMLElement);
    expect(menu.getAllByRole("link").every((link) => link.getAttribute("aria-current") === null)).toBe(true);
  });

  test("words Sigap turned down are marked so, and stand among the values, in Indonesian", async () => {
    const [line] = REPORT.reporterWords as [DeskReport["reporterWords"][number]];
    const reporterWords = [
      line,
      { ...line, text: "banjir air mata", refused: true },
      { ...line, text: "banjir eluh", language: "jv", indonesian: "banjir tangis", refused: true },
    ];
    await renderDesk(<DeskReportView report={{ ...REPORT, reporterWords }} summary={null} />, PATH);
    const marked = screen.getAllByText("Ditolak Sigap: bukan laporan bencana.");
    expect(marked).toHaveLength(2);
    expect(within(marked[0]?.closest("li") as HTMLElement).getByText("banjir air mata")).toBeTruthy();
    // Once, at the end of what happened.
    const values = within(screen.getByRole("region", { name: "Isian laporan" }));
    const row = values.getByText("Yang ditulis pelapor").parentElement as HTMLElement;
    expect([...row.children].map((one) => one.textContent)).toEqual([
      "Yang ditulis pelapor",
      "banjir air matabanjir tangis",
      "Ditolak Sigap",
    ]);
    expect(row.previousElementSibling?.querySelector("dt")?.textContent).toBe("Jenis bencana");
    expect(row.nextElementSibling).toBeNull();
    expect(values.queryByText(line.text)).toBeNull();
    cleanup();
    await renderDesk(<DeskReportView report={REPORT} summary={null} />, PATH);
    expect(screen.queryByText("Yang ditulis pelapor")).toBeNull();
  });

  test("a verified citizen with no answers of their own, and the reporter's photos", async () => {
    const photo = {
      photoId: "11111111-1111-4111-8111-111111111111",
      ticketNumber: "LA-241126-01",
      badge: "photoData" as const,
      far: false,
      takenAt: SENT,
      receivedAt: SENT,
      doubts: [],
    };
    await renderDesk(
      <DeskReportView
        report={{
          ...REPORT,
          numberUnverified: false,
          reporterWords: [],
          photos: [photo],
          reporter: {
            role: "citizen",
            identity: { ...(REPORT.reporter.identity as DeskIdentity), officerRegency: null, officerPosition: null },
          },
        }}
        summary={null}
      />,
      PATH,
    );
    expect(screen.queryByText("Nomor belum diverifikasi")).toBeNull();
    expect(screen.queryByText("Nomor ditandai")).toBeNull();
    expect(screen.getByText("Belum ada jawaban pelapor yang tercatat.")).toBeTruthy();
    const photos = within(screen.getByRole("region", { name: "Foto pelapor" }));
    expect(photos.getByRole("img", { name: "Foto laporan LA-241126-01" })).toBeTruthy();
    expect(photos.getByText("Lokasi dari data foto")).toBeTruthy();
  });

  test("opening a new report posts the open once, and offers the button for a page with no script", async () => {
    const posted = vi.fn(() => null);
    await renderDesk(<DeskReportView report={{ ...REPORT, status: "new" }} summary={SUMMARY} />, {
      ...PATH,
      action: posted,
    });
    await waitFor(() => expect(posted).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("button", { name: "Tandai sudah dilihat" })).toBeTruthy();
  });

  test("news that rings while the page is there is opened too, once for each; a page with no script has its button", async () => {
    const posted = vi.fn(() => null);
    const rang = (utc: string) => ({ ...REPORT, newsAlarm: { utc, zone: "WIB" as const } });
    await renderDesk(<ReadAgain />, { path: "/desk/:ticketNumber", entry: PATH.path, action: posted });
    await waitFor(() => expect(posted).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("button", { name: "Tandai sudah dilihat" })).toBeNull();
    const shows = async (report: DeskReport, times: number) => {
      await act(async () => readAgain(report));
      await waitFor(() => expect(posted).toHaveBeenCalledTimes(times));
    };
    await shows(rang("2026-11-24T04:00:00.000Z"), 2);
    expect(screen.getByRole("button", { name: "Tandai sudah dilihat" })).toBeTruthy();
    expect(screen.getByText(/^Kabar nyawa terancam dari pelapor belum ditandai dilihat/)).toBeTruthy();
    await shows(REPORT, 2);
    await shows(rang("2026-11-24T05:00:00.000Z"), 3);
    await shows({ ...REPORT, ticketNumber: "LA-241126-02" }, 4);
  });
});
