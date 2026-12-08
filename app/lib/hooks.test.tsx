import { act, cleanup, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { keepsEmergency, useFocusOnChange, useSubmitInMemory, useWaitingUntil } from "./hooks";

const submitted = vi.hoisted(() => [] as unknown[][]);
vi.mock("react-router", async (actual) => ({
  ...(await actual<typeof import("react-router")>()),
  useSubmit:
    () =>
    (...args: unknown[]) =>
      submitted.push(args),
}));
const copied = vi.hoisted(() => [] as FormData[]);
vi.mock("./uploads", () => ({
  withFilesInMemory: async (form: FormData) => {
    copied.push(form);
    const copy = new FormData();
    copy.set("copy", "1");
    return copy;
  },
}));

afterEach(() => vi.useRealTimers());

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

function Photo() {
  const submit = useSubmitInMemory({ preventScrollReset: true });
  return (
    <form onSubmit={submit}>
      <input type="hidden" name="recordId" value="r1" />
      <button type="submit" name="intent" value="photo">
        Kirim
      </button>
    </form>
  );
}

function Plain() {
  const submit = useSubmitInMemory();
  return (
    <form onSubmit={submit}>
      <button type="submit">Kirim</button>
    </form>
  );
}

describe("a form with a file input", () => {
  afterEach(() => {
    cleanup();
    submitted.length = 0;
    copied.length = 0;
  });

  test("sends a copy of its fields and the pressed button, as a multipart post", async () => {
    const { getByRole } = render(<Photo />);
    const event = new Event("submit", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "submitter", { value: getByRole("button") });
    act(() => {
      getByRole("button").closest("form")?.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(copied[0]?.get("recordId")).toBe("r1");
    expect(copied[0]?.get("intent")).toBe("photo");
    const [form, options] = submitted[0] as [FormData, object];
    expect(form.get("copy")).toBe("1");
    expect(options).toEqual({ method: "post", encType: "multipart/form-data", preventScrollReset: true });
  });

  test("with no options it still posts as multipart", async () => {
    const { getByRole } = render(<Plain />);
    fireEvent.click(getByRole("button"));
    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(submitted[0]?.[1]).toEqual({ method: "post", encType: "multipart/form-data" });
  });
});
