import { act, render, renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import { keepsEmergency, useFocusOnChange, useMountFocus, useSettled, useWaitingUntil } from "./hooks";

afterEach(() => vi.useRealTimers());

function Heading({ when }: { readonly when: boolean }) {
  const ref = useMountFocus<HTMLHeadingElement>(when);
  return (
    <h2 ref={ref} tabIndex={-1}>
      Data pelapor
    </h2>
  );
}

describe("page hooks", () => {
  test("focus moves only when the trigger changes after the first render", () => {
    document.body.innerHTML = '<input id="a" /><input id="b" />';
    const { rerender } = renderHook(({ id, trigger }) => useFocusOnChange(id, trigger), {
      initialProps: { id: "a" as string | null, trigger: 1 },
    });
    expect(document.activeElement).toBe(document.body);
    rerender({ id: "b", trigger: 2 });
    expect(document.activeElement?.id).toBe("b");
    rerender({ id: null, trigger: 3 });
    expect(document.activeElement?.id).toBe("b");
    (document.getElementById("a") as HTMLElement).focus();
    rerender({ id: "b", trigger: 3 });
    expect(document.activeElement?.id).toBe("a");
  });

  test("a heading drawn with the page leaves the focus in the field typed in; wanted again, it takes it", () => {
    document.body.innerHTML = '<input id="name" /><div id="page"></div>';
    const page = document.getElementById("page") as HTMLElement;
    page.innerHTML = renderToString(<Heading when />);
    (document.getElementById("name") as HTMLElement).focus();
    const { rerender } = render(<Heading when />, { container: page, hydrate: true });
    expect(document.activeElement?.id).toBe("name");
    rerender(<Heading when={false} />);
    expect(document.activeElement?.id).toBe("name");
    rerender(<Heading when />);
    expect(document.activeElement?.tagName).toBe("H2");
  });

  test("a value settles after its delay, so only the last count is heard", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ value }) => useSettled(value, 300), { initialProps: { value: "1" } });
    rerender({ value: "2" });
    expect(result.current).toBe("1");
    act(() => vi.advanceTimersByTime(300));
    expect(result.current).toBe("2");
  });

  test("sending waits until the retry time, then opens", () => {
    vi.useFakeTimers();
    const now = Date.now();
    const { result, rerender } = renderHook(({ until }) => useWaitingUntil(until), {
      initialProps: { until: (now + 1000) as number | null },
    });
    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current).toBe(false);
    rerender({ until: now - 1 });
    expect(result.current).toBe(false);
    rerender({ until: null });
    expect(result.current).toBe(false);
  });
});

describe("the one-tap page kept for no signal", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("is found where the phone keeps it, and nowhere the phone cannot say", async () => {
    vi.stubGlobal("caches", { match: async () => new Response("") });
    expect(await keepsEmergency()).toBe(true);
    vi.stubGlobal("caches", { match: async () => undefined });
    expect(await keepsEmergency()).toBe(false);
    vi.stubGlobal("caches", { match: async () => Promise.reject(new Error("refused")) });
    expect(await keepsEmergency()).toBe(false);
  });
});
