import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Nation } from "../../../src/contract/outlook";
import { makeText } from "../../../src/copy/text";
import { TextContext } from "../../lib/text";
import { PAGE_TEXTS, pickTexts } from "../../lib/texts.server";
import { HomeHero } from "./HomeHero";

// Only the words the home page is given, so a part that needs another fails here.
const text = makeText(pickTexts(PAGE_TEXTS.home));

const WEST: Nation["marks"][number] = {
  code: "16.04",
  name: "Kab. Lahat",
  level: 3,
  threats: ["LSR"],
  x: 520,
  y: 500,
  label: null,
};
const NATION: Nation = {
  madeAt: "2026-12-24T15:02:00+07:00",
  version: "2026-12-24T15:02:00+07:00 2026-12-24",
  counts: { awas: 66, siaga: 174, waspada: 201 },
  marks: [WEST],
};
const draw = (nation: Nation | null = null) =>
  render(
    <MemoryRouter>
      <TextContext.Provider value={text}>
        <HomeHero nation={nation} />
      </TextContext.Provider>
    </MemoryRouter>,
  ).container;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the home's opening", () => {
  test("asks its question and offers, in order, the report, the emergency ways and a missing person", () => {
    draw(NATION);
    // "di" never ends a line: it stays with the word after it.
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Ada bencana di\u00a0sekitar Anda?");
    const section = screen.getByRole("region", { name: /^Ada bencana di\ssekitar Anda\?$/ });
    const ways = [...section.querySelectorAll("a")].map((link) => link.getAttribute("href"));
    // The panel stands before the map in the page, so it waits for nothing the map needs.
    expect(ways).toEqual(["/report", "/report?emergency=1", "tel:112", "tel:117", "/missing", "/feed?mode=peringatan"]);
    // The names the tour points at.
    for (const id of ["door-report", "door-emergency", "door-missing"])
      expect(section.querySelector(`#${id}`), id).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lapor bencana" }).className).toContain("bg-accent");
  });

  test("the counts are a way to the warnings, and take the side the first regency's words leave free", () => {
    draw(NATION);
    const counts = () => screen.getByRole("link", { name: /66\s*daerah Awas\s*174\s*daerah Siaga/ });
    expect(counts().getAttribute("href")).toBe("/feed?mode=peringatan");
    expect(counts().classList).toContain("lg:right-0");
    cleanup();
    draw({ ...NATION, marks: [{ ...WEST, x: 1800 }] });
    expect(counts().classList).toContain("lg:absolute");
    expect(counts().classList).not.toContain("lg:right-0");
    cleanup();
    // No regency named: nothing hangs below the map, and the counts stay under it.
    draw({ ...NATION, marks: [] });
    expect(counts().classList).not.toContain("lg:absolute");
  });

  test("with no forecast the country stays quiet: no count, no colours, and nothing said of it", () => {
    const page = draw(null);
    expect(page.querySelector(".nation-dots")).toBeTruthy();
    expect(page.querySelector("img")).toBeNull();
    expect(page.querySelector('a[href^="/feed"]')).toBeNull();
    expect(page.textContent).not.toMatch(/Prakiraan|Awas|Siaga/);
    expect(screen.getByRole("link", { name: "Lapor bencana" }).getAttribute("href")).toBe("/report");
  });
});

describe("the emergency door", () => {
  test("with no signal, on a phone that keeps the one-tap page, opens that page as a page of its own", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    vi.stubGlobal("caches", { match: async (path: string) => (path === "/emergency" ? new Response("") : undefined) });
    draw();
    await act(async () => undefined);
    const door = () => screen.getByRole("link", { name: /^Lapor darurat/ });
    expect(door().getAttribute("href")).toBe("/emergency");
    // Signal back: the door is the short conversation again.
    online.mockReturnValue(true);
    await act(async () => {
      dispatchEvent(new Event("online"));
    });
    expect(door().getAttribute("href")).toBe("/report?emergency=1");
  });

  test("with no signal and nothing kept, it stays the short conversation", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    vi.stubGlobal("caches", { match: async () => undefined });
    draw();
    await act(async () => undefined);
    expect(screen.getByRole("link", { name: /^Lapor darurat/ }).getAttribute("href")).toBe("/report?emergency=1");
  });
});
