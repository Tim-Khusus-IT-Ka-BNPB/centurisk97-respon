import { fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { renderPage } from "../../testing/render";
import { InfoSearch } from "./InfoSearch";

afterEach(() => vi.restoreAllMocks());

test("a search that cannot be reached says so and offers to try the same search again", async () => {
  renderPage(<InfoSearch query="aceh" unreachable />, { path: "/info" });
  expect(await screen.findByText(/^Pencarian wilayah belum bisa dijangkau sekarang/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Coba lagi" }).getAttribute("href")).toBe("/info?q=aceh");
});

test("searched with no signal, nothing is asked and the page says the search cannot be reached", async () => {
  renderPage(<InfoSearch query="" unreachable={false} />, { path: "/info" });
  const box = await screen.findByRole("searchbox", { name: "Kabupaten, kota, kecamatan, atau desa" });
  expect(screen.queryByText(/belum bisa dijangkau/)).toBeNull();
  // With signal the search goes as a plain GET and nothing is said.
  fireEvent.submit(box.closest("form") as HTMLFormElement);
  expect(screen.queryByText(/belum bisa dijangkau/)).toBeNull();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  fireEvent.change(box, { target: { value: "aceh" } });
  fireEvent.submit(box.closest("form") as HTMLFormElement);
  expect(await screen.findByText(/^Pencarian wilayah belum bisa dijangkau sekarang/)).toBeTruthy();
});
