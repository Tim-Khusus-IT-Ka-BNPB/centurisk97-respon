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
const draw = (nation: Nation | null = null, words = text) =>
  render(
    <MemoryRouter>
      <TextContext.Provider value={words}>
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
    // Where the words say to call now, the calls come before the emergency report.
    // The regency the map names leads to its own page, the counts to all of them.
    expect(ways).toEqual([
      "/report",
      "tel:112",
      "tel:117",
      "/report?emergency=1",
      "/missing",
      "/info?regency=16.04",
      "/feed?mode=peringatan",
    ]);
    // The names the tour points at.
    for (const id of ["door-report", "door-emergency", "door-missing"])
      expect(section.querySelector(`#${id}`), id).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lapor bencana" }).className).toContain("bg-accent");
  });

  test("the counts say where they lead and that they are a forecast, no official warning", () => {
    draw(NATION);
    const counts = screen.getByRole("link", { name: /66\s*daerah Awas\s*174\s*daerah Siaga/ });
    expect(counts.getAttribute("href")).toBe("/feed?mode=peringatan");
    expect(counts.querySelector("b")?.textContent).toBe("Peringatan");
    expect(counts.querySelector("p")?.textContent).toBe(
      "Prakiraan dibuat 24 Desember 2026, 15.02 WIB Ini prakiraan, bukan peringatan resmi. Peringatan resmi cuaca tetap dari BMKG.",
    );
  });

  test("a long question is set smaller on all but the tallest phones, the page's own never", () => {
    const size = () => screen.getByRole("heading", { level: 1 }).className.includes("max-height:55.99rem");
    draw(NATION);
    expect(size()).toBe(false);
    cleanup();
    draw(NATION, makeText(pickTexts(PAGE_TEXTS.home, null, "jv")));
    expect(size()).toBe(true);
  });

  test("the calls end the first screen, the counts follow the panel on a short phone, and it closes only over them", () => {
    const row = (link: string, page: HTMLElement) => page.querySelector(link)?.closest('[class*=" row-"]')?.className;
    const page = draw(NATION);
    // The box as tall as the first screen reaches to the fifth row, where the calls begin.
    expect(page.querySelector("section")?.className).toContain("before:[grid-area:1/1/6/2]");
    expect(row('a[href="tel:112"]', page)).toContain("row-[5/7]");
    expect(row('a[href="/feed?mode=peringatan"]', page)).toMatch(/ row-3 .* short:row-8 /);
    expect(row('a[href="/missing"]', page)).toContain("short:rounded-b-dock");
    cleanup();
    expect(row('a[href="/missing"]', draw(null))).not.toContain("short:rounded-b-dock");
  });

  test("with no forecast the country stays quiet: no count, no colours, and nothing said of it", () => {
    const page = draw(null);
    expect(page.querySelector(".nation-dots")).toBeTruthy();
    expect(page.querySelector('img[src^="/map/"]')).toBeNull();
    expect(page.querySelector('a[href^="/feed"]')).toBeNull();
    expect(page.textContent).not.toMatch(/Prakiraan|Awas|Siaga/);
    expect(screen.getByRole("link", { name: "Lapor bencana" }).getAttribute("href")).toBe("/report");
  });
});

describe("Sigap greets over the report button", () => {
  const sigap = (nation: Nation | null) =>
    draw(nation).querySelector('img[src="/sigap/small/sapa.webp"]') as HTMLImageElement;

  test("a picture that says nothing and stands in nobody's way", () => {
    const picture = sigap(null);
    expect(picture.alt).toBe("");
    const greeter = picture.closest("[aria-hidden]") as HTMLElement;
    expect(greeter.className).toContain("pointer-events-none");
    expect(greeter.nextElementSibling?.querySelector("a")?.getAttribute("href")).toBe("/report");
  });

  test("but not on a wide map whose name has no place on it: that one stands where he would", () => {
    const label = { x: 492, y: 777, side: "right", up: false } as const;
    const hidden = /min-\[66rem\]:hidden/;
    expect(sigap({ ...NATION, marks: [{ ...WEST, label }] }).parentElement?.className).not.toMatch(hidden);
    cleanup();
    expect(sigap(NATION).parentElement?.className).toMatch(hidden);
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
