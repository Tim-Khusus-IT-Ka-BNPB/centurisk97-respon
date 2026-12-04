import { screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { renderPage } from "../../testing/render";
import { drawnNow, SavedNotice } from "./SavedNotice";

afterEach(() => vi.restoreAllMocks());

const SAVED_TEXT = /^Disimpan di perangkat ini pada/;

test("a page drawn just now, with signal, says nothing", async () => {
  renderPage(<p>isi</p>, { path: "/feed" });
  renderPage(<SavedNotice savedAt={drawnNow()} />, { path: "/feed" });
  await screen.findByText("isi").catch(() => null);
  expect(screen.queryByText(SAVED_TEXT)).toBeNull();
});

test("opened with no signal, or long after it was drawn, it says when it was saved", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const view = renderPage(<SavedNotice savedAt={{ utc: "2026-12-05T03:00:00.000Z", zone: "WIB" }} />, {
    path: "/feed",
  });
  expect(await screen.findByText(/pada 5 Desember 2026, 10\.00 WIB\./)).toBeTruthy();
  view.unmount();
  vi.restoreAllMocks();
  renderPage(<SavedNotice savedAt={{ utc: "2026-12-01T03:00:00.000Z", zone: "WIB" }} />, { path: "/feed" });
  expect(await screen.findByText(SAVED_TEXT)).toBeTruthy();
});
