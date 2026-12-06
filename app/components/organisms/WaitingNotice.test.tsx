import { screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { OWN_REPORT } from "../../testing/ownReport";
import { never, renderPage } from "../../testing/render";
import { OwnReportScreen } from "./OwnReportScreen";

const PATH = "/reports/LA-231126-01";
const TITLE = "Belum terbaca sebagai laporan bencana";
const draw = (waiting: boolean, { items = OWN_REPORT.news.items } = {}) =>
  renderPage(
    <OwnReportScreen
      report={{ ...OWN_REPORT, tracking: { ...OWN_REPORT.tracking, waiting }, news: { stopped: false, items } }}
      origin="https://lapor.example"
    />,
    { path: PATH, entry: PATH, action: never },
  );
const notice = async () => within(await screen.findByRole("region", { name: TITLE }));

describe("a report set aside as no disaster report, on its sender's page", () => {
  test("says so first of all, that an officer can still take it up, and how to send again; it asks nothing", async () => {
    draw(true);
    const told = await notice();
    expect(screen.getAllByRole("region")[0]).toBe(screen.getByRole("region", { name: TITLE }));
    expect(told.getByText(/tidak menemukan cerita bencana di dalamnya/)).toBeTruthy();
    expect(told.getByText(/Petugas tetap bisa membukanya dan menjadikannya laporan/)).toBeTruthy();
    expect(told.getByText(/ceritakan apa yang terjadi, di mana, dan kapan/)).toBeTruthy();
    expect(told.getByText(/Ada yang terluka, terjebak, atau hilang\? Hubungi 112/)).toBeTruthy();
    // The one way on is a new report: nobody is asked whether this one is true, and nothing calls it refused.
    expect(told.queryByRole("button")).toBeNull();
    expect(told.getByRole("link", { name: "Kirim laporan baru" }).getAttribute("href")).toBe("/report");
    expect(screen.queryByText(/benar\?/)).toBeNull();
    expect(screen.queryByText(/ditolak|sampah/i)).toBeNull();
  });

  test("stands after the report was received, in its stages", async () => {
    draw(true);
    const status = within(await screen.findByRole("region", { name: "Status laporan" }));
    const stages = status.getAllByRole("listitem").map((one) => one.textContent);
    expect(stages[0]).toContain("Laporan diterima");
    expect(stages[1]).toBe(
      `${TITLE}Sistem otomatis tidak menemukan cerita bencana di tulisan Anda, jadi laporan ini belum masuk daftar petugas.`,
    );
  });

  test("any other report has none of it", async () => {
    draw(false);
    expect(await screen.findByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  test("the news names both steps of it", async () => {
    const at = { utc: "2026-11-23T05:00:00.000Z", zone: "WIB" } as const;
    draw(false, {
      items: (["accepted", "waiting"] as const).map((step) => ({ kind: "doubt", at, isNew: false, step })),
    });
    const news = within(await screen.findByRole("region", { name: "Kabar petugas" }));
    expect(news.getAllByRole("listitem").map((one) => one.textContent)).toEqual([
      expect.stringContaining("Laporan ini masuk daftar petugas"),
      expect.stringContaining(TITLE),
    ]);
  });
});
