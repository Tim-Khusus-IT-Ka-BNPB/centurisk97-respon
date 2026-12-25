import { fireEvent, screen, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { envelope } from "../../../src/api/envelope";
import { TextContext } from "../../lib/text";
import { OWN_REPORT } from "../../testing/ownReport";
import { never, renderPage, text } from "../../testing/render";
import { OwnReportScreen } from "./OwnReportScreen";

type Version = (typeof OWN_REPORT.versions)[number];

const PATH = "/reports/LA-231126-01";
const ORIGIN = "https://lapor.example";
const draw = (report = OWN_REPORT, entry = PATH) =>
  renderPage(<OwnReportScreen report={report} origin={ORIGIN} />, { path: PATH, entry, action: never });

const Lost = () => (
  <OwnReportScreen report={OWN_REPORT} origin={ORIGIN} refusal={{ action: "newsStop", envelope: null }} />
);

afterEach(() => vi.unstubAllGlobals());

describe("the reporter's own report", () => {
  test("names the report, where it stands and how to reach it", async () => {
    draw();
    expect(await screen.findByRole("heading", { level: 1, name: "LA-231126-01" })).toBeTruthy();
    expect(screen.getByText("Banjir di Desa/Kel. Sukamaju")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Laporan saya" }).getAttribute("href")).toBe("/reports");
    const status = within(screen.getByRole("region", { name: "Status laporan" }));
    expect(status.getAllByRole("listitem")[0]?.textContent).toContain("Laporan diterima");
    expect(screen.getByRole("link", { name: "Buka halaman lacak" }).getAttribute("href")).toBe(
      "/track#t=0123456789abcdef0123456789abcdef",
    );
  });

  test("the tracking link comes first, whole, to copy and to scan, with why to keep it", async () => {
    draw();
    const link = await screen.findByRole("region", { name: "Tautan lacak" });
    // Right under the report's name, before where it stands.
    expect(screen.getAllByRole("region")[0]).toBe(link);
    const kept = within(link);
    expect(kept.getByText(/Di ponsel lain, hanya tautan ini yang bisa membuka laporan Anda/)).toBeTruthy();
    expect(kept.getByTestId("tracking-link").textContent).toBe(
      "https://lapor.example/track#t=0123456789abcdef0123456789abcdef",
    );
    expect(kept.getByRole("button", { name: "Salin tautan lacak LA-231126-01" })).toBeTruthy();
    expect(kept.getByRole("img", { name: "Kode QR lacak laporan LA-231126-01" })).toBeTruthy();
    expect(kept.getByText(/balasan petugas/)).toBeTruthy();
  });

  test("news not yet read is counted at the top, before the tracking link, and leads to where it stands", async () => {
    const at = { utc: "2026-11-23T05:00:00.000Z", zone: "WIB" as const };
    const reply = (isNew: boolean) => ({ kind: "reply" as const, at, isNew, text: "Kami cek" });
    const view = draw({ ...OWN_REPORT, news: { stopped: false, items: [reply(true), reply(true), reply(false)] } });
    const way = await screen.findByRole("link", { name: "2 kabar baru" });
    const link = screen.getByRole("region", { name: "Tautan lacak" });
    expect(way.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(way.getAttribute("href")).toBe("#own-news");
    expect(document.getElementById("own-news")?.textContent).toMatch(/^Kabar petugas/);
    view.unmount();
    draw({ ...OWN_REPORT, news: { stopped: false, items: [reply(false)] } });
    await screen.findByText("Kami cek");
    expect(screen.queryByRole("link", { name: /kabar baru/ })).toBeNull();
  });

  test("every version has its maker, what it changed and its two files, by plain links", async () => {
    draw();
    const documents = within(await screen.findByRole("region", { name: "Dokumen laporan" }));
    const [second, first] = documents.getAllByRole("listitem").filter((item) => item.textContent?.startsWith("Versi"));
    expect(second?.textContent).toContain("Versi 2TerbaruKoreksi petugas di lapangan, 23 November 2026, 12.00 WIB");
    expect(second?.textContent).toContain("Meninggal: belum didata menjadi 2 orang");
    expect(second?.textContent).toContain("Hilang: belum didata menjadi tidak ada");
    expect(first?.textContent).toContain("Versi 1Laporan awal Anda, 23 November 2026, 09.00 WIB");
    expect(first?.textContent).not.toContain("Terbaru");
    for (const [name, file] of [
      ["Unduh PDF versi 2", "v2.pdf"],
      ["Unduh Word versi 2", "v2.docx"],
      ["Unduh PDF versi 1", "v1.pdf"],
    ] as const)
      expect(documents.getByRole("link", { name }).getAttribute("href")).toBe(`${PATH}/${file}`);
  });

  test("with one version nothing is called newest; the reporter's own news is named as theirs", async () => {
    const [second, first] = OWN_REPORT.versions as [Version, Version];
    const view = draw({ ...OWN_REPORT, versions: [first] });
    await screen.findByText("Versi 1");
    expect(screen.queryByText("Terbaru")).toBeNull();
    view.unmount();
    draw({ ...OWN_REPORT, versions: [{ ...second, madeBy: "reporter" }, first] });
    expect(await screen.findByText(/Kabar tambahan Anda/)).toBeTruthy();
  });

  test("a version tells the photos and videos news brought, also when it changed nothing; the first tells none", async () => {
    const [second, first] = OWN_REPORT.versions as [Version, Version];
    const news = { ...second, madeBy: "reporter" as const, changes: [], photos: 2, videos: 1 };
    draw({ ...OWN_REPORT, versions: [news, { ...first, photos: 3, videos: 1 }] });
    const documents = within(await screen.findByRole("region", { name: "Dokumen laporan" }));
    const [newest, oldest] = documents.getAllByRole("listitem").filter((item) => item.textContent?.startsWith("Versi"));
    const told = within(newest as HTMLElement).getAllByRole("listitem");
    expect(told.map((line) => line.textContent)).toEqual(["2 foto baru", "1 video baru"]);
    expect(within(oldest as HTMLElement).queryByRole("listitem")).toBeNull();
  });

  test("a file on its way is said on its button, and one that did not come beside its version", async () => {
    let fail: () => void = () => {};
    vi.stubGlobal("fetch", () => new Promise((_, reject) => (fail = () => reject(new TypeError("offline")))));
    draw();
    const word = await screen.findByRole("link", { name: "Unduh Word versi 1" });
    fireEvent.click(word);
    // Named by what it says while it waits.
    expect(screen.getByRole("link", { name: "Memuat..." })).toBe(word);
    fail();
    const told = await screen.findByRole("alert");
    expect(told.textContent).toBe("Dokumen belum bisa diunduh. Tunggu beberapa menit, lalu unduh lagi.");
    expect(told.closest("li")).toBe(word.closest("li"));
    expect(screen.getByRole("link", { name: "Unduh Word versi 1" })).toBe(word);
  });

  test("a refused download is told on the page", async () => {
    draw(OWN_REPORT, `${PATH}?refused=document`);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Dokumen belum bisa diunduh. Tunggu beberapa menit, lalu unduh lagi.",
    );
  });

  test("the photos of the work are read by this phone's own address, a forwarded one marked so", async () => {
    const at = { utc: "2026-11-23T05:00:00.000Z", zone: "WIB" as const };
    const proofs = [
      { proofId: "p1", at, forwarded: false },
      { proofId: "p2", at, forwarded: true },
    ];
    draw({ ...OWN_REPORT, tracking: { ...OWN_REPORT.tracking, actions: ["Evakuasi warga"], proofs } });
    const photo = await screen.findByRole("img", { name: "Foto penanganan 1" });
    expect(photo.getAttribute("src")).toBe("/api/reports/LA-231126-01/proofs/p1");
    expect(screen.getAllByText("Bukan foto langsung")).toHaveLength(1);
  });

  test("news may be added until its time, by one button that says it is on the way", async () => {
    draw();
    const news = within(await screen.findByRole("region", { name: "Tambah kabar" }));
    expect(news.getByText(/sampai 26 November 2026, pukul 09.00 WIB/)).toBeTruthy();
    const button = news.getByRole("button", { name: "Tambah kabar" }) as HTMLButtonElement;
    expect([button.name, button.value]).toEqual(["action", "followUp"]);
    fireEvent.click(button);
    expect(await news.findByRole("button", { name: "Membuka..." })).toBeTruthy();
  });

  test.each([
    ["tooLate", "72 jam"],
    ["ended", "sudah ditutup petugas"],
    ["tooMany", "10 versi"],
  ] as const)("once closed it says why: %s", async (reason, words) => {
    draw({ ...OWN_REPORT, followUp: { state: "closed", reason } });
    const news = within(await screen.findByRole("region", { name: "Kabar tidak bisa ditambah lagi" }));
    expect(news.getByText(new RegExp(words))).toBeTruthy();
    expect(news.queryByRole("button")).toBeNull();
    expect(news.getByRole("link", { name: "Buat laporan baru" }).getAttribute("href")).toBe("/report");
  });

  test("a refused start says why, and leads to the report that must be finished first", async () => {
    const refused = (code: "followUp.finishFirst" | "followUp.closed", params: Record<string, string>) =>
      renderPage(
        <OwnReportScreen
          report={OWN_REPORT}
          origin={ORIGIN}
          refusal={{ action: "followUp", envelope: envelope(code, { params }) }}
        />,
        { path: PATH, entry: `${PATH}?saved=sent` },
      );
    const view = refused("followUp.finishFirst", { draftId: "d-1" });
    expect((await screen.findByRole("alert")).textContent).toContain("Ada laporan yang belum selesai");
    expect(screen.getByRole("link", { name: "Buka laporan yang belum selesai" }).getAttribute("href")).toBe(
      "/report/d-1",
    );
    // What was saved before is not told again beside a refusal.
    expect(screen.queryByText(/Kabar terkirim/)).toBeNull();
    view.unmount();
    refused("followUp.closed", { reason: "followUp.closed.noProfile" });
    expect((await screen.findByRole("alert")).textContent).toContain("sudah dihapus dari perangkat ini");
    expect(screen.queryByRole("link", { name: "Buka laporan yang belum selesai" })).toBeNull();
    expect(screen.getByRole("link", { name: "Daftarkan lagi nomor ini" }).getAttribute("href")).toBe(
      `/report?kembali=${encodeURIComponent(`/reports/${OWN_REPORT.tracking.ticketNumber}`)}`,
    );
  });

  test("news sent or dropped is told once, with the version it made", async () => {
    const view = draw(OWN_REPORT, `${PATH}?saved=sent`);
    expect((await screen.findByRole("status")).textContent).toBe("Kabar terkirim. Laporan ini sekarang versi 2.");
    view.unmount();
    draw(OWN_REPORT, `${PATH}?saved=cancelled`);
    expect((await screen.findByRole("status")).textContent).toBe("Kabar dibatalkan. Laporan ini tidak berubah.");
  });

  test("what was sent takes the focus, for its button stayed behind on the page before", async () => {
    draw(OWN_REPORT, `${PATH}?saved=sent`);
    const told = await screen.findByRole("status");
    expect(document.activeElement).toBe(told);
  });

  test("news whose time ran out is told as expired on its report", async () => {
    draw(OWN_REPORT, `${PATH}?saved=expired`);
    expect((await screen.findByRole("status")).textContent).toMatch(/^Kabar tidak terkirim karena waktunya habis/);
  });

  test("the news stopped or started is told by its button; a limit on it too, with its time", async () => {
    // Over the button that was pressed, not at the top of the page.
    const news = () => within(screen.getByRole("region", { name: "Kabar petugas" }));
    const view = draw(OWN_REPORT, `${PATH}?saved=newsStop`);
    await screen.findByRole("status");
    expect(news().getByRole("status").textContent).toBe("Kabar untuk laporan ini dihentikan.");
    view.unmount();
    const started = draw(OWN_REPORT, `${PATH}?saved=newsStart`);
    await screen.findByRole("status");
    expect(news().getByRole("status").textContent).toBe("Kabar untuk laporan ini dinyalakan lagi.");
    started.unmount();
    const other = draw(OWN_REPORT, `${PATH}?saved=toString`);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("status")).toBeNull();
    other.unmount();
    const refused = (one: ReturnType<typeof envelope> | null) =>
      renderPage(
        <OwnReportScreen report={OWN_REPORT} origin={ORIGIN} refusal={{ action: "newsStop", envelope: one }} />,
        { path: PATH, entry: `${PATH}?saved=newsStart` },
      );
    const limited = refused(
      envelope("limit.news.hour", {
        params: { limit: 120 },
        retryAt: { utc: "2026-11-23T05:00:00.000Z", zone: "WIB" },
      }),
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(/paling banyak 120 kali per jam/);
    expect(news().getByRole("alert")).toBeTruthy();
    // What was kept before is not told again beside a refusal.
    expect(screen.queryByRole("status")).toBeNull();
    limited.unmount();
    const gone = refused(envelope("report.notFound"));
    expect((await screen.findByRole("alert")).textContent).toContain("Laporan tidak ditemukan");
    gone.unmount();
    refused(null);
    await screen.findByRole("alert");
    expect(news().getByRole("alert").textContent).toBe("Belum tersimpan. Periksa sambungan internet, lalu coba lagi.");
  });

  test("with no script the browser goes to what came of an act, far down the page loaded again", () => {
    const Stub = createRoutesStub([{ path: PATH, Component: Lost }]);
    const page = document.createElement("div");
    page.innerHTML = renderToString(
      <TextContext.Provider value={text}>
        <Stub initialEntries={[PATH]} />
      </TextContext.Provider>,
    );
    expect([...page.querySelectorAll("[autofocus]")].map((one) => one.textContent)).toEqual([
      "Belum tersimpan. Periksa sambungan internet, lalu coba lagi.",
    ]);
  });
});
