import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createBrowserRouter, Outlet, RouterProvider, ScrollRestoration } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useBackToWhereRead, useScrollKey, useStillOpening } from "./scrollKey";

// What the page was moved to, one after another: a section, or so far down.
const moves: (string | number)[] = [];
// Whether each of them glided.
const glided: boolean[] = [];
const glides = () => glided.push(document.documentElement.style.scrollBehavior === "");
let y = 0;
beforeEach(() => {
  glided.length = 0;
  history.replaceState({ key: "first" }, "", "/privacy");
  moves.length = 0;
  y = 0;
  vi.spyOn(window, "scrollY", "get").mockImplementation(() => y);
  vi.stubGlobal("scrollTo", (_x: number, to: number) => {
    moves.push(to);
    glides();
    y = to;
  });
  Element.prototype.scrollIntoView = function (this: Element) {
    moves.push(this.id);
    glides();
    y = this.id === "rights" ? 8_000 : 2_000;
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Pages() {
  useStillOpening();
  return <Outlet />;
}
function Site() {
  useBackToWhereRead();
  return (
    <>
      <a href="#rights">Ke hak Anda</a>
      <section id="who">Siapa kami</section>
      <section id="rights">Hak Anda</section>
      <Pages />
      <ScrollRestoration getKey={useScrollKey()} />
    </>
  );
}

// The browser's own jump within the page, as a plain link makes it: an entry with no key of the router's.
const jump = async (hash: string) => {
  history.pushState(null, "", hash);
  await act(async () => void window.dispatchEvent(new PopStateEvent("popstate")));
};
const back = () =>
  act(async () => {
    const gone = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
    history.back();
    await gone;
  });

const open = async () => {
  const router = createBrowserRouter([
    {
      Component: Site,
      children: [
        { path: "/privacy", element: <p>Privasi</p> },
        { path: "/about", element: <p>Tentang</p> },
      ],
    },
  ]);
  render(<RouterProvider router={router} />);
  await screen.findByText("Privasi");
  moves.length = 0;
  glided.length = 0;
  return router;
};

test("a page just opened stands in its place at once, and a jump within it glides", async () => {
  const router = await open();
  await act(() => router.navigate("/about"));
  await act(() => router.navigate("/about?a=1"));
  await act(() => router.navigate("/privacy#rights"));
  expect([moves, glided]).toEqual([
    [0, 0, "rights"],
    [false, false, false],
  ]);
  await jump("#who");
  expect(glided.at(-1)).toBe(true);
});

test("Back from a section goes to where the page was read, though the browser was there before the router", async () => {
  const router = await open();
  // Pressed at 500 down; with no glide WebKit is at the section by the time the router hears of it.
  const press = async () => {
    const link = screen.getByText("Ke hak Anda");
    link.addEventListener("click", (event) => event.preventDefault(), { once: true });
    y = 500;
    fireEvent.click(link);
    y = 8_000;
    await jump("#rights");
  };
  await press();
  await back();
  expect([location.hash, y]).toEqual(["", 500]);
  // Read on, then Forward and Back again: to where it was read last.
  y = 900;
  fireEvent.scroll(window);
  await jump("#rights");
  y = 8_000;
  fireEvent.scroll(window);
  await back();
  expect([location.hash, y]).toEqual(["", 900]);
  // From the page's own link to itself, it stands at its top, as any page opened.
  await press();
  await act(() => router.navigate("/privacy"));
  expect(y).toBe(0);
  // Pressed at a section, or elsewhere, it notes nothing.
  await jump("#who");
  fireEvent.click(screen.getByText("Siapa kami"));
  await back();
  expect(y).not.toBe(500);
});

test("Back between sections goes to the one read before, and a way back from another page to where it was left", async () => {
  const router = await open();
  await jump("#rights");
  await jump("#who");
  expect(moves).toEqual(["rights", "who"]);
  await back();
  expect(location.hash).toBe("#rights");
  expect(moves).toEqual(["rights", "who", "rights"]);
  // Read on from there, then to another page and back: where it was left, not the section's first line.
  y = 8_600;
  await act(() => router.navigate("/about"));
  expect(moves.at(-1)).toBe(0);
  await back();
  expect([location.pathname, location.hash, moves.at(-1)]).toEqual(["/privacy", "#rights", 8_600]);
  // The same section pressed again is a jump to its first line.
  await jump("#who");
  await jump("#rights");
  expect(moves.slice(-2)).toEqual(["who", "rights"]);
});

test("the secret of a tracking link is in no name kept with the tab", async () => {
  await open();
  await jump("#t=secret");
  y = 300;
  await jump("#rights");
  await back();
  await jump("#who");
  const setItem = vi.fn();
  vi.stubGlobal("sessionStorage", { setItem });
  fireEvent(window, new Event("pagehide"));
  const written = JSON.stringify(setItem.mock.calls);
  expect(written).toContain("/privacy#rights");
  expect(written).not.toContain("secret");
});
