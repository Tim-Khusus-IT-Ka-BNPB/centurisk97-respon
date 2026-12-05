import { act, cleanup, render, screen, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { DocSection, SectionNav } from "./SectionNav";

type Watcher = { callback: IntersectionObserverCallback; watched: Element[]; disconnect: () => void };
let watchers: Watcher[] = [];
class FakeObserver {
  readonly watcher: Watcher;
  constructor(callback: IntersectionObserverCallback) {
    this.watcher = { callback, watched: [], disconnect: vi.fn() };
    watchers.push(this.watcher);
  }
  observe(element: Element) {
    this.watcher.watched.push(element);
  }
  disconnect() {
    this.watcher.disconnect();
  }
}
const seen = (element: Element, isIntersecting = true) =>
  act(() =>
    watchers[0]?.callback(
      [{ target: element, isIntersecting } as unknown as IntersectionObserverEntry],
      {} as IntersectionObserver,
    ),
  );

// The end of the content coming into view, or leaving it.
const end = (isIntersecting: boolean) =>
  act(() => watchers[1]?.callback([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  watchers = [];
});

const ITEMS = [
  { id: "doc-one", label: "Satu", icon: "clock" as const },
  { id: "doc-two", label: "Dua", number: 2 },
  // A section not drawn yet, and one standing outside any section.
  { id: "doc-later", label: "Nanti" },
  { id: "doc-loose", label: "Lepas" },
];
const page = () =>
  render(
    <SectionNav label="Di halaman ini" hint="Geser untuk topik lain" items={ITEMS}>
      <DocSection id="doc-one" title="Satu" icon="clock" count="3 pertanyaan" retired={["doc-old"]}>
        <p>Isi satu</p>
      </DocSection>
      <section>
        <h2 id="doc-two">Dua</h2>
      </section>
      <div id="doc-loose" />
    </SectionNav>,
  );

test("lists its sections as links, numbered where asked, and marks the one in view", () => {
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  const scrolled = vi.fn();
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  page();
  const nav = screen.getByRole("navigation", { name: "Di halaman ini" });
  expect(nav.getAttribute("aria-describedby")).toBe("section-nav-hint");
  expect(
    within(nav)
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]),
  ).toEqual([
    ["Satu", "#doc-one"],
    ["2. Dua", "#doc-two"],
    ["Nanti", "#doc-later"],
    ["Lepas", "#doc-loose"],
  ]);
  // Each section is watched: a section whose heading carries the id is watched whole.
  const [one, two, loose] = watchers[0]?.watched ?? [];
  expect([one?.id, two?.tagName, loose?.id, watchers[0]?.watched.length]).toEqual([
    "doc-one",
    "SECTION",
    "doc-loose",
    3,
  ]);
  const list = nav.querySelector("ul") as HTMLUListElement;
  Object.defineProperties(list, { scrollWidth: { value: 600 }, clientWidth: { value: 300 } });
  list.scrollTo = scrolled;
  seen(two as Element);
  expect(within(nav).getByRole("link", { name: "2. Dua" }).getAttribute("aria-current")).toBe("true");
  expect(scrolled).toHaveBeenCalledWith({ left: -16, behavior: "auto" });
  seen(one as Element, false);
  expect(within(nav).getByRole("link", { name: "2. Dua" }).getAttribute("aria-current")).toBe("true");
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  seen(one as Element);
  expect(within(nav).getByRole("link", { name: "Satu" }).getAttribute("aria-current")).toBe("true");
  expect(scrolled).toHaveBeenLastCalledWith({ left: -16, behavior: "smooth" });
  // With script the observer's mark rules; with none, CSS marks the section the address points at.
  expect(nav.hasAttribute("data-live")).toBe(true);
  expect(nav.querySelector("style")?.textContent).toContain(
    "body:has(#doc-one:target,#doc-one :target) [data-section-nav]:not([data-live]) [data-section-link=doc-one]",
  );
});

test("a section shows its icon and count and keeps its old address; with no observer CSS keeps the mark", () => {
  page();
  expect(screen.getByRole("heading", { level: 2, name: "Satu" }).id).toBe("doc-one-title");
  expect(screen.getByText("3 pertanyaan")).toBeTruthy();
  expect(document.getElementById("doc-old")?.closest("section")?.id).toBe("doc-one");
  expect(document.querySelector("[aria-current]")).toBeNull();
  // An old browser keeps the :target mark: the nav is never set live without the observer.
  expect(screen.getByRole("navigation", { name: "Di halaman ini" }).hasAttribute("data-live")).toBe(false);
});

test("the section chosen by an address wins over the band, and the end of the page marks the last", () => {
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  window.location.hash = "#doc-old";
  page();
  const nav = screen.getByRole("navigation", { name: "Di halaman ini" });
  const marked = () => nav.querySelector('[aria-current="true"]')?.textContent;
  // An old address inside a section marks that section at once.
  expect(marked()).toBe("Satu");
  const [, two] = watchers[0]?.watched ?? [];
  seen(two as Element);
  expect(marked()).toBe("Satu");
  // Once it has scrolled into place, the band takes over again.
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 2000);
  seen(two as Element);
  expect(marked()).toBe("2. Dua");
  // Scrolled to the end, a short last section is marked.
  act(() => window.dispatchEvent(new Event("scroll")));
  end(true);
  expect(marked()).toBe("Lepas");
  end(false);
  expect(marked()).toBe("Lepas");
  // A new address chooses again; one naming nothing here changes nothing.
  act(() => {
    window.location.hash = "#doc-two";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  expect(marked()).toBe("2. Dua");
  act(() => {
    window.location.hash = "#elsewhere";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  expect(marked()).toBe("2. Dua");
  window.location.hash = "";
  vi.restoreAllMocks();
});

test("a page shorter than the screen marks nothing by its end until the visitor scrolls", () => {
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  page();
  const nav = screen.getByRole("navigation", { name: "Di halaman ini" });
  const marked = () => nav.querySelector('[aria-current="true"]')?.textContent;
  // The end is in view at load: no section is marked for it.
  end(true);
  expect(marked()).toBeUndefined();
  // The first scroll with the end still in view marks the last section.
  act(() => window.dispatchEvent(new Event("scroll")));
  expect(marked()).toBe("Lepas");
});

test("a broken escape in the address is read as written, not thrown", () => {
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  window.location.hash = "#%E0";
  page();
  const nav = screen.getByRole("navigation", { name: "Di halaman ini" });
  expect(nav.querySelector('[aria-current="true"]')).toBeNull();
  // An id holding the broken escape itself is still found.
  cleanup();
  render(
    <SectionNav label="Di halaman ini" items={[{ id: "%E0", label: "Aneh" }]}>
      <section id="%E0" />
    </SectionNav>,
  );
  expect(screen.getByRole("link", { name: "Aneh" }).getAttribute("aria-current")).toBe("true");
  window.location.hash = "";
});

test("a row that fits is never scrolled, and a nav with no hint names none", () => {
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  render(
    <SectionNav label="Di halaman ini" items={[{ id: "doc-three", label: "Tiga" }]}>
      <section id="doc-three" />
    </SectionNav>,
  );
  const nav = screen.getByRole("navigation", { name: "Di halaman ini" });
  expect(nav.hasAttribute("aria-describedby")).toBe(false);
  const list = nav.querySelector("ul") as HTMLUListElement;
  list.scrollTo = vi.fn();
  seen(watchers[0]?.watched[0] as Element);
  expect(list.scrollTo).not.toHaveBeenCalled();
});

test("drawn on the server, it leaves the mark to CSS until script runs", () => {
  const html = renderToString(
    <SectionNav label="Di halaman ini" items={[{ id: "doc-four", label: "Empat" }]}>
      <section id="doc-four" />
    </SectionNav>,
  );
  expect(html).toContain('data-section-nav=""');
  expect(html).not.toContain("data-live=");
  // The marks are written as CSS, never escaped as text.
  expect(html).toContain(
    "body:has(#doc-four:target,#doc-four :target) [data-section-nav]:not([data-live]) [data-section-link=doc-four]{",
  );
});
