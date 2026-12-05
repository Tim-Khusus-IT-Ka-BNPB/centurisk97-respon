import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Card } from "../../../src/contract/card";
import { SAMPLE_DRAFTS, SAMPLE_FIELD_ERROR, SAMPLE_ME } from "../../../src/testing/samples";
import type { DraftPageData } from "../../lib/draftTypes";
import { ALL_TEXTS, never, renderDraft, renderPage } from "../../testing/render";
import { CardView } from "./CardView";
import { DraftScreen, RefusedScreen } from "./DraftScreen";
import { HomeFlow } from "./HomeFlow";
import { ReportsScreen } from "./ReportsScreen";
import { SiteFooter } from "./SiteFooter";

let kept = false;
vi.mock("../../lib/kept", () => ({ useKept: () => kept }));

afterEach(() => {
  kept = false;
  vi.restoreAllMocks();
});

const SAVED = { utc: "2026-12-05T03:00:00.000Z", zone: "WIB" as const };
const report = SAMPLE_ME.reports[0] as (typeof SAMPLE_ME.reports)[number];
const drawReports = (me = SAMPLE_ME) =>
  renderPage(<ReportsScreen me={me} missing={[]} savedAt={SAVED} pasted={null} />, { path: "/reports" });

describe("the resume offer with no signal", () => {
  test("both ways say they need a signal, and work again once it is back", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    drawReports();
    const hint = await screen.findByText("Perlu sinyal untuk melanjutkan");
    for (const name of ["Buat laporan baru", "Lanjutkan laporan"]) {
      const button = screen.getByRole("button", { name });
      expect([button.getAttribute("aria-disabled"), button.getAttribute("aria-describedby")]).toEqual([
        "true",
        hint.id,
      ]);
    }
    online.mockReturnValue(true);
    await act(async () => void dispatchEvent(new Event("online")));
    expect(screen.getByRole("link", { name: "Lanjutkan laporan" }).getAttribute("href")).toMatch(/^\/report\//);
  });

  test("a kept copy opened while the service fails waits for the signal to come back", async () => {
    kept = true;
    drawReports();
    expect(await screen.findByText("Perlu sinyal untuk melanjutkan")).toBeTruthy();
    await act(async () => void dispatchEvent(new Event("online")));
    // Back with signal the ways are links again; the line stays only for a kept copy before the page runs.
    expect(screen.getAllByRole("link").some((link) => link.getAttribute("href")?.startsWith("/report/"))).toBe(true);
    expect(screen.getByText("Perlu sinyal untuk melanjutkan").className).toMatch(/(^| )hidden .*kept:flex/);
  });
});

describe("an emergency in Laporan saya", () => {
  test("says Darurat with its red mark, its hazard once known or Laporan darurat, and its village", async () => {
    const oneTap = { ...report, ticketNumber: "LA-1", hazardType: "other" as const, emergency: "oneTap" as const };
    const chat = { ...report, ticketNumber: "LA-2", hazardType: "flood" as const, emergency: "chat" as const };
    drawReports({ ...SAMPLE_ME, reports: [oneTap, chat] });
    const row = (ticket: string) => (screen.getByText(ticket).closest("a") as HTMLElement).textContent;
    await screen.findByText("LA-1");
    expect(row("LA-1")).toContain("Darurat");
    expect(row("LA-1")).toContain("Laporan darurat");
    expect(row("LA-1")).not.toContain("Jenis belum diketahui");
    expect(row("LA-1")).toContain("Cot Seumiyong");
    expect(row("LA-2")).toContain("Banjir");
    expect(screen.getByText("LA-1").closest("a")?.getAttribute("href")).toBe("/reports/LA-1");
  });
});

describe("one district's villages", () => {
  test("each village is a tile named once, without the district, regency and province again", async () => {
    const sample = SAMPLE_DRAFTS.regencyVillages;
    const card = { ...sample.card, areaLevel: "district", areaCode: "11.08.01" } as Card;
    renderDraft(<CardView card={card} />, { ...sample, card });
    const tile = await screen.findByRole("button", { name: /^Desa\/Kel\./ });
    expect(tile.textContent).not.toMatch(/Kab|Prov/);
    expect(tile.closest("ul")?.className).toContain("grid-cols-2");
    expect(tile.className).not.toContain("primary");
  });
});

describe("an answer on its way and one that did not go", () => {
  test("while it is sent the card says so and holds still; a second tap sends nothing", async () => {
    renderDraft(<CardView card={SAMPLE_DRAFTS.choice.card} />, SAMPLE_DRAFTS.choice, { action: never });
    const option = (await screen.findAllByRole("button"))[0] as HTMLElement;
    fireEvent.click(option);
    expect(await screen.findByText("Mengirim jawaban Anda...")).toBeTruthy();
    expect(document.querySelector("[data-card-kind]")?.getAttribute("aria-busy")).toBe("true");
    expect(option.closest(".pointer-events-none")).not.toBeNull();
  });

  test("a place search that did not come back keeps the conversation and offers Cari lagi", async () => {
    const page = {
      kind: "draft",
      draft: SAMPLE_DRAFTS.placeSearch,
      envelope: null,
      turnKey: "k-1",
      searching: true,
      searchLost: true,
      texts: ALL_TEXTS,
    } as Extract<DraftPageData, { kind: "draft" }>;
    renderPage(<DraftScreen page={page} acted={null} />, { entry: "/report/d?q=sukamaju" });
    expect(await screen.findByText(/Pencarian tempat belum terkirim/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Cari lagi" }).getAttribute("href")).toBe("/report/d?q=sukamaju");
    expect(screen.getByRole("log")).toBeTruthy();
  });

  test("with no words in the address, Cari lagi asks the bare page again", async () => {
    const page = {
      kind: "draft",
      draft: SAMPLE_DRAFTS.placeSearch,
      envelope: null,
      turnKey: "k-1",
      searching: true,
      searchLost: true,
      texts: ALL_TEXTS,
    } as Extract<DraftPageData, { kind: "draft" }>;
    renderPage(<DraftScreen page={page} acted={null} />, { path: "/report/d" });
    expect((await screen.findByRole("link", { name: "Cari lagi" })).getAttribute("href")).toBe("/report/d");
  });
});

describe("home and footer", () => {
  test("the sample ticket in Cara kerjanya says it is an example", async () => {
    renderPage(<HomeFlow />);
    const number = await screen.findByText("LA-291126-07");
    const drawing = number.closest(".rounded-card") as HTMLElement;
    expect(within(drawing).getByText("Contoh")).toBeTruthy();
  });

  test("each channel keeps its own row, its arrow right after its name", async () => {
    renderPage(<SiteFooter width="max-w-[72rem]" />);
    const links = (await screen.findAllByRole("link")).filter((link) => link.getAttribute("target") === "_blank");
    expect(links.length).toBeGreaterThan(1);
    for (const link of links) expect(link.className).toContain("items-start");
    expect(links[0]?.closest("ul")?.className).toContain("gap-1");
  });
});

describe("a draft page the service did not answer", () => {
  test("a passing refusal offers to load the same address again, with or without script", async () => {
    renderPage(<RefusedScreen envelope={SAMPLE_FIELD_ERROR} transient />, {
      path: "/report/:id",
      entry: "/report/d-1?q=suka",
    });
    const reload = await screen.findByRole("link", { name: "Muat ulang" });
    expect(reload.getAttribute("href")).toBe("/report/d-1?q=suka");
  });

  test("a refusal that stays offers no reload", async () => {
    renderPage(<RefusedScreen envelope={SAMPLE_FIELD_ERROR} />, { path: "/report/:id", entry: "/report/d-1" });
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Muat ulang" })).toBeNull();
  });
});
