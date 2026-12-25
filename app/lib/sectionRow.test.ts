import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { slideToSections } from "./sectionRow";

let stop: () => void;
const slid = vi.fn();
beforeEach(() => {
  Element.prototype.scrollIntoView = slid;
  slid.mockClear();
  stop = slideToSections(document);
});
afterEach(() => stop());

// The test browser cannot tell a focus the keyboard gave from a press: each time says which it is.
const focus = (html: string, byKeyboard: boolean) => {
  document.body.innerHTML = html;
  const link = document.body.firstElementChild as HTMLElement;
  const matches = link.matches.bind(link);
  const told = (selector: string) => matches(selector.replace(":focus-visible", byKeyboard ? "" : ":not(*)"));
  Object.assign(link, { matches: told });
  link.focus();
  return link;
};
const SECTION = '<a href="#a" data-section-link="a">Janji</a>';

test("a section the keyboard moves to slides in whole, sideways alone; one pressed stays under the finger", () => {
  const link = focus(SECTION, true);
  expect(slid.mock.contexts).toEqual([link]);
  expect(slid).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
  focus(SECTION, false);
  focus('<a href="#b">Lain</a>', true);
  expect(slid).toHaveBeenCalledTimes(1);
  stop();
  focus(SECTION, true);
  expect(slid).toHaveBeenCalledTimes(1);
});
