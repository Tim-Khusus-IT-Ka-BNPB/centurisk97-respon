import { act, cleanup, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { FakeEventSource, line } from "../testing/eventSource";
import { useDeskHears, useDeskLost, useDeskRefresh } from "./deskLive";

const heard = vi.fn();
const refresh = vi.fn();
const later = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const CHANGE = { ticket: "LA-241126-01", revision: 2 };

function Hears() {
  useDeskHears(heard);
  return <p>{useDeskLost() ? "lost" : "there"}</p>;
}
function Refreshes({ hiddenToo = false }: { hiddenToo?: boolean }) {
  useDeskRefresh(refresh, hiddenToo);
  return null;
}
const look = (state: "visible" | "hidden") => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.spyOn(Math, "random").mockReturnValue(0);
  FakeEventSource.made = [];
  heard.mockClear();
  refresh.mockClear();
});
afterEach(() => {
  cleanup();
  // The line is let go a moment after the last listener.
  vi.advanceTimersByTime(5000);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the desk's line", () => {
  test("is one for the whole page, hears what changed, and stays while one page gives way to the next", () => {
    const first = render(<Hears />);
    render(<Hears />);
    expect(FakeEventSource.made.map(({ url }) => url)).toEqual(["/api/desk/events"]);
    act(() => line().opens());
    // Its first opening has missed nothing.
    expect(heard).not.toHaveBeenCalled();
    act(() => line().says("changed", CHANGE));
    expect(heard.mock.calls).toEqual([[CHANGE], [CHANGE]]);
    act(() => line().says("missed"));
    expect(heard).toHaveBeenLastCalledWith(null);
    first.unmount();
    cleanup();
    later(1999);
    render(<Hears />);
    later(5000);
    expect([FakeEventSource.made.length, line().readyState]).toEqual([1, 1]);
    cleanup();
    later(2000);
    expect(line().readyState).toBe(FakeEventSource.CLOSED);
  });

  test("opened again, it may have missed something", () => {
    render(<Hears />);
    act(() => line().opens());
    act(() => line().fails());
    act(() => line().opens());
    expect(heard.mock.calls).toEqual([[null]]);
  });

  test("lost, the browser tries by itself; after a while it is told, and the desk reads each minute until it is back", () => {
    render(<Hears />);
    act(() => line().opens());
    act(() => line().fails());
    act(() => line().fails());
    later(7999);
    expect(screen.getByText("there")).toBeTruthy();
    later(1);
    expect(screen.getByText("lost")).toBeTruthy();
    expect(heard).not.toHaveBeenCalled();
    later(60_000 - 8000);
    later(60_000);
    expect(heard.mock.calls).toEqual([[null], [null]]);
    expect(FakeEventSource.made).toHaveLength(1);
    act(() => line().opens());
    expect(screen.getByText("there")).toBeTruthy();
    heard.mockClear();
    later(120_000);
    expect(heard).not.toHaveBeenCalled();
  });

  test("refused, it is opened anew soon, then less and less often, and soon again once it was back", () => {
    render(<Hears />);
    const gaps: number[] = [];
    for (let n = 0; n < 7; n += 1) {
      const made = FakeEventSource.made.length;
      act(() => line().fails(true));
      let waited = 0;
      while (FakeEventSource.made.length === made && waited < 100_000) {
        later(1000);
        waited += 1000;
      }
      gaps.push(waited);
    }
    expect(gaps).toEqual([3000, 6000, 12_000, 24_000, 48_000, 60_000, 60_000]);
    act(() => line().opens());
    // It stood refused, so it may have missed something.
    expect(heard).toHaveBeenLastCalledWith(null);
    const made = FakeEventSource.made.length;
    act(() => line().fails(true));
    later(3000);
    expect(FakeEventSource.made.length).toBe(made + 1);
  });

  test("not every desk comes back at the same moment", () => {
    vi.spyOn(Math, "random").mockReturnValue(1);
    render(<Hears />);
    act(() => line().fails(true));
    later(4499);
    expect(FakeEventSource.made).toHaveLength(1);
    later(1);
    expect(FakeEventSource.made).toHaveLength(2);
  });

  test("a page drawn on the server has none, and says nothing of it", () => {
    expect(renderToString(<Hears />)).toBe("<p>there</p>");
    expect(FakeEventSource.made).toHaveLength(0);
  });

  test("a browser that cannot keep a line reads as it always did", () => {
    vi.stubGlobal("EventSource", undefined);
    render(<Hears />);
    expect(FakeEventSource.made).toHaveLength(0);
    expect(screen.getByText("there")).toBeTruthy();
  });
});

describe("reading again", () => {
  test("is at once, then once for all that came right after, and not at all when nothing changed", () => {
    render(<Refreshes />);
    later(60_000);
    expect(refresh).not.toHaveBeenCalled();
    for (let n = 0; n < 50; n += 1) act(() => line().says("changed", CHANGE));
    expect(refresh).toHaveBeenCalledTimes(1);
    later(1999);
    expect(refresh).toHaveBeenCalledTimes(1);
    later(1);
    expect(refresh).toHaveBeenCalledTimes(2);
    later(60_000);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  test("slows down while changes keep coming, and is at once again after a quiet while", () => {
    render(<Refreshes />);
    const reads: number[] = [];
    for (let second = 0; second <= 120; second += 1) {
      const before = refresh.mock.calls.length;
      act(() => line().says("changed", CHANGE));
      if (refresh.mock.calls.length > before) reads.push(second);
      const between = refresh.mock.calls.length;
      later(1000);
      if (refresh.mock.calls.length > between) reads.push(second + 1);
    }
    expect(reads).toEqual([0, 2, 6, 14, 30, 50, 70, 90, 110]);
    later(60_000);
    refresh.mockClear();
    act(() => line().says("changed", CHANGE));
    act(() => line().says("changed", CHANGE));
    later(2000);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  test("waits in a tab no one looks at, but for what may not wait", () => {
    render(
      <>
        <Refreshes />
        <Hears />
      </>,
    );
    look("hidden");
    act(() => line().says("changed", CHANGE));
    act(() => line().says("changed", CHANGE));
    expect([refresh.mock.calls.length, heard.mock.calls.length]).toEqual([0, 2]);
    look("visible");
    expect(refresh).toHaveBeenCalledTimes(1);
    cleanup();
    later(5000);
    refresh.mockClear();
    render(<Refreshes hiddenToo />);
    look("hidden");
    act(() => line().says("changed", CHANGE));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  test("a page that is gone reads nothing more", () => {
    const page = render(<Refreshes />);
    render(<Hears />);
    act(() => line().says("changed", CHANGE));
    act(() => line().says("changed", CHANGE));
    page.unmount();
    later(60_000);
    act(() => line().says("changed", CHANGE));
    look("visible");
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
