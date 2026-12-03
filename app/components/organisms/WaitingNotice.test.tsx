import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { OWN_REPORT } from "../../testing/ownReport";
import { never, renderPage } from "../../testing/render";
import { OwnReportScreen } from "./OwnReportScreen";

const PATH = "/reports/LA-231126-01";
const draw = (waiting: boolean, { followUp = OWN_REPORT.followUp, items = OWN_REPORT.news.items } = {}) =>
  renderPage(
    <OwnReportScreen
      report={{
        ...OWN_REPORT,
        followUp,
        tracking: { ...OWN_REPORT.tracking, waiting },
        news: { stopped: false, items },
      }}
      origin="https://lapor.example"
    />,
    { path: PATH, entry: PATH, action: never },
  );
const notice = async () => within(await screen.findByRole("region", { name: "Menunggu pemeriksaan petugas" }));

describe("a report an officer looks at first, on its sender's page", () => {
  test("says so first of all, that an officer decides and that a photo helps, and asks nothing", async () => {
    draw(true);
    const waiting = await notice();
    expect(screen.getAllByRole("region")[0]).toBe(screen.getByRole("region", { name: "Menunggu pemeriksaan petugas" }));
    expect(waiting.getByText(/Petugas yang memutuskan, bukan AI/)).toBeTruthy();
    expect(waiting.getByText(/Ada yang terluka, terjebak, atau hilang\? Hubungi 112/)).toBeTruthy();
    // The one thing to do is to add a photo: nobody is asked whether it is true.
    expect(waiting.getAllByRole("button").map((one) => one.textContent)).toEqual(["Tambah foto"]);
    expect(screen.queryByText(/benar\?/)).toBeNull();
    expect(screen.queryByText(/ditolak/i)).toBeNull();
    const add = waiting.getByRole("button", { name: "Tambah foto" }) as HTMLButtonElement;
    expect(add.value).toBe("followUp");
    fireEvent.click(add);
    expect(await waiting.findByRole("button", { name: "Membuka..." })).toBeTruthy();
  });

  test("stands after the report was received, in its stages", async () => {
    draw(true);
    const status = within(await screen.findByRole("region", { name: "Status laporan" }));
    const stages = status.getAllByRole("listitem").map((one) => one.textContent);
    expect(stages[0]).toContain("Laporan diterima");
    expect(stages[1]).toBe("Menunggu pemeriksaan petugasPetugas memeriksa laporan ini dulu, lalu memutuskan.");
  });

  test("when news is no longer taken there is nothing to add; any other report has none of it", async () => {
    const view = draw(true, { followUp: { state: "closed", reason: "tooLate" } });
    expect((await notice()).queryByRole("button")).toBeNull();
    view.unmount();
    draw(false);
    expect(await screen.findByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.queryByText("Menunggu pemeriksaan petugas")).toBeNull();
  });

  test("the news names both steps of it", async () => {
    const at = { utc: "2026-11-23T05:00:00.000Z", zone: "WIB" } as const;
    draw(false, {
      items: (["accepted", "waiting"] as const).map((step) => ({ kind: "doubt", at, isNew: false, step })),
    });
    const news = within(await screen.findByRole("region", { name: "Kabar petugas" }));
    expect(news.getAllByRole("listitem").map((one) => one.textContent)).toEqual([
      expect.stringContaining("Petugas menerima laporan ini"),
      expect.stringContaining("Menunggu pemeriksaan petugas"),
    ]);
  });
});
