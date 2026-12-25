import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { LANGUAGES } from "../../../src/copy/languages";
import { makeText } from "../../../src/copy/text";
import { TextContext } from "../../lib/text";
import { PAGE_TEXTS, pickTexts } from "../../lib/texts.server";
import { HomeTongues } from "./HomeTongues";

// Only the words the home page is given, so an example that needs another fails here.
const text = makeText(pickTexts(PAGE_TEXTS.home));
// jsdom scrolls nothing.
const scrolled = vi.fn();
beforeEach(() => {
  scrolled.mockClear();
  Element.prototype.scrollIntoView = function (this: Element, options) {
    scrolled(this, options);
  };
  render(
    <TextContext.Provider value={text}>
      <HomeTongues />
    </TextContext.Provider>,
  );
});

afterEach(cleanup);

const examples = () => [...document.querySelectorAll<HTMLElement>("figure")];
const parts = (figure: HTMLElement) => {
  const said = figure.querySelector("[lang]") as HTMLElement;
  const noted = within(figure).getAllByRole("listitem", { hidden: true });
  return [said.lang, said.textContent, noted.map((fact) => fact.textContent)];
};

test("four languages have their words and what Sigap notes of them, each marked in its own language", () => {
  expect(examples().map(parts)).toEqual([
    ["jv", "Banyu wis tekan dengkul, 20 omah kebanjiran.", ["Banjir", "Tinggi air: Selutut", "20 rumah terendam"]],
    [
      "su",
      "Aya urug di tukangeun lembur, 3 imah katimbun, 2 urang tatu.",
      ["Tanah longsor", "3 rumah rusak berat", "2 orang luka"],
    ],
    [
      "min",
      "Aia gadang masuak rumah, 40 urang alah mangungsi ka musajik.",
      ["Banjir", "40 warga mengungsi", "Titik pengungsian: musajik"],
    ],
    [
      "en",
      "A fire burned down 6 houses near the market, 2 people are missing.",
      ["Kebakaran gedung dan permukiman", "6 rumah rusak berat", "2 orang hilang"],
    ],
  ]);
  // Each says it is an example, and of which language.
  expect(examples().map((figure) => figure.querySelector("p")?.textContent)).toEqual([
    "Contoh: Jawa",
    "Contoh: Sunda",
    "Contoh: Minang",
    "Contoh: English",
  ]);
});

test("the languages are picked on the map by plain radios, the first one to begin with, so no script is needed", () => {
  const picks = within(screen.getByRole("group", { name: "Bahasa" })).getAllByRole<HTMLInputElement>("radio");
  expect(picks.map((pick) => [pick.value, pick.checked])).toEqual([
    ["jv", true],
    ["su", false],
    ["min", false],
    ["en", false],
  ]);
  expect(scrolled).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("radio", { name: "Minang" }));
  expect(picks.map((pick) => pick.checked)).toEqual([false, false, true, false]);
  // Under the map, its example may lie below the screen: it comes up, and no further.
  const shown = [examples()[2]?.parentElement, { block: "nearest" }];
  expect(scrolled.mock.calls).toEqual([shown]);
  // Pressed again, after the page was moved, it does the same.
  fireEvent.click(screen.getByText("Minang", { selector: "label" }));
  expect(scrolled.mock.calls).toEqual([shown, shown]);
  // The stylesheet shows an example by its own radio's id, and hides every other; all share one cell, so nothing
  // under them moves as they change.
  for (const [index, figure] of examples().entries()) {
    expect(figure.classList).toContain("invisible");
    expect(figure.classList).toContain("[grid-area:1/1]");
    expect(figure.className).toContain(`group-has-[#${picks[index]?.id}:checked]/tongues:visible`);
  }
});

test("the example is read out as it is picked, and not when the page's own language changes", () => {
  const live = () => examples()[0]?.parentElement?.getAttribute("aria-live");
  const minang = screen.getByRole("radio", { name: "Minang" });
  expect(live()).toBeFalsy();
  fireEvent.focus(minang);
  expect(live()).toBe("polite");
  fireEvent.blur(minang);
  expect(live()).toBeFalsy();
  // A press that brings no focus, as in Safari.
  fireEvent.click(minang);
  expect(live()).toBe("polite");
});

test("every language the site speaks is named on the map, and the regional ones in words, by the list's own names", () => {
  const named = (without: readonly string[]) =>
    LANGUAGES.filter(([id]) => !without.includes(id))
      .map(([, name]) => name.replace(/^Bahasa /, ""))
      .sort();
  const map = screen.getByRole("group", { name: "Bahasa" }).parentElement as HTMLElement;
  const onMap = [...map.querySelectorAll("li, label")].map((name) => name.textContent);
  expect(onMap.sort()).toEqual(named(["id"]));
  expect(screen.getByText(`${named(["id", "en"]).join(", ")}.`)).toBeTruthy();
});
