import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

// Each test starts as a page load of its own, on a clock the test turns.
let time = 0;
let useNoStrayPress: typeof import("./strayPress")["useNoStrayPress"];
let STRAY_MS: number;
beforeEach(async () => {
  vi.resetModules();
  ({ useNoStrayPress, STRAY_MS } = await import("./strayPress"));
  time = 0;
  vi.spyOn(performance, "now").mockImplementation(() => time);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Page() {
  useNoStrayPress();
  const { pathname } = useLocation();
  return (
    <>
      <p>{pathname}</p>
      <a href="tel:112">
        <span>Telepon 112</span>
      </a>
      <a href="#main">Isi</a>
      <dialog>
        <button type="button" onClick={(event) => event.currentTarget.closest("dialog")?.removeAttribute("open")}>
          Tutup
        </button>
      </dialog>
      <details>
        <summary>Lainnya</summary>
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: as the kit's sheet draws it. */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: as above. */}
        <span className="fixed" onClick={(event) => event.currentTarget.parentElement?.removeAttribute("open")}>
          Beside
        </span>
      </details>
    </>
  );
}
const open = (path: string) => {
  const router = createMemoryRouter([{ path: "*", Component: Page }], { initialEntries: [path] });
  return { router, page: render(<RouterProvider router={router} />) };
};

// Whether a press at that moment is let through; the test browser calls no one.
function pressed(name: string, at: number, detail = 1, clientX = 0) {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, detail, clientX });
  Object.defineProperty(event, "timeStamp", { value: at });
  let went = false;
  const read = (seen: Event) => {
    went = !seen.defaultPrevented;
    seen.preventDefault();
  };
  window.addEventListener("click", read);
  screen.getByText(name).dispatchEvent(event);
  window.removeEventListener("click", read);
  return went;
}

test("the second of two quick presses does nothing on the page the first one opened; one elsewhere or later works", async () => {
  const { router } = open("/");
  const heard = vi.fn();
  document.body.addEventListener("click", heard);
  const opened = async (path: string, at: number) => {
    time = at;
    await router.navigate(path);
    await screen.findByText(path);
  };
  pressed("Isi", 10_000);
  await opened("/missing", 10_050);
  heard.mockClear();
  expect(pressed("Isi", 10_200)).toBe(false);
  expect(heard).not.toHaveBeenCalled();
  // The next one is pressed on this page.
  expect(pressed("Isi", 10_300)).toBe(true);
  await opened("/feed", 10_350);
  expect(pressed("Isi", 10_400, 1, 30)).toBe(true);
  await opened("/help", 10_450);
  expect(pressed("Isi", 10_400 + STRAY_MS, 1, 30)).toBe(true);
  document.body.removeEventListener("click", heard);
});

test("a press that comes with a new page never calls; a later one does, and one by keyboard always", async () => {
  const { router } = open("/");
  expect(pressed("Telepon 112", 5_000)).toBe(true);
  time = 10_000;
  await router.navigate("/missing");
  await screen.findByText("/missing");
  // Made on the page before and only answered now, and right after it changed.
  expect(pressed("Telepon 112", 9_990)).toBe(false);
  expect(pressed("Telepon 112", 10_000 + STRAY_MS - 1, 2)).toBe(false);
  // Only a call is held back, and the keyboard makes no stray press.
  expect(pressed("Isi", 10_100)).toBe(true);
  expect(pressed("Telepon 112", 10_100, 0)).toBe(true);
  expect(pressed("Telepon 112", 10_000 + STRAY_MS)).toBe(true);
  // The same page asked for with another search is the same page.
  time = 20_000;
  await router.navigate("/missing?q=a");
  expect(pressed("Telepon 112", 20_100)).toBe(true);
});

test.each([
  ["a dialog", "dialog", "Tutup"],
  ["a sheet", "details", "Beside"],
])("right after a press closed %s one at the same spot does nothing, but by keyboard", async (_what, over, closer) => {
  open("/missing");
  const layer = document.querySelector(over) as HTMLElement;
  layer.setAttribute("open", "");
  const heard = vi.fn();
  document.body.addEventListener("click", heard);
  // A press that leaves it open holds nothing back, and neither does one closed by Escape.
  pressed("Isi", 9_000);
  await new Promise((resolve) => setTimeout(resolve));
  expect(pressed("Isi", 9_100)).toBe(true);
  await new Promise((resolve) => setTimeout(resolve));
  layer.removeAttribute("open");
  await new Promise((resolve) => setTimeout(resolve));
  expect(pressed("Isi", 9_200)).toBe(true);
  layer.setAttribute("open", "");
  heard.mockClear();
  pressed(closer, 10_000);
  await new Promise((resolve) => setTimeout(resolve));
  heard.mockClear();
  expect([pressed("Isi", 10_150, 2), pressed("Telepon 112", 10_000 + STRAY_MS - 1)]).toEqual([false, false]);
  expect(heard).not.toHaveBeenCalled();
  // By keyboard, meant for something else, or later.
  expect([pressed("Isi", 10_150, 0), pressed("Isi", 10_150, 1, 30), pressed("Isi", 10_150 + STRAY_MS, 1, 30)]).toEqual([
    true,
    true,
    true,
  ]);
  expect(heard).toHaveBeenCalledTimes(3);
  document.body.removeEventListener("click", heard);
});

test("the press that is held back takes no focus either, which goes before its click", async () => {
  open("/missing");
  const sheet = document.querySelector("details") as HTMLElement;
  sheet.setAttribute("open", "");
  const kept = (at: number) => {
    const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true, detail: 1 });
    Object.defineProperty(event, "timeStamp", { value: at });
    return !screen.getByText("Isi").dispatchEvent(event);
  };
  expect(kept(9_000)).toBe(false);
  pressed("Beside", 10_000);
  await new Promise((resolve) => setTimeout(resolve));
  expect([kept(10_150), kept(10_000 + STRAY_MS)]).toEqual([true, false]);
});

test("what a sheet's row opens in its place takes a press at once, but never the row's own double", async () => {
  open("/missing");
  const sheet = document.querySelector("details") as HTMLElement;
  const chooser = document.querySelector("dialog") as HTMLElement;
  sheet.setAttribute("open", "");
  sheet.addEventListener("click", () => chooser.setAttribute("open", ""));
  pressed("Beside", 10_000);
  await new Promise((resolve) => setTimeout(resolve));
  expect(pressed("Tutup", 10_100)).toBe(false);
  expect(chooser.hasAttribute("open")).toBe(true);
  expect(pressed("Tutup", 10_300, 1, 30)).toBe(true);
  expect(chooser.hasAttribute("open")).toBe(false);
});

test("a page loaded whole counts from the moment it was asked for, one drawn in another's place from then", () => {
  // Taken over by the script late, on a slow phone: it was long in view, so it calls.
  time = 3_000;
  const { page } = open("/missing");
  expect(pressed("Telepon 112", STRAY_MS - 1)).toBe(false);
  expect(pressed("Telepon 112", 3_010)).toBe(true);
  page.unmount();
  // The page that says this one cannot be shown, at the same address.
  time = 8_000;
  open("/missing");
  expect(pressed("Telepon 112", 8_200)).toBe(false);
  expect(pressed("Telepon 112", 8_000 + STRAY_MS)).toBe(true);
});
