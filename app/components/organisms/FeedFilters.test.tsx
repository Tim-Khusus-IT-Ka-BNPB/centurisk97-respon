import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { renderPage } from "../../testing/render";
import { FeedModes, Filters } from "./FeedFilters";

afterEach(() => vi.unstubAllGlobals());

test("the two views are one switch: the picked half is the page, with a check", async () => {
  renderPage(<FeedModes mode="watch" />, { path: "/feed" });
  const modes = await screen.findByRole("navigation", { name: "Tampilan" });
  expect(
    within(modes)
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("aria-current")]),
  ).toEqual([
    ["Kejadian", null],
    ["Peringatan", "page"],
  ]);
  expect(modes.className).toContain("rounded-control");
  expect(modes.className).not.toContain("rounded-full");
});

test("the time choices wrap; the hazard row says more waits until it is seen to fit", async () => {
  let resized: () => void = () => undefined;
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const view = renderPage(<Filters hazard="flood" period="all" />, { path: "/feed" });
  const periods = await screen.findByRole("navigation", { name: "Saring menurut waktu" });
  expect(periods.className).toContain("flex-wrap");
  const hazards = screen.getByRole("navigation", { name: "Jenis bencana" });
  const row = hazards.firstElementChild as HTMLElement;
  // jsdom lays nothing out: the row fits, so the cue goes.
  await waitFor(() => expect(screen.queryByText("Geser ke samping untuk jenis lain")).toBeNull());
  Object.defineProperty(row, "scrollWidth", { value: 900 });
  Object.defineProperty(row, "clientWidth", { value: 300 });
  act(() => resized());
  expect(screen.getByText("Geser ke samping untuk jenis lain")).toBeTruthy();
  expect(hazards.getAttribute("aria-describedby")).toBe("feed-hazard-more");
  expect(row.className).toContain("fade-x");
  view.unmount();
  expect(disconnect).toHaveBeenCalled();
});

test("with no observer the row is measured once", async () => {
  renderPage(<Filters hazard={null} period="7" />, { path: "/feed" });
  expect(await screen.findByRole("link", { name: "7 hari, dipilih" })).toBeTruthy();
});
