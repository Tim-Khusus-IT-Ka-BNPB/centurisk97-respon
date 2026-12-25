import { act, cleanup, render, screen } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter, type NavigateFunction, Route, Routes, useNavigate } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { useToldPage } from "./toldPage";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// A page that puts the focus on its own question.
function Asks() {
  const question = useRef<HTMLHeadingElement>(null);
  useEffect(() => question.current?.focus(), []);
  return (
    <>
      <h1>Lapor bencana</h1>
      <h2 ref={question} tabIndex={-1}>
        Jenis bencana
      </h2>
    </>
  );
}

let go: NavigateFunction;
// Each page is drawn anew, as each route is.
function Site() {
  go = useNavigate();
  useToldPage();
  return (
    <Routes>
      <Route path="/" element={<h1>Respon Bencana</h1>} />
      <Route
        path="/feed"
        element={
          <main key="feed">
            <h1>Situasi terkini</h1>
            <button type="button">Saring</button>
            <a href="/feed?mode=peringatan">Peringatan</a>
          </main>
        }
      />
      <Route
        path="/prepare"
        element={
          <main key="prepare">
            <h1>Siaga bencana</h1>
            <section id="flood">Banjir</section>
          </main>
        }
      />
      <Route path="/report" element={<Asks />} />
      <Route path="/bare" element={<p>Tanpa judul</p>} />
    </Routes>
  );
}

const site = (
  <MemoryRouter>
    <Site />
  </MemoryRouter>
);
const at = () => document.activeElement?.textContent;
const open = (to: string | number) => act(async () => void go(to as string));

test("a page that takes the place of another is told by its title, and does not move", async () => {
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(site);
  render(site, { container, hydrate: true });
  // The browser told the page it loaded.
  expect(document.activeElement).toBe(document.body);
  const focus = vi.spyOn(HTMLElement.prototype, "focus");
  await open("/feed");
  expect([at(), focus.mock.calls]).toEqual(["Situasi terkini", [[{ preventScroll: true }]]]);
  // The same page asked for with other words leaves the focus where the reader has it.
  screen.getByRole("button").focus();
  await open("/feed?kind=flood");
  expect(at()).toBe("Saring");
  // A link to a section leads there, and one to a section that is not there to the title.
  await open("/prepare#flood");
  expect(at()).toBe("Banjir");
  await open("/feed#gone");
  expect(at()).toBe("Situasi terkini");
  // Back is told too.
  await open(-1);
  expect(at()).toBe("Banjir");
});

test("the same page asked for something else is told once what was pressed is gone, an address put right is not", async () => {
  render(site);
  await open("/feed");
  // Drawn anew, it takes the focus with it.
  const gone = () => act(async () => (document.activeElement as HTMLElement).blur());
  await gone();
  await open("/feed?kind=flood");
  expect(at()).toBe("Situasi terkini");
  await gone();
  await open(-1);
  expect(at()).toBe("Situasi terkini");
  // A switch is told by the half that is on, still reached by Tab.
  const half = screen.getByRole("link");
  half.setAttribute("data-told", "");
  await gone();
  await open("/feed?mode=peringatan");
  expect([at(), half.hasAttribute("tabindex")]).toEqual(["Peringatan", false]);
  await gone();
  await act(async () => void go("/feed", { replace: true }));
  expect(document.activeElement).toBe(document.body);
  // Led on to another page, it is told by its title.
  await act(async () => void go("/prepare", { replace: true }));
  expect(at()).toBe("Siaga bencana");
});

test("a page that has put the focus somewhere itself keeps it there, and one with no title takes none", async () => {
  render(site);
  // Drawn in place of the page that says a page did not come, not with a page load.
  expect(at()).toBe("Respon Bencana");
  await open("/report");
  expect(at()).toBe("Jenis bencana");
  await open("/bare");
  expect(document.activeElement).toBe(document.body);
});
