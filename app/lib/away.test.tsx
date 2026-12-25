import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { AWAY_MS, leavesPage, useAway } from "./away";

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("on the way to another page", () => {
  test("holds until the page is shown again from memory, not at its own first showing", () => {
    const { result } = renderHook(() => useAway());
    expect(result.current[0]).toBe(false);
    act(() => result.current[1]());
    expect(result.current[0]).toBe(true);
    act(() => void window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false })));
    expect(result.current[0]).toBe(true);
    act(() => void window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    expect(result.current[0]).toBe(false);
  });

  test("a way that never ends in a page gives the control back", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useAway());
    act(() => result.current[1]());
    act(() => void vi.advanceTimersByTime(AWAY_MS - 1));
    expect(result.current[0]).toBe(true);
    act(() => void vi.advanceTimersByTime(1));
    expect(result.current[0]).toBe(false);
  });
});

describe("whether a press takes the browser to another page", () => {
  const HERE = "http://localhost/info?q=aceh";
  // What a press on the first thing of that markup came to; held: a handler of the page's own took it.
  const pressed = (html: string, init: MouseEventInit = {}, held = false) => {
    document.body.innerHTML = html;
    let leaves: boolean | undefined;
    const read = (event: Event) => {
      if (held) event.preventDefault();
      leaves = leavesPage(event, HERE);
      event.preventDefault();
    };
    window.addEventListener("click", read, { once: true });
    const thing = document.body.querySelector("[data-press]") ?? document.body.firstElementChild;
    thing?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
    return leaves;
  };

  test.each([
    ['<a href="/numbers">x</a>', true],
    ['<a href="/numbers"><b data-press>x</b></a>', true],
    ['<a href="/info?q=bogor">x</a>', true],
    ['<a href="/info?q=aceh">x</a>', true],
    ['<a href="#top">x</a>', false],
    ['<a href="/info#top">x</a>', true],
    ['<a href="tel:112">x</a>', false],
    ['<a href="https://example.com/">x</a>', false],
    ['<a href="/numbers" target="_blank">x</a>', false],
    ['<a href="/file" download>x</a>', false],
    ["<a>x</a>", false],
    ["<button type='button'>x</button>", false],
    ['<svg><a href="/numbers"><circle data-press /></a></svg>', true],
  ])("%s: %s", (html, leaves) => {
    expect(pressed(html)).toBe(leaves);
  });

  test.each([{ button: 1 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }])(
    "%o opens it elsewhere",
    (init) => {
      expect(pressed('<a href="/numbers">x</a>', init)).toBe(false);
    },
  );

  test("a press the page took itself leads nowhere", () => {
    expect(pressed('<a href="/numbers">x</a>', {}, true)).toBe(false);
  });

  test("a form sent leaves the page; a dialog's own close does not", () => {
    const sent = (method: string) => {
      document.body.innerHTML = `<form method="${method}"></form>`;
      let leaves: boolean | undefined;
      window.addEventListener("submit", (event) => (leaves = leavesPage(event, HERE)), { once: true });
      document.body.firstElementChild?.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }));
      return leaves;
    };
    expect([sent("get"), sent("post"), sent("dialog")]).toEqual([true, true, false]);
  });
});
