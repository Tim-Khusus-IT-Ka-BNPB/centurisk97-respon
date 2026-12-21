// @vitest-environment jsdom
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import type { DeskSources } from "../../../../src/contract/desk";
import { renderDesk, SENT, SUMMARY } from "../../../testing/desk";
import { DeskSourcesView } from "./DeskSources";

afterEach(cleanup);

const PATH = { path: "/desk/sources" };
const source = (over: Partial<DeskSources["sources"][number]> = {}): DeskSources["sources"][number] => ({
  name: "rivers",
  credit: "Kementerian PU",
  asOf: SENT,
  well: true,
  ...over,
});
const draw = (over: Partial<DeskSources>, sourcesStopped: number | null = 0) =>
  renderDesk(
    <DeskSourcesView
      data={{ account: { label: "Pusdalops" }, away: null, sources: [], ...over }}
      summary={{ ...SUMMARY, sourcesStopped }}
    />,
    PATH,
  );
const rows = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => [...row.children].map(({ textContent }) => textContent));

describe("Sumber data", () => {
  test("each source with whose it is, what it is for, when it last came and whether it still does", async () => {
    await draw({
      sources: [
        source({ well: false }),
        source({ name: "tides", credit: "BIG", asOf: null, well: false }),
        source({ name: "dibi" }),
        source({ name: "floodLevels", credit: "Centurisk97" }),
        source({ name: "lightning", credit: "BMKG" }),
      ],
    });
    expect(screen.getByRole("heading", { level: 1, name: "Sumber data" })).toBeTruthy();
    expect(screen.getByText("3 dari 5 sumber berjalan")).toBeTruthy();
    expect(rows()).toEqual([
      ["Pos air sungaiKementerian PU", "Banjir", "24 Nov 2026, 09.30 WIB", "Berhenti"],
      // One newer than its name goes by whose it is.
      ["BIG", "", "Belum pernah terbaca", "Berhenti"],
      ["Catatan DIBIKementerian PU", "Semua jenis yang tercatat", "24 Nov 2026, 09.30 WIB", "Berjalan"],
      [
        "Tingkat banjir dan prakiraan hujanCenturisk97",
        "Banjir, tanah longsor, perkiraan SI",
        "24 Nov 2026, 09.30 WIB",
        "Berjalan",
      ],
      ["Sambaran petirBMKG", "Perkiraan SI", "24 Nov 2026, 09.30 WIB", "Berjalan"],
    ]);
    expect(screen.queryByText(/berhenti sejak/)).toBeNull();
  });

  test("with data-processor away, since when; with none read yet, that", async () => {
    const view = await draw({ away: SENT, sources: [source({ well: false })] });
    expect(
      screen.getByText(
        "Pemeriksaan data dan SI berhenti sejak 24 November 2026, 09.30 WIB. Laporan tetap masuk, dan diperiksa setelah kembali.",
      ),
    ).toBeTruthy();
    view.unmount();
    await draw({});
    expect(screen.getByText("Belum ada sumber yang terbaca.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  test("the menu says how many stopped; with none it does not, and an account that may not see them has no link", async () => {
    const link = async (sourcesStopped: number | null) => {
      const view = await draw({}, sourcesStopped);
      const menu = within(screen.getAllByRole("navigation", { name: "Pantauan" })[0] as HTMLElement);
      const found = menu.queryByRole("link", { name: /Sumber data/ });
      const told = found && [found.getAttribute("aria-label"), found.textContent, found.getAttribute("aria-current")];
      view.unmount();
      return told;
    };
    expect(await link(2)).toEqual(["Sumber data, 2 berhenti", "Sumber data2 berhenti", "page"]);
    expect(await link(0)).toEqual([null, "Sumber data", "page"]);
    expect(await link(null)).toBeNull();
  });
});
