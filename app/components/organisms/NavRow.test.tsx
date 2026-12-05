import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { renderPage } from "../../testing/render";
import { NavRow } from "./NavRow";

const row = async () => screen.findByRole("navigation", { name: "Menu utama" });
const here = (nav: HTMLElement) =>
  within(nav)
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.textContent);

test("names the places in their order, then Laporan saya and the report button, from 1024px and sticky", async () => {
  renderPage(<NavRow width="max-w-[72rem]" />, { path: "/info" });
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
  // The report button is the one filled mark.
  expect(within(nav).getByRole("link", { name: "Lapor bencana" }).className).toContain("bg-primary");
});

test("a card of Situasi terkini marks Situasi terkini; the report pages mark nothing; the about page marks nothing", async () => {
  const marks: Record<string, string[]> = {};
  for (const [path, entry] of [
    ["/feed/:cardId", "/feed/abc"],
    ["/report", "/report"],
    ["/about", "/about"],
    ["/track", "/track"],
  ] as const) {
    const view = renderPage(<NavRow width="max-w-[72rem]" />, { path, entry });
    marks[entry] = here(await row());
    view.unmount();
  }
  expect(marks).toEqual({ "/feed/abc": ["Situasi terkini"], "/report": [], "/about": [], "/track": [] });
});
