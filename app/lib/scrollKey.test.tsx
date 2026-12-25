import { act, cleanup, render, screen } from "@testing-library/react";
import { createBrowserRouter, Outlet, RouterProvider, ScrollRestoration } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useScrollKey } from "./scrollKey";

// What the page was moved to, one after another: a section, or so far down.
const moves: (string | number)[] = [];
let y = 0;
beforeEach(() => {
  history.replaceState({ key: "first" }, "", "/privacy");
  moves.length = 0;
  y = 0;
  vi.spyOn(window, "scrollY", "get").mockImplementation(() => y);
  vi.stubGlobal("scrollTo", (_x: number, to: number) => {
    moves.push(to);
    y = to;
  });
  Element.prototype.scrollIntoView = function (this: Element) {
    moves.push(this.id);
    y = this.id === "rights" ? 8_000 : 2_000;
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Site() {
  return (
    <>
      <section id="who">Siapa kami</section>
      <section id="rights">Hak Anda</section>
      <Outlet />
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

test("Back between sections goes to the one read before, and a way back from another page to where it was left", async () => {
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
