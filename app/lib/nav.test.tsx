import { act, render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import { useOnline } from "./hooks";
import { isCurrent, NAV, wholeLoad } from "./nav";

const Signal = () => <p>{useOnline() ? "on" : "off"}</p>;

afterEach(() => vi.restoreAllMocks());

describe("the menus' current place", () => {
  test("the home only on itself; any other on itself and the pages under it, never on a longer name", () => {
    expect(isCurrent("/", "/")).toBe(true);
    expect(isCurrent("/feed", "/")).toBe(false);
    expect(isCurrent("/feed/abc", "/feed")).toBe(true);
    expect(isCurrent("/reports", "/reports")).toBe(true);
    expect(isCurrent("/reports/LA-1", "/reports")).toBe(true);
    // The report is not Laporan saya.
    expect(isCurrent("/reports", "/report")).toBe(false);
    // Edukasi siaga is its own page now: its row marks it, never Bantuan.
    expect(isCurrent("/prepare", NAV.education.to)).toBe(true);
    expect(isCurrent("/help", NAV.education.to)).toBe(false);
  });

  test("the pages kept at install are reached by a whole page load, a section of them too", () => {
    for (const to of ["/prepare", "/prepare#prepare-gempa", "/numbers", "/numbers?x=1"])
      expect(wholeLoad(to), to).toBe(true);
    for (const to of ["/help", "/prepared", "/numbersx", "/", "/help#help-education"])
      expect(wholeLoad(to), to).toBe(false);
  });

  test("a draft's own page loads whole; the start page and the report pages do not", () => {
    for (const to of ["/report/d-1", "/report/d-1?q=suka"]) expect(wholeLoad(to), to).toBe(true);
    for (const to of ["/report", "/report?discard=p-1", "/reports", "/reports/LA-1", "/xreport/d-1"])
      expect(wholeLoad(to), to).toBe(false);
  });
});

describe("the signal", () => {
  test("the server takes it the phone has signal; the page follows it going and coming back", () => {
    expect(renderToString(<Signal />)).toContain("on");
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const view = render(<Signal />);
    expect(view.container.textContent).toBe("on");
    online.mockReturnValue(false);
    act(() => void dispatchEvent(new Event("offline")));
    expect(view.container.textContent).toBe("off");
    online.mockReturnValue(true);
    act(() => void dispatchEvent(new Event("online")));
    expect(view.container.textContent).toBe("on");
    view.unmount();
  });
});
