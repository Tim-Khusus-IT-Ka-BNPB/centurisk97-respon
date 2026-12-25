import { act, fireEvent, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { renderPage, text } from "../../testing/render";
import { SiteBand } from "./SiteBand";

const band = async () => screen.findByRole("banner");
const home = (header: HTMLElement) => header.querySelector("a[href='/']") as HTMLAnchorElement;

test("the way home is the logo: marked on the home alone, and it changes the page in place", async () => {
  const onHome = renderPage(<SiteBand nav />, { path: "/" });
  const link = home(await band());
  expect(link.textContent).toContain(text("app.brand"));
  expect(link.textContent).toContain(text("home.contact.organisation"));
  expect([link.getAttribute("aria-current"), link.getAttribute("data-discover")]).toEqual(["page", "true"]);
  onHome.unmount();
  renderPage(<SiteBand nav />, { path: "/help" });
  expect(home(await band()).getAttribute("aria-current")).toBeNull();
  // The skip link comes first, in respon's words.
  const first = (await band()).querySelector("a") as HTMLAnchorElement;
  expect([first.textContent, first.getAttribute("href")]).toEqual([text("nav.skip"), "#main"]);
});

test("on a public page 112 stands in the band and leads to the numbers page, a whole page load, and is never a call", async () => {
  renderPage(<SiteBand nav />, { path: "/info" });
  const header = await band();
  const call = header.querySelector("a[href='/numbers']") as HTMLAnchorElement;
  // The number is read on it, and its name says the number and where it leads.
  expect(call.textContent).toBe("112");
  const name = `112 ${text("nav.numbers")}`;
  expect([call.getAttribute("aria-label"), call.title]).toEqual([name, name]);
  // The page is kept at install: the router never asks the server for its route first.
  expect(call.getAttribute("data-discover")).toBeNull();
  expect(header.querySelector("a[href^='tel:']")).toBeNull();
  expect(header.querySelector("summary")).toBeNull();
  // Below 1024px the language and the theme sit in the Lainnya sheet, so the band stays one row.
  expect(header.querySelector("a[href^='/language']")?.className).toContain("hidden lg:inline-flex");
  expect(header.querySelector("form[action='/theme']")?.className).toBe("hidden lg:block");
});

test("a focused page keeps the language and the theme in its band, and has no way to the numbers page", async () => {
  renderPage(<SiteBand nav={false} />, { path: "/track" });
  const header = await band();
  expect(header.querySelector("a[href='/numbers']")).toBeNull();
  expect(header.querySelector("summary")).toBeNull();
  expect(header.querySelector("a[href^='/language']")?.className).not.toContain("hidden lg:inline-flex");
  expect(header.querySelector("form[action='/theme']")?.className).toBe("");
});

test("a report's band opens the numbers over the page: 112 first, the other lines after it, and what to know", async () => {
  renderPage(<SiteBand nav={false} sheet />, { path: "/report/d" });
  const header = await band();
  const opener = header.querySelector("summary") as HTMLElement;
  expect(opener.title).toBe(text("nav.numbers"));
  expect([...opener.querySelectorAll("span")].map((word) => word.textContent)).toEqual([
    text("nav.numbers"),
    text("nav.sheet.close"),
  ]);
  const sheet = within(header).getByRole("region", { name: text("nav.numbers") });
  const rows = within(sheet).getAllByRole("link");
  expect(rows.map((row) => row.getAttribute("href"))).toEqual([
    "tel:112",
    "tel:110",
    "tel:113",
    "tel:115",
    "tel:119",
    "tel:117",
  ]);
  // The one to call before the others is filled with the emergency red, and it alone.
  expect(rows.map((row) => row.className.includes("bg-signal text-on-signal"))).toEqual([
    true,
    false,
    false,
    false,
    false,
    false,
  ]);
  // Who answers is said in words, never as a key of the catalogue.
  expect(rows[0]?.textContent).toContain(text("card.sent.numbers.112"));
  expect(rows[5]?.textContent).toContain(text("card.sent.numbers.117"));
  expect(sheet.textContent).toContain(text("numbers.caution.112"));
  // Escape closes it wherever the focus is, and gives the focus back.
  const details = opener.closest("details") as HTMLDetailsElement;
  details.open = true;
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect([details.open, document.activeElement]).toEqual([false, opener]);
  // The header keeps the language and the call at 320: the theme waits for more room.
  expect(header.querySelector("form[action='/theme']")?.className).toBe("hidden sm:block");
  expect(header.querySelector("a[href^='/language']")?.className).not.toContain("hidden lg:inline-flex");
});

test("a page shown with no connection offers no language and no theme: both need the service", async () => {
  renderPage(<SiteBand nav={false} languages={false} theme={false} />, { path: "/offline" });
  const header = await band();
  expect(header.querySelector("a[href^='/language']")).toBeNull();
  expect(header.querySelector("form")).toBeNull();
  expect(home(header)).not.toBeNull();
});

test("the failure page keeps its theme and drops only the language", async () => {
  renderPage(<SiteBand nav={false} languages={false} />, { path: "/x" });
  const header = await band();
  expect(header.querySelector("a[href^='/language']")).toBeNull();
  expect(within(header).getByRole("button", { name: /Pakai tema/ })).toBeTruthy();
});

test("a theme that could not be kept is said right under the band, and the page stays", async () => {
  vi.stubGlobal("fetch", async () => ({ type: "basic", status: 503 }));
  renderPage(
    <>
      <SiteBand nav />
      <main>Isi</main>
    </>,
    { path: "/help" },
  );
  const header = await band();
  expect(screen.queryByRole("status")).toBeNull();
  await act(async () => fireEvent.click(within(header).getByRole("button", { name: "Pakai tema gelap" })));
  const said = screen.getByRole("status");
  expect(said.textContent).toBe(text("info.warn.failed"));
  expect(said.previousElementSibling).toBe(header);
  expect(screen.getByRole("main").textContent).toBe("Isi");
  expect(within(header).getByRole("button", { name: "Pakai tema gelap" })).toBeTruthy();
  vi.unstubAllGlobals();
});

test("so is a language not kept once its list was closed, until another is tried", async () => {
  vi.stubGlobal("fetch", async () => ({ type: "basic", status: 503 }));
  renderPage(<SiteBand nav />, { path: "/help" });
  const header = await band();
  const dialog = document.querySelector("dialog") as HTMLDialogElement;
  const name = within(dialog).getByRole("button", { name: "English", hidden: true });
  await act(async () => fireEvent.click(name));
  const said = header.nextElementSibling as HTMLElement;
  expect([said.textContent, said.hidden]).toEqual([text("info.warn.failed"), false]);
  vi.stubGlobal("fetch", () => new Promise(() => undefined));
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "English", hidden: true })));
  expect(said.hidden).toBe(true);
  vi.unstubAllGlobals();
});
