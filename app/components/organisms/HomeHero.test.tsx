import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { makeText } from "../../../src/copy/text";
import { TextContext } from "../../lib/text";
import { PAGE_TEXTS, pickTexts } from "../../lib/texts.server";
import { HomeHero } from "./HomeHero";

// Only the words the home page is given, so an example that needs another fails here.
const text = makeText(pickTexts(PAGE_TEXTS.home));

const motion = (reduce: boolean | null) =>
  vi.stubGlobal(
    "matchMedia",
    reduce === null ? undefined : (query: string) => ({ matches: reduce && query.includes("reduce") }),
  );
const draw = () =>
  render(
    <MemoryRouter>
      <TextContext.Provider value={text}>
        <HomeHero sent={false} />
      </TextContext.Provider>
    </MemoryRouter>,
  );
const wait = (ms: number) => act(async () => vi.advanceTimersByTime(ms));
const demo = () => screen.getByRole("figure", { name: "Contoh" });
// Every example, each in the card's one cell.
const cells = () => [...demo().querySelectorAll<HTMLElement>("div.grid > div")];
// The example shown: the words, the language they are marked in, and what Sigap noted of them.
const shown = () => {
  const lines = demo().querySelector(".visible ol") as HTMLElement;
  const said = lines.querySelector("[lang]") as HTMLElement;
  const noted = within(lines).getByText("Terima kasih. Ini yang saya tangkap dari pesan Anda:").nextElementSibling;
  return { lang: said.getAttribute("lang"), said: said.textContent, noted: noted?.textContent };
};
// What a screen reader is given of the example: its lines, the page's stylesheet hiding the invisible.
const heard = () =>
  within(demo())
    .getAllByRole("listitem")
    .map((line) => line.textContent);
const dot = (name: string) => within(demo()).getByRole("button", { name });

beforeEach(() => {
  vi.useFakeTimers();
  // The rule the page's stylesheet gives the class, so the accessibility tree here is the browser's.
  document.head.innerHTML = "<style>.invisible{visibility:hidden}</style>";
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.head.innerHTML = "";
});

describe("the example conversation on the home", () => {
  test("shows each example whole, turning to the next language every few seconds, through all four and back", async () => {
    motion(false);
    draw();
    // All three lines at once, from the first draw: the words, what Sigap noted and the next question.
    expect(heard()).toEqual([
      "Bahasa JawaBanyu wis tekan dengkul, 20 omah kebanjiran.",
      "Terima kasih. Ini yang saya tangkap dari pesan Anda:BanjirTinggi air: Selutut20 rumah terendam",
      "Di desa atau kelurahan mana kejadiannya? Ketik namanya, atau pakai lokasi Anda.",
    ]);
    expect(shown()).toEqual({
      lang: "jv",
      said: "Banyu wis tekan dengkul, 20 omah kebanjiran.",
      noted: "BanjirTinggi air: Selutut20 rumah terendam",
    });
    expect(dot("Bahasa Jawa").getAttribute("aria-pressed")).toBe("true");
    await wait(7000);
    expect(shown()).toEqual({
      lang: "su",
      said: "Aya urug di tukangeun lembur, 3 imah katimbun, 2 urang tatu.",
      noted: "Tanah longsor3 rumah rusak berat2 orang luka",
    });
    expect(heard()).toHaveLength(3);
    await wait(7000);
    expect(shown()).toEqual({
      lang: "en",
      said: "A fire burned down 6 houses near the market, 2 people are missing.",
      noted: "Kebakaran gedung dan permukiman6 rumah rusak berat2 orang hilang",
    });
    await wait(7000);
    expect(shown()).toEqual({
      lang: "min",
      said: "Aia gadang masuak rumah, 40 urang alah mangungsi ka musajik.",
      noted: "Banjir40 warga mengungsiTitik pengungsian: musajik",
    });
    await wait(7000);
    expect(shown().lang).toBe("jv");
  });

  test("keeps every example in the card's one cell, so its height is the tallest one's at every turn", async () => {
    motion(false);
    draw();
    for (const lang of ["jv", "su", "en", "min"]) {
      expect(cells().map((cell) => cell.querySelector("[lang]")?.getAttribute("lang"))).toEqual([
        "jv",
        "su",
        "en",
        "min",
      ]);
      for (const cell of cells()) expect(cell.classList).toContain("[grid-area:1/1]");
      // Those not shown are invisible, so out of the accessibility tree: one example's lines are heard.
      expect(cells().filter((cell) => cell.classList.contains("invisible"))).toHaveLength(3);
      expect(shown().lang).toBe(lang);
      expect(heard()).toHaveLength(3);
      await wait(7000);
    }
  });

  test("a turn fades only where motion is allowed; with less motion the examples just swap", () => {
    motion(false);
    draw();
    expect(cells()).toHaveLength(4);
    for (const cell of cells()) {
      const classes = [...cell.classList];
      expect(classes).toEqual(
        expect.arrayContaining(["motion-safe:transition-[opacity,visibility]", "motion-safe:duration-300"]),
      );
      expect(classes.filter((one) => /^(transition|duration|animate)/.test(one))).toEqual([]);
    }
  });

  test("holds while pointed at or focused, and turns again once left", async () => {
    motion(null);
    draw();
    fireEvent.mouseEnter(demo());
    await wait(21_000);
    expect(shown().lang).toBe("jv");
    fireEvent.mouseLeave(demo());
    await wait(7000);
    expect(shown().lang).toBe("su");
  });

  test("a picked language shows its example and stops the turning", async () => {
    motion(false);
    draw();
    fireEvent.click(dot("Bahasa Minang"));
    expect(shown().lang).toBe("min");
    expect(dot("Bahasa Minang").getAttribute("aria-pressed")).toBe("true");
    expect(dot("Bahasa Jawa").getAttribute("aria-pressed")).toBe("false");
    // The current mark is the same dot as the rest, ringed: never a pill, which has no square size.
    const mark = (name: string) => dot(name).firstElementChild?.className.split(" ") ?? [];
    for (const name of ["Bahasa Minang", "Bahasa Jawa"])
      expect(mark(name)).toEqual(expect.arrayContaining(["size-2", "rounded-full"]));
    expect(mark("Bahasa Minang")).toContain("ring-2");
    expect(mark("Bahasa Jawa")).not.toContain("ring-2");
    expect(mark("Bahasa Jawa")).toContain("bg-muted");
    await wait(21_000);
    expect(shown().lang).toBe("min");
  });

  test("with less motion asked for, it stays on one example until another is picked", async () => {
    motion(true);
    draw();
    await wait(21_000);
    expect(shown().lang).toBe("jv");
    fireEvent.click(dot("English"));
    expect(shown().lang).toBe("en");
  });
});

describe("the emergency door", () => {
  test("with no signal, on a phone that keeps the one-tap page, opens that page as a page of its own", async () => {
    motion(true);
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
    online.mockRestore();
  });

  test("with no signal and nothing kept, it stays the short conversation", async () => {
    motion(true);
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    vi.stubGlobal("caches", { match: async () => undefined });
    draw();
    await act(async () => undefined);
    expect(screen.getByRole("link", { name: /^Lapor darurat/ }).getAttribute("href")).toBe("/report?emergency=1");
    online.mockRestore();
  });
});
