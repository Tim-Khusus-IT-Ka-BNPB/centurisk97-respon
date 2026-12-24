import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Card } from "../../../src/contract/card";
import { SAMPLE_DRAFTS, SAMPLE_FIELD_ERROR, SAMPLE_ME } from "../../../src/testing/samples";
import type { DraftPageData } from "../../lib/draftTypes";
import { TextContext } from "../../lib/text";
import { ALL_TEXTS, never, renderDraft, renderPage, text } from "../../testing/render";
import { CardView } from "./CardView";
import { DraftScreen, RefusedScreen } from "./DraftScreen";
import { HomeFlow } from "./HomeFlow";
import { ReportsScreen } from "./ReportsScreen";
import { SiteMap } from "./SiteMap";

let kept = false;
vi.mock("../../lib/kept", () => ({ useKept: () => kept }));

afterEach(() => {
  kept = false;
  vi.restoreAllMocks();
});

const SAVED = { utc: "2026-12-05T03:00:00.000Z", zone: "WIB" as const };
const report = SAMPLE_ME.reports[0] as (typeof SAMPLE_ME.reports)[number];
// Laporan saya as the server draws it, before any script runs.
const Drawn = () => (
  <TextContext.Provider value={text}>
    <ReportsScreen me={SAMPLE_ME} missing={[]} savedAt={SAVED} pasted={null} />
  </TextContext.Provider>
);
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
    // Back with signal, without a reload: the ways are links again, looking as usual, and the line is gone.
    // The page listens only after its first drawing, so an early event is sent again.
    const resume = await waitFor(() => {
      dispatchEvent(new Event("online"));
      return screen.getByRole("link", { name: "Lanjutkan laporan" });
    });
    expect(resume.closest("div")?.className).not.toMatch(/kept:/);
    expect(screen.queryByText("Perlu sinyal untuk melanjutkan")).toBeNull();
  });

  test("before the page runs, a kept copy says it from the worker's mark alone", async () => {
    const { query, dataRoutes } = createStaticHandler([{ path: "/reports", Component: Drawn, loader: () => null }]);
    const context = await query(new Request("http://x/reports"));
    if (context instanceof Response) throw context;
    const html = renderToString(
      <StaticRouterProvider router={createStaticRouter(dataRoutes, context)} context={context} />,
    );
    expect(html).toMatch(/class="hidden [^"]*kept:flex[^"]*"/);
    expect(html).toContain("kept:pointer-events-none");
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

  test("on a slow line the card keeps saying so after the answer lands, while the page is read again", async () => {
    // The answer is taken at once; the page read after it never comes back, as on a 2G line.
    let reads = 0;
    const loader = () => (reads++ === 0 ? null : never());
    renderDraft(<CardView card={SAMPLE_DRAFTS.choice.card} />, SAMPLE_DRAFTS.choice, {
      action: async () => null,
      loader,
    });
    fireEvent.click((await screen.findAllByRole("button"))[0] as HTMLElement);
    await waitFor(() => expect(reads).toBe(2));
    expect(screen.getByText("Mengirim jawaban Anda...")).toBeTruthy();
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
  test("the sample ticket in Cara kerjanya says it is an example, on the way's drawing and inside its step", async () => {
    renderPage(<HomeFlow />);
    const numbers = await screen.findAllByText("LA-291126-07");
    expect(numbers).toHaveLength(2);
    for (const number of numbers) {
      const drawing = number.closest(".rounded-card") as HTMLElement;
      expect(within(drawing).getByText("Contoh")).toBeTruthy();
    }
  });

  test("each channel keeps its own row, its arrow right after its name", async () => {
    renderPage(<SiteMap />);
    // The channels named in words; the stores' badges are pictures.
    const links = (await screen.findAllByRole("link")).filter(
      (link) => link.getAttribute("target") === "_blank" && !link.querySelector("img"),
    );
    expect(links.length).toBeGreaterThan(1);
    // Each its own block row, at least a target tall.
    for (const link of links) expect(link.className).toMatch(/^block min-h-target-min /);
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
