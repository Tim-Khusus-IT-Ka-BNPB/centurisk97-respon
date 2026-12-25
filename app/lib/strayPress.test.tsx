import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

// Each test starts as a page load of its own, on a clock the test turns.
let time = 0;
let useNoStrayCalls: typeof import("./strayPress")["useNoStrayCalls"];
let STRAY_MS: number;
beforeEach(async () => {
  vi.resetModules();
  ({ useNoStrayCalls, STRAY_MS } = await import("./strayPress"));
  time = 0;
  vi.spyOn(performance, "now").mockImplementation(() => time);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Page() {
  useNoStrayCalls();
  const { pathname } = useLocation();
  return (
    <>
      <p>{pathname}</p>
      <a href="tel:112">
        <span>Telepon 112</span>
      </a>
      <a href="#main">Isi</a>
    </>
  );
}
const open = (path: string) => {
  const router = createMemoryRouter([{ path: "*", Component: Page }], { initialEntries: [path] });
  return { router, page: render(<RouterProvider router={router} />) };
};

// Whether a press at that moment is let through; the test browser calls no one.
function pressed(name: string, at: number, detail = 1) {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, detail });
  Object.defineProperty(event, "timeStamp", { value: at });
  let went = true;
  const read = (seen: Event) => {
    went = !seen.defaultPrevented;
    seen.preventDefault();
  };
  window.addEventListener("click", read, { once: true });
  screen.getByText(name).dispatchEvent(event);
  return went;
}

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
