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
  const lines = demo().querySelector("ol:not([aria-hidden])") as HTMLElement;
  const said = lines.querySelector("[lang]") as HTMLElement;
  const noted = within(lines).getByText("Terima kasih. Ini yang saya catat dari pesan Anda:").nextElementSibling;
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
    expect(demo().querySelectorAll("ol[aria-hidden]")).toHaveLength(3);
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
