import { fireEvent, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { renderPage } from "../../testing/render";
import { FeedModes, Filters } from "./FeedFilters";

test("the two views are one switch: the picked half is the page, with a check", async () => {
  renderPage(<FeedModes mode="watch" />, { path: "/feed" });
  const modes = await screen.findByRole("navigation", { name: "Tampilan" });
  expect(
    within(modes)
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("aria-current")]),
  ).toEqual([
    ["Kejadian", null],
    ["Peringatan", "true"],
  ]);
  expect(modes.querySelector("[data-told]")?.textContent).toBe("Peringatan");
  expect(modes.className).toContain("rounded-control");
  expect(modes.className).not.toContain("rounded-full");
});

test("the hazard picked is named on its disclosure, whose choices each keep the time", async () => {
  renderPage(<Filters hazard="flood" period="7" />, { path: "/feed" });
  const picked = await screen.findByRole("link", { name: "7 hari, dipilih" });
  expect(picked.getAttribute("aria-current")).toBe("true");
  // As wide as a finger too, for a word as short as "All".
  expect(picked.className).toContain("min-h-target-min min-w-target-min");
  const choices = screen.getByRole("navigation", { name: "Jenis bencana" });
  const summary = choices.closest("details")?.querySelector("summary");
  expect(summary?.textContent).toBe("Jenis bencana: Banjir");
  expect(within(choices).getByRole("link", { name: "Semua jenis" }).getAttribute("href")).toBe("/feed?period=7");
  expect(within(choices).getByRole("link", { name: "Tanah longsor" }).getAttribute("href")).toBe(
    "/feed?hazard=landslide&period=7",
  );
});

test("a hazard picked by key closes the choices, and the keyboard goes on from the disclosure", async () => {
  renderPage(<Filters hazard={null} period="all" />, { path: "/feed" });
  const choices = await screen.findByRole("navigation", { name: "Jenis bencana" });
  const box = choices.closest("details") as HTMLDetailsElement;
  box.open = true;
  fireEvent.click(within(choices).getByRole("link", { name: "Banjir" }));
  expect(box.open).toBe(false);
  expect(document.activeElement).toBe(box.querySelector("summary"));
});

test("with none picked the disclosure says every kind", async () => {
  renderPage(<Filters hazard={null} period="all" />, { path: "/feed" });
  const choices = await screen.findByRole("navigation", { name: "Jenis bencana" });
  expect(choices.closest("details")?.querySelector("summary")?.textContent).toBe("Jenis bencana: Semua jenis");
  expect(within(choices).getByRole("link", { name: "Semua jenis, dipilih" })).toBeTruthy();
});
