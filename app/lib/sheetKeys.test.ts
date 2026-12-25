import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { sheetKeys } from "./sheetKeys";

let stop: () => void;
const one = <T extends HTMLElement>(selector: string) => document.querySelector(selector) as T;
const sheet = () => one<HTMLDetailsElement>("details");
beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML =
    '<a href="#main">Lewati</a><div><details open><summary>Lainnya</summary><a href="/help">Bantuan</a></details></div>';
  stop = sheetKeys(one("div"));
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});
// A key pressed where the focus is, and the focus it moves.
const press = (key: string, to?: string) => {
  (document.activeElement as Element).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  if (to) one(to).focus();
  vi.runAllTimers();
};

test("Tab within the sheet leaves it open, and past its last row closes it, the focus where it went", () => {
  one("summary").focus();
  press("Tab", "details a");
  expect(sheet().open).toBe(true);
  // What the page focuses itself, as a new question, closes nothing.
  one("a").focus();
  vi.runAllTimers();
  expect(sheet().open).toBe(true);
  one("details a").focus();
  press("Tab", "a");
  expect([sheet().open, document.activeElement]).toEqual([false, one("a")]);
});

test("Escape closes it wherever the focus is, and gives the focus to its opener; closed, it takes no key", () => {
  one("a").focus();
  press("Enter");
  expect(sheet().open).toBe(true);
  press("Escape");
  expect([sheet().open, document.activeElement]).toEqual([false, one("summary")]);
  one("a").focus();
  press("Escape");
  expect(document.activeElement).toBe(one("a"));
  sheet().open = true;
  stop();
  press("Escape");
  expect(sheet().open).toBe(true);
});
