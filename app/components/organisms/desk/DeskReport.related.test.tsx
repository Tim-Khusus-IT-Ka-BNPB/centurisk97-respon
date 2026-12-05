import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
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
  test("the BPBD's follow-up file is opened here, or reached once open", async () => {
    const view = await renderDesk(
      <DeskReportView report={{ ...REPORT, caseFile: { file: null, mayOpen: true } }} summary={SUMMARY} />,
      PATH,
    );
    const section = screen.getByRole("region", { name: "Data lanjutan BPBD" });
    const open = within(section).getByRole("button", { name: "Buka data lanjutan" });
    expect(((open.closest("form") as HTMLFormElement).elements.namedItem("action") as HTMLInputElement).value).toBe(
      "openCase",
    );
    fireEvent.click(open);
    expect(await within(section).findByText("Menyimpan...")).toBeTruthy();
    view.unmount();
    await renderDesk(
      <DeskReportView
        report={{ ...REPORT, caseFile: { file: { id: "f000000000000001", status: "proposed" }, mayOpen: false } }}
        summary={SUMMARY}
      />,
      PATH,
    );
    const link = screen.getByRole("link", { name: /Buka berkas data lanjutan/ });
    expect(link.getAttribute("href")).toBe("/cases/f000000000000001");
    expect(link.textContent).toContain("Menunggu diterima BNPB");
  });

  test("the residents' news on its Situasi terkini card, and a decision named on the page after", async () => {
    const comments = {
      items: [
        {
          id: "0123456789abcdef",
          text: "Air surut",
          status: "shown" as const,
          reports: 0,
          at: { utc: "2026-11-24T03:00:00.000Z", zone: "WIB" as const },
          authorHidden: 0,
          figures: [],
          decisions: [],
        },
      ],
    };
    await renderDesk(<DeskReportView report={{ ...REPORT, comments }} summary={SUMMARY} />, {
      ...PATH,
      entry: `${PATH.path}?saved=commentHidden`,
    });
    const section = screen.getByRole("region", { name: "Kabar warga di Situasi terkini" });
    expect(within(section).getByText("Air surut")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Kabar warga itu disembunyikan dari Situasi terkini.");
  });

  test("a figure taken from a comment is told in the history with what it changed", async () => {
    const history = [
      ...REPORT.history,
      {
        status: REPORT.status,
        at: SENT,
        actor: "Pusdalops BNPB, Petugas Uji",
        note: 'Kabar warga diterima Pusdalops BNPB, Petugas Uji: "dua orang meninggal"',
        forwardedTo: null,
        event: "commentFigure" as const,
        detail: { changes: [{ fieldId: "dead", from: 3, to: 2 }] },
      },
    ];
    await renderDesk(<DeskReportView report={{ ...REPORT, history }} summary={SUMMARY} />, PATH);
    expect(screen.getByText("Angka dari kabar warga diterima")).toBeTruthy();
    expect(screen.getByText('Kabar warga diterima Pusdalops BNPB, Petugas Uji: "dua orang meninggal"')).toBeTruthy();
  });

  test("a report in a cluster names it beside its status and links the others, itself marked", async () => {
    const cluster = {
      tickets: ["LA-241126-01", "LA-241126-02", "LA-241126-03"],
      reporters: 3,
      strong: true,
      sameVillage: false,
    };
    await renderDesk(<DeskReportView report={{ ...REPORT, cluster }} summary={SUMMARY} />, PATH);
    expect(screen.getByText("Gugus kuat, 3 laporan")).toBeTruthy();
    const section = screen.getByRole("region", { name: "Gugus laporan" });
    expect(within(section).getByText(/dari 3 nomor berbeda. Gugus bukan tanda terverifikasi/)).toBeTruthy();
    expect(
      within(section)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["/desk/LA-241126-02", "/desk/LA-241126-03"]);
    expect(within(section).getByText("LA-241126-01").getAttribute("aria-current")).toBe("page");
  });

  test("an event its reporters confirmed shows by its code; BNPB may take this report out, and the history tells it", async () => {
    const event = { code: "KJ-241126-01", tickets: ["LA-241126-01", "LA-241126-02"], mayRelease: true };
    const history = [
      ...REPORT.history,
      {
        status: REPORT.status,
        at: SENT,
        actor: "Pusdalops BNPB, Petugas Uji",
        note: null,
        forwardedTo: null,
        event: "released" as const,
        detail: { code: "KJ-241126-01" },
      },
    ];
    const view = await renderDesk(<DeskReportView report={{ ...REPORT, event, history }} summary={SUMMARY} />, {
      ...PATH,
      entry: "/desk/LA-241126-01?saved=released",
    });
    const section = screen.getByRole("region", { name: "Kejadian KJ-241126-01" });
    expect(within(section).getByText(/^Pelapor menyatakan 2 laporan ini satu kejadian/)).toBeTruthy();
    expect(within(section).getByRole("link", { name: "LA-241126-01" }).getAttribute("aria-current")).toBe("page");
    const button = within(section).getByRole("button", { name: "Lepaskan laporan ini dari kejadian" });
    expect(((button.closest("form") as HTMLFormElement).elements.namedItem("action") as HTMLInputElement).value).toBe(
      "release",
    );
    expect(screen.getByText("Laporan ini dilepas dari kejadiannya.")).toBeTruthy();
    expect(screen.getByText("Dilepas dari kejadian KJ-241126-01")).toBeTruthy();
    view.unmount();
    await renderDesk(
      <DeskReportView report={{ ...REPORT, event: { ...event, mayRelease: false } }} summary={SUMMARY} />,
      PATH,
    );
    expect(screen.queryByRole("button", { name: "Lepaskan laporan ini dari kejadian" })).toBeNull();
  });

  test("the reporter's videos play from the desk's own address, each with its length", async () => {
    const videos = [
      {
        id: "33333333-3333-4333-8333-333333333333",
        seconds: 12,
        container: "mp4",
        madeAt: SENT,
        point: { lat: 5.147051, lon: 97.048212 },
      },
      { id: "44444444-4444-4444-8444-444444444444", seconds: 60, container: "webm", madeAt: null, point: null },
    ];
    const view = await renderDesk(<DeskReportView report={{ ...REPORT, videos }} summary={SUMMARY} />, PATH);
    const section = screen.getByRole("region", { name: "Video dari pelapor" });
    const players = section.querySelectorAll("video");
    expect([...players].map((player) => [player.getAttribute("src"), player.controls])).toEqual([
      [`/api/desk/reports/LA-241126-01/videos/${videos[0]?.id}`, true],
      [`/api/desk/reports/LA-241126-01/videos/${videos[1]?.id}`, true],
    ]);
    expect(within(section).getByText("Video 2, 60 detik, tanpa keterangan lokasi")).toBeTruthy();
    // The file of the first said when and where it was made.
    expect(within(section).getByText("Video 1, 12 detik")).toBeTruthy();
    expect(within(section).getByText(/^Direkam 24 November 2026, pukul 09\.30 WIB, menurut file video$/)).toBeTruthy();
    expect(within(section).getByText("Titik di file video 5.14705, 97.04821")).toBeTruthy();
    view.unmount();
    await renderDesk(<DeskReportView report={REPORT} summary={SUMMARY} />, PATH);
    expect(screen.queryByRole("region", { name: "Video dari pelapor" })).toBeNull();
  });

  test("each photo of the work is shown on Situasi terkini or taken off it by its own button", async () => {
    const proofs = [
      { proofId: "p1", hasPoint: true, at: SENT, actor: "Petugas Uji", public: true, forwarded: false },
      { proofId: "p2", hasPoint: false, at: SENT, actor: "Petugas Uji", public: false, forwarded: false },
    ];
    const view = await renderDesk(<DeskReportView report={{ ...REPORT, proofs }} summary={SUMMARY} />, PATH);
    const handling = screen.getByRole("region", { name: "Penanganan" });
    expect(within(handling).getByText(/^Foto yang ditampilkan bisa dilihat siapa saja/)).toBeTruthy();
    expect(within(handling).getAllByText("Tampil di Situasi terkini")).toHaveLength(1);
    const hide = within(handling).getByRole("button", { name: "Sembunyikan foto penanganan 1 dari Situasi terkini" });
    const form = hide.closest("form") as HTMLFormElement;
    expect(Object.fromEntries(new FormData(form))).toEqual({ action: "proofPublic", proofId: "p1", public: "0" });
    const show = within(handling).getByRole("button", { name: "Tampilkan foto penanganan 2 di Situasi terkini" });
    expect(show.textContent).toBe("Tampilkan di Situasi terkini");
    expect(new FormData(show.closest("form") as HTMLFormElement).get("public")).toBe("1");
    view.unmount();
    await renderDesk(<DeskReportView report={REPORT} summary={SUMMARY} />, {
      ...PATH,
      entry: `${PATH.path}?saved=proofShown`,
    });
    expect(screen.getByRole("status").textContent).toBe("Foto tampil di Situasi terkini.");
  });

  test("a forwarded photo of the work is marked so, with no button to show it on Situasi terkini", async () => {
    const proofs = [{ proofId: "p1", hasPoint: false, at: SENT, actor: "Petugas Uji", public: false, forwarded: true }];
    await renderDesk(<DeskReportView report={{ ...REPORT, proofs }} summary={SUMMARY} />, PATH);
    const handling = within(screen.getByRole("region", { name: "Penanganan" }));
    expect(handling.getByText("Bukan foto langsung")).toBeTruthy();
    expect(handling.queryByText("Tanpa titik GPS")).toBeNull();
    expect(handling.queryByRole("button", { name: /Situasi terkini/ })).toBeNull();
  });

  test("who has a report in hand is named; an officer who may take it is told it is for good", async () => {
    const view = await renderDesk(<DeskReportView report={{ ...REPORT, mayTake: true }} summary={SUMMARY} />, {
      ...PATH,
      action: never,
    });
    expect(screen.queryByText(/^Ditangani/)).toBeNull();
    expect(screen.getByText(/Tidak bisa dipindah ke petugas lain/)).toBeTruthy();
    screen.getByRole("button", { name: "Ambil laporan" }).click();
    expect(await screen.findByRole("button", { name: "Menyimpan..." })).toBeTruthy();
    view.unmount();
    const taker = "Uji Andi, Pusdalops BPBD Kabupaten Uji Satu";
    const history = [
      ...REPORT.history,
      {
        status: "seen" as const,
        at: SENT,
        actor: "BPBD",
        note: null,
        forwardedTo: null,
        event: "take" as const,
        detail: { taker },
      },
    ];
    await renderDesk(<DeskReportView report={{ ...REPORT, taker, history }} summary={SUMMARY} />, {
      ...PATH,
      entry: `${PATH.path}?saved=take`,
    });
    expect(screen.getAllByText(`Ditangani: ${taker}`)).toHaveLength(2);
    expect(screen.getByRole("status").textContent).toBe("Laporan ini sekarang Anda tangani.");
    expect(screen.queryByRole("button", { name: "Ambil laporan" })).toBeNull();
  });
});
