import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { DeskSummary } from "../../../../src/contract/desk";
import { FILTERS, list, queue, REPORT, renderDesk, SUMMARY } from "../../../testing/desk";
import { FakeEventSource, line } from "../../../testing/eventSource";

vi.mock("../DeskMapCanvas", () => ({
  DeskMapCanvas: ({ label, frameKey }: { label: string; frameKey?: string }) => (
    <section aria-label={label} data-frame={frameKey} />
  ),
  SMALL: {},
}));

import { DeskQueueView } from "./DeskQueue";
import { DeskReportView } from "./DeskReport";
import { DeskSlidesView } from "./DeskSlides";

let counts: DeskSummary | null = SUMMARY;
let loads = 0;
const loader = () => {
  loads += 1;
  return null;
};
const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
// The page opens its line a moment after it is drawn.
const opened = () => vi.waitFor(() => expect(FakeEventSource.made).not.toEqual([]));
const change = async (ticket: string | null = null, revision: number | null = null) => {
  await opened();
  await act(async () => line().says("changed", { ticket, revision }));
};
const asked = () => vi.mocked(fetch).mock.calls.map(([path]) => String(path));
const menuCount = (name: string) =>
  within(screen.getAllByRole("navigation", { name: "Laporan" })[0] as HTMLElement)
    .getByRole("link", { name: new RegExp(`^${name}`) })
    .getAttribute("aria-label");

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) =>
      counts === null || path.endsWith("/emergencies")
        ? Response.json(
            { error: { code: "request.refused", copyKey: "error.request.refused", params: {} } },
            { status: 429 },
          )
        : Response.json(counts),
    ),
  );
  FakeEventSource.made = [];
  counts = { ...SUMMARY, byStatus: { ...SUMMARY.byStatus, new: 5 } };
  loads = 0;
});
afterEach(async () => {
  cleanup();
  await vi.advanceTimersByTimeAsync(5000);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a desk that follows what changes", () => {
  const drawQueue = (over: Partial<Parameters<typeof DeskQueueView>[0]> = {}) =>
    renderDesk(<DeskQueueView shown={list(queue())} summary={SUMMARY} filters={FILTERS} envelope={null} {...over} />, {
      path: "/desk",
      loader,
    });

  test("the queue reads its page again", async () => {
    await drawQueue();
    expect(loads).toBe(1);
    await change("LA-241126-09", 1);
    await later(50);
    expect(loads).toBe(2);
    // The counts come with the page, by its own filters.
    expect(menuCount("Diterima")).toBe("Diterima, 4 laporan");
  });

  test("but not while it would not be answered: what it shows stays", async () => {
    await drawQueue();
    counts = null;
    await change("LA-241126-09", 1);
    await later(50);
    expect(loads).toBe(1);
    expect(screen.getByRole("heading", { level: 1, name: "Daftar laporan" })).toBeTruthy();
  });

  test("the map is told what is looked at, so that it stays where it was moved to", async () => {
    const map = { account: { label: "Petugas Uji" }, home: null, points: [], cut: false };
    await drawQueue({
      shown: { view: "map", map, queue: queue() },
      filters: { ...FILTERS, view: "map", status: "new" },
    });
    expect(screen.getByRole("region", { name: "Peta laporan" }).dataset.frame).toBe("/desk?status=new");
  });

  test("reports that came are said to whoever does not see them appear, and a change of view is none", async () => {
    const { ui, again } = await swap();
    await again(ui({ ...SUMMARY, total: 11 }));
    expect(said()).toContain("2 laporan baru");
    await again(ui({ ...SUMMARY, total: 10 }));
    expect(said()).not.toContain("laporan baru");
    await again(ui({ ...SUMMARY, total: 30 }, "flood"));
    expect(said()).not.toContain("laporan baru");
    await again(ui(null, "flood"));
    expect(said()).not.toContain("laporan baru");
  });

  test("another page's menu counts follow, and one that cannot be read leaves them", async () => {
    const watch = { account: { label: "Pusdalops" }, levelsRead: true, regencies: [] };
    await renderDesk(<DeskSlidesView watch={watch} summary={SUMMARY} />, { path: "/desk/landslides", loader });
    expect(menuCount("Diterima")).toBe("Diterima, 4 laporan");
    await change();
    await later(900);
    expect(menuCount("Diterima")).toBe("Diterima, 4 laporan");
    await later(200);
    expect(menuCount("Diterima")).toBe("Diterima, 5 laporan");
    expect([loads, asked().filter((path) => path === "/api/desk/summary").length]).toEqual([1, 1]);
    counts = null;
    await later(20_000);
    await change();
    await later(1100);
    expect(menuCount("Diterima")).toBe("Diterima, 5 laporan");
    expect(asked().filter((path) => path === "/api/desk/summary").length).toBe(2);
    // Left before it was time to read, it reads nothing.
    await later(20_000);
    await change();
    cleanup();
    await later(1100);
    expect(asked().filter((path) => path === "/api/desk/summary").length).toBe(2);
  });

  test("counts a page brings meanwhile are not read again", async () => {
    await renderDesk(<Redrawn />, { path: "/desk/landslides", loader });
    const watch = { account: { label: "Pusdalops" }, levelsRead: true, regencies: [] };
    const ui = (summary: DeskSummary) => <DeskSlidesView watch={watch} summary={summary} />;
    await act(async () => redraw(ui(SUMMARY)));
    await change();
    await act(async () => redraw(ui({ ...SUMMARY, byStatus: { ...SUMMARY.byStatus, new: 7 } })));
    await later(1500);
    expect(menuCount("Diterima")).toBe("Diterima, 7 laporan");
    expect(asked()).not.toContain("/api/desk/summary");
  });

  test("a line lost for a while is said, and no more once it is back", async () => {
    await drawQueue();
    await opened();
    const told = () => screen.queryAllByText("Sambungan langsung terputus. Meja dibaca ulang setiap menit.").length;
    await act(async () => line().fails());
    await later(7000);
    expect(told()).toBe(0);
    await later(1500);
    expect(told()).toBe(2);
    await act(async () => line().opens());
    expect(told()).toBe(0);
  });

  test("an emergency is asked for at once, not twenty seconds later", async () => {
    await drawQueue();
    await change("LA-241126-09", 0);
    expect(asked()).toContain("/api/desk/emergencies");
  });
});

describe("a report's page", () => {
  const draw = () =>
    renderDesk(<DeskReportView report={{ ...REPORT, revision: 3 }} summary={SUMMARY} />, {
      path: `/desk/${REPORT.ticketNumber}`,
      loader,
    });
  const notice = () => screen.queryByText("Ada perubahan baru di laporan ini.");

  test("never changes by itself: it says that the report did, and is read again when asked", async () => {
    await draw();
    await opened();
    // Opening it marks it seen, and reads it again for that.
    await later(200);
    const read = loads;
    await change(REPORT.ticketNumber, 4);
    expect(notice()).toBeNull();
    await later(1600);
    expect(notice()).toBeTruthy();
    expect(loads).toBe(read);
    fireEvent.click(screen.getByRole("button", { name: "Muat yang terbaru" }));
    await later(50);
    expect(loads).toBe(read + 1);
  });

  test("says nothing of another report, of what it already shows, or of what was only counted", async () => {
    await draw();
    await change("LA-241126-77", 9);
    await change(REPORT.ticketNumber, 3);
    await change(REPORT.ticketNumber, null);
    await act(async () => line().says("missed"));
    await later(3000);
    expect(notice()).toBeNull();
  });
});

const said = () => [...document.querySelectorAll("[aria-live]")].map(({ textContent }) => textContent).join(" ");

// The queue drawn again with other counts, as its page is when it is read again.
let redraw: (ui: ReactNode) => void = () => undefined;
function Redrawn() {
  const [ui, setUi] = useState<ReactNode>(null);
  redraw = setUi;
  return (
    <>
      <p>page</p>
      {ui}
    </>
  );
}
async function swap() {
  await renderDesk(<Redrawn />, { path: "/desk" });
  const ui = (summary: DeskSummary | null, hazardType = "") => (
    <DeskQueueView shown={list(queue())} summary={summary} filters={{ ...FILTERS, hazardType }} envelope={null} />
  );
  const again = async (next: ReactNode) => act(async () => redraw(next));
  await again(ui({ ...SUMMARY, total: 9 }));
  return { ui, again };
}
