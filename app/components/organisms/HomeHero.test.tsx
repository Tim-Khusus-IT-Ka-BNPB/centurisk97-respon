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
// The example's words, the language they are marked in, and what Sigap noted of them.
const shown = () => {
  const lines = demo().querySelector("ol") as HTMLElement;
  const said = lines.querySelector("[lang]") as HTMLElement;
  const noted = within(lines).getByText("Terima kasih. Ini yang saya tangkap dari pesan Anda:").nextElementSibling;
  return { lang: said.getAttribute("lang"), said: said.textContent, noted: noted?.textContent };
};
const dot = (name: string) => within(demo()).getByRole("button", { name });

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the example conversation on the home", () => {
  test("turns to the next language every few seconds, through all four and back", async () => {
    motion(false);
    draw();
    // Its lines rise one by one: no empty band waits for the rest.
    expect(demo().querySelectorAll("ol > li")).toHaveLength(1);
    await wait(700);
    expect(demo().querySelectorAll("ol > li")).toHaveLength(2);
    await wait(700);
    expect(shown()).toEqual({
      lang: "jv",
      said: "Banyu wis tekan dengkul, 20 omah kebanjiran.",
      noted: "BanjirTinggi air: Selutut20 rumah terendam",
    });
    expect(dot("Bahasa Jawa").getAttribute("aria-pressed")).toBe("true");
    await wait(7000);
    await wait(1400);
    expect(shown()).toEqual({
      lang: "su",
      said: "Aya urug di tukangeun lembur, 3 imah katimbun, 2 urang tatu.",
      noted: "Tanah longsor3 rumah rusak berat2 orang luka",
    });
    // Only the example shown is drawn.
    expect(demo().querySelectorAll("ol")).toHaveLength(1);
    await wait(7000);
    await wait(1400);
    expect(shown()).toEqual({
      lang: "en",
      said: "A fire burned down 6 houses near the market, 2 people are missing.",
      noted: "Kebakaran gedung dan permukiman6 rumah rusak berat2 orang hilang",
    });
    await wait(7000);
    await wait(1400);
    expect(shown()).toEqual({
      lang: "min",
      said: "Aia gadang masuak rumah, 40 urang alah mangungsi ka musajik.",
      noted: "Banjir40 warga mengungsiTitik pengungsian: musajik",
    });
    await wait(6000);
    await wait(1400);
    expect(shown().lang).toBe("jv");
  });

  test("holds while pointed at or focused, and turns again once left", async () => {
    motion(null);
    draw();
    fireEvent.mouseEnter(demo());
    await wait(21_000);
    expect(shown().lang).toBe("jv");
    fireEvent.mouseLeave(demo());
    await wait(7000);
    await wait(1400);
    expect(shown().lang).toBe("su");
  });

  test("a picked language shows its example and stops the turning", async () => {
    motion(false);
    draw();
    fireEvent.click(dot("Bahasa Minang"));
    await wait(1400);
    expect(shown().lang).toBe("min");
    expect(dot("Bahasa Minang").getAttribute("aria-pressed")).toBe("true");
    expect(dot("Bahasa Jawa").getAttribute("aria-pressed")).toBe("false");
    // The current mark is the same dot as the rest, ringed: never a pill, which has no square size.
    const mark = (name: string) => dot(name).firstElementChild?.className.split(" ") ?? [];
    for (const name of ["Bahasa Minang", "Bahasa Jawa"])
      expect(mark(name)).toEqual(expect.arrayContaining(["size-2", "rounded-full"]));
    expect(mark("Bahasa Minang")).toContain("ring-2");
    expect(mark("Bahasa Jawa")).not.toContain("ring-2");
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
