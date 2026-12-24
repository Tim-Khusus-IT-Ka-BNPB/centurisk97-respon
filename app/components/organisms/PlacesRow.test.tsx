import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { renderPage } from "../../testing/render";
import { PlacesRow } from "./PlacesRow";

const row = async () => screen.findByRole("navigation", { name: "Menu utama" });
const here = (nav: HTMLElement) =>
  within(nav)
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.textContent);

test("names the places in their order, then Laporan saya and the report button, from 1024px and sticky", async () => {
  renderPage(<PlacesRow />, { path: "/info" });
  const nav = await row();
  expect(
    within(nav)
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]),
  ).toEqual([
    ["Info daerah", "/info"],
    ["Situasi terkini", "/feed"],
    ["Orang hilang", "/missing"],
    ["Nomor penting", "/numbers"],
    ["Bantuan", "/help"],
    ["Laporan saya", "/reports"],
    ["Lapor bencana", "/report"],
  ]);
  expect(nav.className).toContain("sticky");
  expect(nav.className).toContain("lg:block");
  expect(here(nav)).toEqual(["Info daerah"]);
  // The report button is the one filled mark, in BNPB's orange.
  const filled = within(nav)
    .getAllByRole("link")
    .filter((link) => /(^| )bg-/.test(link.className));
  expect(filled.map((link) => [link.textContent, link.className.includes("bg-accent")])).toEqual([
    ["Lapor bencana", true],
  ]);
});

test("a card of Situasi terkini marks Situasi terkini; the report pages mark nothing; the about page marks nothing", async () => {
  const marks: Record<string, string[]> = {};
  for (const [path, entry] of [
    ["/feed/:cardId", "/feed/abc"],
    ["/report", "/report"],
    ["/about", "/about"],
    ["/track", "/track"],
  ] as const) {
    const view = renderPage(<PlacesRow />, { path, entry });
    marks[entry] = here(await row());
    view.unmount();
  }
  expect(marks).toEqual({ "/feed/abc": ["Situasi terkini"], "/report": [], "/about": [], "/track": [] });
});

test("Laporan saya is marked on its own pages, carries the mark Sigap's tour finds it by, and the kept page loads whole", async () => {
  renderPage(<PlacesRow />, { path: "/reports/:ticketNumber", entry: "/reports/LA-231126-01" });
  const nav = await row();
  expect(here(nav)).toEqual(["Laporan saya"]);
  const own = within(nav).getByRole("link", { name: "Laporan saya" });
  expect(own.getAttribute("data-tour")).toBe("reports");
  // No other place of the row carries the tour's mark.
  expect(nav.querySelectorAll("[data-tour]")).toHaveLength(1);
  // The row's links change the page in place; the page kept at install is a whole page load.
  const inPlace = (name: string) => within(nav).getByRole("link", { name }).getAttribute("data-discover");
  expect(["Info daerah", "Laporan saya", "Lapor bencana", "Nomor penting"].map(inPlace)).toEqual([
    "true",
    "true",
    "true",
    null,
  ]);
  // The report button carries its icon before its words.
  expect(within(nav).getByRole("link", { name: "Lapor bencana" }).firstElementChild?.tagName).toBe("svg");
});
