import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { renderPage } from "../../testing/render";
import { TabBar } from "./TabBar";

const bar = async () => screen.findByRole("navigation", { name: "Menu bawah" });
const here = (nav: HTMLElement) =>
  within(nav)
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.getAttribute("href"));
const sheet = () => document.querySelector("details") as HTMLDetailsElement;

afterEach(() => vi.restoreAllMocks());

describe("the bottom bar", () => {
  test("holds the home, Info daerah, the report in its middle, Laporan saya and Lainnya", async () => {
    renderPage(<TabBar />, { path: "/" });
    const nav = await bar();
    const cells = [...(nav.querySelector("ul") as HTMLElement).children].map(
      (cell) => cell.querySelector("a, summary")?.textContent,
    );
    expect(cells).toEqual(["Beranda", "Info daerah", "Lapor", "Laporan saya", "Lainnya"]);
    expect(within(nav).getByRole("link", { name: "Lapor" }).getAttribute("href")).toBe("/report");
    expect(within(nav).getByRole("link", { name: "Laporan saya" }).getAttribute("href")).toBe("/reports");
    expect(here(nav)).toEqual(["/"]);
    // Phones and tablets only, stepping aside while a field is typed in.
    expect(nav.className).toContain("lg:hidden");
    expect(nav.className).toContain("hide-while-typing");
    // No bell, and no tap that calls 112 from the bar.
    expect(nav.querySelector('a[href^="tel:"]')).toBeNull();
  });

  test("every cell's label takes the bar's own size, which large text grows only as far as its cell holds", async () => {
    renderPage(<TabBar />, { path: "/info" });
    const nav = await bar();
    const cells = [...nav.querySelectorAll(":scope > ul > li > a, :scope > ul > li > details > summary")];
    expect(cells).toHaveLength(5);
    // The open page's cell and the others alike: a colour class never takes the size's place.
    for (const cell of cells) expect(cell.className.split(" "), cell.textContent ?? "").toContain("text-tab");
    // A label breaks at a space, never inside a word: a word that cannot fit is shortened in its language.
    for (const cell of cells) expect(cell.outerHTML, cell.textContent ?? "").not.toContain("wrap-anywhere");
  });

  test("Laporan saya is marked on its page and on a report's own page, and nothing else is", async () => {
    renderPage(<TabBar />, { path: "/reports/:ticketNumber", entry: "/reports/LA-231126-01" });
    expect(here(await bar())).toEqual(["/reports"]);
  });

  test("with signal its links stay inside the app", async () => {
    renderPage(<TabBar />, { path: "/" });
    expect(fireEvent.click(within(await bar()).getByRole("link", { name: "Laporan saya" }))).toBe(false);
  });
});

describe("the Lainnya sheet", () => {
  test("names four groups of icon and label rows, then the privacy link; the place open is checked", async () => {
    renderPage(<TabBar />, { path: "/missing" });
    await bar();
    const group = (name: string) => screen.getByRole("region", { name });
    const [emergency, services, guide, settings] = ["Darurat", "Layanan", "Panduan", "Pengaturan"].map(group) as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    const hrefs = (region: HTMLElement) =>
      within(region)
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]);
    expect(hrefs(emergency)).toEqual([
      ["Nomor penting", "/numbers"],
      ["Lapor darurat", "/emergency"],
    ]);
    expect(hrefs(services)).toEqual([
      ["Situasi terkini", "/feed"],
      ["Orang hilang", "/missing"],
    ]);
    expect(hrefs(guide)).toEqual([
      ["Bantuan", "/help"],
      ["Edukasi siaga", "/prepare"],
      ["Tentang", "/about"],
    ]);
    // The pages kept at install are whole page loads, so the router never asks for their routes first.
    const spa = (link: HTMLElement) => link.getAttribute("data-discover");
    expect(spa(within(guide).getByRole("link", { name: "Edukasi siaga" }))).toBeNull();
    expect(spa(within(emergency).getByRole("link", { name: "Nomor penting" }))).toBeNull();
    expect(spa(within(guide).getByRole("link", { name: "Bantuan" }))).toBe("true");
    expect(
      within(settings)
        .getByRole("link", { name: /Ganti bahasa/ })
        .getAttribute("href"),
    ).toContain("/language");
    expect(within(settings).getByRole("button", { name: "Pakai tema gelap" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Kebijakan privasi" }).getAttribute("href")).toBe("/privacy");
    expect(within(services).getByRole("link", { name: "Orang hilang" }).getAttribute("aria-current")).toBe("page");
  });

  test("opens with no script, and closes from its mark, Escape or a tap beside it, focus back on Lainnya", async () => {
    renderPage(<TabBar />, { path: "/info", entry: "/info?code=1" });
    await bar();
    const summary = screen.getByText("Lainnya", { selector: "summary *" }).closest("summary") as HTMLElement;
    const close = screen.getByRole("link", { name: "Tutup menu" });
    // With no script the mark reloads the page as it was, closed.
    expect(close.getAttribute("href")).toBe("/info?code=1");
    for (const shut of [
      () => fireEvent.click(close),
      () => fireEvent.keyDown(sheet(), { key: "Escape" }),
      () => fireEvent.click(sheet().querySelector("span[aria-hidden]") as HTMLElement),
    ]) {
      sheet().open = true;
      shut();
      expect(sheet().open).toBe(false);
      expect(document.activeElement).toBe(summary);
    }
    // Escape on a closed sheet leaves the focus where it is.
    fireEvent.keyDown(sheet(), { key: "Escape" });
    expect(sheet().open).toBe(false);
  });

  test("opening moves the focus to its title", async () => {
    renderPage(<TabBar />, { path: "/" });
    await bar();
    sheet().open = true;
    fireEvent(sheet(), new Event("toggle"));
    expect(document.activeElement?.textContent).toBe("Lainnya");
    expect(document.activeElement?.tagName).toBe("H2");
    // Closing by its own summary leaves the focus to the browser.
    sheet().open = false;
    fireEvent(sheet(), new Event("toggle"));
    expect(document.activeElement?.tagName).toBe("H2");
  });
});
