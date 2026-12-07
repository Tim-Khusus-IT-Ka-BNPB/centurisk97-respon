import { screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { renderPage } from "../../testing/render";
import { drawnNow, SavedNotice } from "./SavedNotice";

// Whether a page is the worker's kept copy is app/lib/kept.ts's to say (tested there).
let kept = false;
vi.mock("../../lib/kept", () => ({ useKept: () => kept }));
afterEach(() => {
  kept = false;
});

const SAVED_TEXT = /^Disimpan di perangkat ini pada/;

test("a page the server drew fresh says nothing, however old its time reads", async () => {
  renderPage(<SavedNotice savedAt={{ utc: "2026-11-01T03:00:00.000Z", zone: "WIB" }} />, { path: "/feed" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(screen.queryByText(SAVED_TEXT)).toBeNull();
});

test("a page the service worker answered from its kept copy says when its server drew it", async () => {
  kept = true;
  const view = renderPage(<SavedNotice savedAt={{ utc: "2026-12-05T03:00:00.000Z", zone: "WIB" }} />, {
    path: "/feed",
  });
  expect(await screen.findByText(/pada 5 Desember 2026, 10\.00 WIB\./)).toBeTruthy();
  view.unmount();
  // A page may hold it back until it matters, as the tracking page does beside its unreachable note.
  renderPage(<SavedNotice savedAt={drawnNow()} when={false} />, { path: "/track" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(screen.queryByText(SAVED_TEXT)).toBeNull();
});
