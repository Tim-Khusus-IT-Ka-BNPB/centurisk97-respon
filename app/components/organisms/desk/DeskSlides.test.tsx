import { screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import type { DeskSlideWatch } from "../../../../src/contract/desk";
import { ITEM, queue, REPORT, renderDesk, SENT, SUMMARY } from "../../../testing/desk";

vi.mock("../DeskMapCanvas", () => ({ SMALL: {}, DeskMapCanvas: () => null }));

import { DeskQueueView } from "./DeskQueue";
import { DeskReportView } from "./DeskReport";
import { DeskSlidesView } from "./DeskSlides";

const WATCH: DeskSlideWatch = {
  account: { label: "Pusdalops BNPB" },
  levelsRead: true,
  regencies: [
    {
      code: "32.01",
      name: "Bogor",
      province: "Jawa Barat",
      reasons: [
        { kind: "season", level: 2, count: 187 },
        { kind: "flood", until: SENT },
        { kind: "quake", magnitude: 5, until: SENT },
      ],
    },
    {
      code: "33.74",
      name: "Kota Semarang",
      province: "Jawa Tengah",
      reasons: [{ kind: "season", level: 1, count: 76 }],
    },
  ],
};
const draw = (watch: Partial<DeskSlideWatch> = {}) =>
  renderDesk(<DeskSlidesView watch={{ ...WATCH, ...watch }} summary={SUMMARY} />, { path: "/desk/landslides" });

describe("Rawan longsor", () => {
  test("names each regency and why, and says what the list is not", async () => {
    await draw();
    expect(screen.getByRole("heading", { level: 1, name: "Rawan longsor" })).toBeTruthy();
    expect(screen.getByText("2 kabupaten dan kota")).toBeTruthy();
    expect(screen.getByText(/Bukan peringatan/)).toBeTruthy();
    const bogor = within(screen.getByRole("heading", { level: 2, name: "Bogor" }).closest("li") as HTMLElement);
    expect(bogor.getByText("Jawa Barat")).toBeTruthy();
    expect(bogor.getAllByRole("listitem").map((one) => one.textContent)).toEqual([
      "Tingkat banjir Siaga. 187 longsor tercatat pada bulan-bulan ini, 2015 sampai 2025.",
      "Ada banjir yang ditangani. Awasi lereng sampai 24 November 2026, pukul 09.30 WIB.",
      "Gempa magnitudo 5,0 terasa kuat di sini. Awasi lereng sampai 24 November 2026, pukul 09.30 WIB.",
    ]);
    expect(screen.queryByText(/belum terbaca/)).toBeNull();
    const here = screen.getAllByRole("link", { name: "Rawan longsor" })[0];
    expect(here?.getAttribute("aria-current")).toBe("page");
  });

  test("with the flood levels away it says the list is short, and never that nothing is there", async () => {
    const view = await draw({ levelsRead: false });
    expect(screen.getByText("Tingkat banjir belum terbaca, jadi daftar ini belum lengkap.")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Bogor" })).toBeTruthy();
    view.unmount();
    const empty = await draw({ levelsRead: false, regencies: [] });
    expect(screen.getByText(/belum lengkap/)).toBeTruthy();
    expect(screen.queryByText(/tidak ada kabupaten/)).toBeNull();
    empty.unmount();
    await draw({ regencies: [] });
    expect(screen.getByText("Saat ini tidak ada kabupaten atau kota yang masuk daftar.")).toBeTruthy();
    expect(screen.queryByText(/0 kabupaten/)).toBeNull();
  });
});

describe("a landslide on the desk", () => {
  test("told by cracks or rumbling alone says so in the list and on its page; another reason does not", async () => {
    const items = [
      { ...ITEM, alarm: "signs" as const },
      { ...ITEM, ticketNumber: "LA-241126-02", alarm: "gps" as const },
    ];
    const list = await renderDesk(
      <DeskQueueView
        shown={{ view: "list", queue: queue({ items, total: 2 }) }}
        filters={{ view: "list", status: "", hazardType: "", period: "all", ticket: "", has: "", level: "", page: 1 }}
        summary={SUMMARY}
        envelope={null}
      />,
      { path: "/desk" },
    );
    // Once in the table and once in the cards.
    expect(screen.getAllByText("Tanda longsor")).toHaveLength(2);
    list.unmount();
    const signs = await renderDesk(<DeskReportView report={{ ...REPORT, alarm: "signs" }} summary={SUMMARY} />, {
      path: "/desk/LA-241126-01",
    });
    expect(screen.getByText("Tanda longsor")).toBeTruthy();
    signs.unmount();
    await renderDesk(<DeskReportView report={{ ...REPORT, alarm: "gps" }} summary={SUMMARY} />, {
      path: "/desk/LA-241126-01",
    });
    expect(screen.queryByText("Tanda longsor")).toBeNull();
  });

  test("after a flood or a strong quake its page says to watch the slopes, and until when", async () => {
    const note = async (slideNote: typeof REPORT.slideNote) => {
      const view = await renderDesk(<DeskReportView report={{ ...REPORT, slideNote }} summary={SUMMARY} />, {
        path: "/desk/LA-241126-01",
      });
      const said = screen.queryByText(/Awasi lereng sampai 24 November 2026, pukul 09\.30 WIB\./)?.textContent ?? null;
      view.unmount();
      return said;
    };
    const flood = await note({ kind: "flood", until: SENT, recorded: 13 });
    expect(flood).toMatch(/^Sesudah banjir, longsor di kabupaten yang sama/);
    expect(flood).toMatch(/ BNPB mencatat 13 kejadian longsor di kabupaten atau kota ini pada 2015 sampai 2025\.$/);
    expect(await note({ kind: "flood", until: SENT, recorded: null })).toMatch(/WIB\.$/);
    expect(await note({ kind: "quake", until: SENT, recorded: 0 })).toMatch(/^Gempa ini terasa kuat di sini.+WIB\.$/);
    expect(await note(null)).toBeNull();
  });
});
