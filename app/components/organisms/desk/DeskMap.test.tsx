import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { FILTERS, ITEM, queue, renderDesk, SUMMARY } from "../../../testing/desk";

const canvas = vi.hoisted(() => ({
  pointed: null as string | null,
  view: (_tickets: ReadonlySet<string>) => {},
}));
vi.mock("../DeskMapCanvas", () => ({
  DeskMapCanvas: (props: { label: string; pointed: string | null; onView: (tickets: ReadonlySet<string>) => void }) => {
    canvas.pointed = props.pointed;
    canvas.view = props.onView;
    return <section aria-label={props.label} />;
  },
}));

import { DeskMapView } from "./DeskMap";

const MAP = { ...FILTERS, view: "map" as const };
const POINT = {
  ticketNumber: "LA-241126-01",
  status: "seen" as const,
  hazardType: "flood" as const,
  villageName: "Sukamaju",
  precision: "villageLevel" as const,
  emergency: false,
  lat: 5.1,
  lon: 97.123456,
};
const POINTS = [POINT, { ...POINT, ticketNumber: "LA-241126-02", lat: -8 }];
const map = (points = POINTS, cut = false) => ({ account: { label: "Petugas" }, home: null, points, cut });
const draw = (props: Partial<Parameters<typeof DeskMapView>[0]> = {}) =>
  renderDesk(<DeskMapView map={map()} queue={queue()} summary={SUMMARY} filters={MAP} envelope={null} {...props} />, {
    path: "/desk",
  });
const panel = () => within(screen.getByRole("region", { name: "Laporan di peta" }));
const tickets = () =>
  panel()
    .getAllByRole("link", { name: /LA-2411/ })
    .map((link) => link.getAttribute("href"));

beforeEach(() => {
  canvas.pointed = null;
});

describe("the map view", () => {
  test("a wheel over the hazard chips moves them, and their fade follows", async () => {
    await draw();
    const row = screen.getByRole("navigation", { name: "Jenis bencana" }).parentElement as HTMLElement;
    // The row is watched a moment after it is drawn.
    await waitFor(() => expect(row.dataset.more).toBe("none"));
    Object.defineProperty(row, "scrollWidth", { value: 300 });
    fireEvent.wheel(row, { deltaY: 120 });
    fireEvent.scroll(row);
    expect([row.scrollLeft, row.dataset.more]).toEqual([120, "both"]);
  });

  test("the map with its filters and legend, and beside it each report with its figures", async () => {
    await draw();
    expect(screen.getByRole("heading", { level: 1, name: "Peta laporan" })).toBeTruthy();
    expect(screen.getByText("Belum ditangani")).toBeTruthy();
    expect(panel().getByText("2 laporan")).toBeTruthy();
    const first = within(panel().getAllByRole("listitem")[0] as HTMLElement);
    expect(first.getByRole("link").getAttribute("href")).toBe("/desk/LA-241126-01");
    expect(first.getByText("Banjir, Sukamaju, Aceh Utara")).toBeTruthy();
    expect(first.getByText("24 Nov 2026, 09.30 WIB")).toBeTruthy();
    // Only figures above zero: two dead and at least three houses, but not "0 luka-luka".
    expect(first.getByRole("link").textContent).toContain("2 meninggal3+ rumah rusak");
    expect(first.queryByText(/luka-luka/)).toBeNull();
    expect(first.getByText("2 foto")).toBeTruthy();
    expect(panel().queryByText(/di area peta ini/)).toBeNull();
  });

  test("a life at risk is marked, and of the levels only what stands out", async () => {
    const urgent = {
      emergency: { kind: "oneTap" as const, victims: "unknown" as const },
      triage: { ...ITEM.triage, tier: "darurat" as const },
    };
    const items = [
      { ...ITEM, hazardType: "other" as const, ...urgent },
      { ...ITEM, ticketNumber: "LA-241126-02", level: "diragukan" as const },
    ];
    await draw({ queue: queue({ items, total: 2 }) });
    const [first, second] = panel()
      .getAllByRole("listitem")
      .map((one) => within(one));
    expect(first?.getByText("Darurat")).toBeTruthy();
    expect(first?.getByText("Jenis belum diketahui, Sukamaju, Aceh Utara")).toBeTruthy();
    // Nothing confirms most first reports, so that is not said on every row.
    expect(first?.queryByText("Belum terkonfirmasi")).toBeNull();
    expect(second?.getByText("Diragukan")).toBeTruthy();
    expect(second?.queryByText("Darurat")).toBeNull();
  });

  test("a report sent late from a phone with no signal is marked late", async () => {
    const emergency = { kind: "oneTap" as const, victims: "yes" as const };
    await draw({ queue: queue({ items: [{ ...ITEM, emergency, offline: { savedAt: null, late: true } }], total: 1 }) });
    const row = within(panel().getAllByRole("listitem")[0] as HTMLElement);
    expect(row.getByText("Dikirim terlambat")).toBeTruthy();
  });

  test("news no officer has acted on is marked, and so is a week in one status", async () => {
    await draw({ queue: queue({ items: [{ ...ITEM, news: true, overdue: true }], total: 1 }) });
    const row = within(panel().getAllByRole("listitem")[0] as HTMLElement);
    expect(row.getByText("Kabar baru")).toBeTruthy();
    expect(row.getByText("Lewat seminggu")).toBeTruthy();
  });

  test("a report with no figures and no photo shows none", async () => {
    const impact = { dead: 0, missing: null, injured: 0, displaced: 0, houses: null };
    await draw({ queue: queue({ items: [{ ...ITEM, photoCount: 0, impact }], total: 1 }) });
    const row = within(panel().getAllByRole("listitem")[0] as HTMLElement);
    expect(row.queryByText(/foto/)).toBeNull();
    expect(row.queryByText(/Rumah rusak/)).toBeNull();
  });

  test("the list follows the map; a report with no point on it is always listed", async () => {
    await draw({
      queue: queue({ items: [...queue().items, { ...ITEM, ticketNumber: "LA-241126-03" }], total: 3 }),
    });
    expect(new Set(tickets()).size).toBe(3);
    act(() => canvas.view(new Set(["LA-241126-02"])));
    expect(panel().getByRole("status").textContent).toBe("2 di area peta ini");
    const rows = panel().getAllByRole("listitem").slice(0, 2);
    expect(rows.map((row) => within(row).getByRole("link").getAttribute("href"))).toEqual([
      "/desk/LA-241126-02",
      "/desk/LA-241126-03",
    ]);
  });

  test("a map moved away from every report says so", async () => {
    await draw();
    act(() => canvas.view(new Set()));
    expect(panel().getByRole("status").textContent).toBe("0 di area peta ini");
    expect(panel().getByText(/Tidak ada laporan di area peta ini/)).toBeTruthy();
  });

  test("reports in view that are not among the newest listed are counted too, and none is said to be missing", async () => {
    const old = { ...POINT, ticketNumber: "LA-231126-01" };
    await draw({ map: map([...POINTS, old]) });
    expect(panel().getByRole("status").textContent).toBe("");
    act(() => canvas.view(new Set([old.ticketNumber])));
    expect(panel().getByRole("status").textContent).toBe("1 di area peta ini");
    expect(panel().queryByText(/Tidak ada laporan di area peta ini/)).toBeNull();
    act(() => canvas.view(new Set([...POINTS, old].map((point) => point.ticketNumber))));
    expect(panel().getByRole("status").textContent).toBe("");
  });

  test("pointing at a report, by mouse or by focus, marks it on the map", async () => {
    await draw();
    const row = panel().getAllByRole("listitem")[1] as HTMLElement;
    fireEvent.mouseEnter(row);
    expect(canvas.pointed).toBe("LA-241126-02");
    fireEvent.mouseLeave(row);
    expect(canvas.pointed).toBeNull();
    fireEvent.focus(row);
    expect(canvas.pointed).toBe("LA-241126-02");
    fireEvent.blur(row);
    expect(canvas.pointed).toBeNull();
  });

  test("its figures are filters, with or without their counts", async () => {
    const view = await draw({ filters: { ...MAP, status: "seen" } });
    expect(panel().getByText("Antrean Dilihat")).toBeTruthy();
    expect(panel().getByRole("link", { name: "Ada rumah rusak, 5 laporan" }).getAttribute("href")).toBe(
      "/desk?status=seen&has=houses",
    );
    expect(screen.getByRole("link", { name: "Hapus saringan" }).getAttribute("href")).toBe("/desk");
    view.unmount();
    await draw({ summary: null });
    expect(panel().getByRole("link", { name: "Ada rumah rusak" })).toBeTruthy();
  });

  test("with a filter on and nothing to show, it says the filter is why", async () => {
    await draw({
      map: map([]),
      queue: queue({ items: [], total: 0, pageCount: 0 }),
      filters: { ...MAP, status: "seen" },
    });
    expect(panel().getByText(/Tidak ada laporan yang cocok dengan saringan ini/)).toBeTruthy();
  });

  test("with nothing to show the map stays and says so", async () => {
    await draw({ map: map([]), queue: queue({ items: [], total: 0, pageCount: 0 }) });
    expect(screen.getByRole("region", { name: "Peta laporan" })).toBeTruthy();
    expect(panel().getByText("Belum ada laporan masuk. Laporan baru tampil di sini.")).toBeTruthy();
    expect(panel().queryByText(/Daftar titik/)).toBeNull();
  });

  test("more than a page leads to the full list, and a cut map says how many it draws", async () => {
    await draw({
      map: map(POINTS, true),
      queue: queue({ total: 120, pageCount: 3 }),
      filters: { ...MAP, has: "photos" },
    });
    expect(panel().getByText("Menampilkan 2 laporan terbaru.")).toBeTruthy();
    expect(panel().getByRole("link", { name: "Buka daftar lengkap" }).getAttribute("href")).toBe(
      "/desk?view=list&has=photos",
    );
    expect(panel().getByText(/Peta menampilkan 2 laporan terbaru/)).toBeTruthy();
  });

  test("every point is listed with its place for a page with no script", async () => {
    await draw();
    expect(panel().getByText("Daftar titik (2)")).toBeTruthy();
    expect(panel().getAllByText("Banjir, Dilihat, Sukamaju")).toHaveLength(2);
    expect(panel().getByText("5.100000, 97.123456, perkiraan tingkat desa")).toBeTruthy();
  });
});

describe("the figures beside the map", () => {
  test("name what the reports hold, and the folder of doubted ones is not among them", async () => {
    await draw();
    expect(screen.getByRole("link", { name: /^Ada korban/ })).toBeTruthy();
    expect(within(screen.getByRole("navigation", { name: "Isi laporan" })).queryByText("Diragukan")).toBeNull();
  });
});
