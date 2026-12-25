import { act, cleanup, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { keepsEmergency, useFocusOnChange, useSubmitInMemory, useWaitingUntil } from "./hooks";

const submitted = vi.hoisted(() => [] as unknown[][]);
// When the send has its answer.
const answer = vi.hoisted(() => ({ come: Promise.resolve() }));
vi.mock("react-router", async (actual) => ({
  ...(await actual<typeof import("react-router")>()),
  useSubmit:
    () =>
    (...args: unknown[]) => {
      submitted.push(args);
      return answer.come;
    },
}));
const copied = vi.hoisted(() => [] as FormData[]);
// A picked photo the phone cannot read any more.
const disk = vi.hoisted(() => ({ lost: null as File | null }));
vi.mock("./uploads", () => ({
  withFilesInMemory: async (form: FormData) => {
    copied.push(form);
    if (disk.lost !== null) {
      // jsdom's form does not carry a picked file.
      form.set("photo", disk.lost);
      throw new DOMException("gone", "NotReadableError");
    }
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

  test("a field with what is wrong with it brings both in sight, and its name last", () => {
    document.body.innerHTML =
      '<label id="hour-name" for="hour">Pukul</label><input id="hour"><p id="hour-error">Belum terbaca</p>';
    const seen: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element, options) {
      seen.push(this.id);
      expect(options).toEqual({ block: "nearest", behavior: "instant" });
    };
    const { rerender } = renderHook(({ trigger }) => useFocusOnChange("hour", trigger), {
      initialProps: { trigger: 1 },
    });
    rerender({ trigger: 2 });
    expect(document.activeElement?.id).toBe("hour");
    expect(seen).toEqual(["hour-error", "hour", "hour-name"]);
  });

  test("what is wrong is told aloud where the focus is on the field already, anew at each try", () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<input id="hour"><p id="hour-error">Belum terbaca</p>';
    const role = () => document.getElementById("hour-error")?.getAttribute("role");
    const { rerender } = renderHook(({ trigger }) => useFocusOnChange("hour", trigger), {
      initialProps: { trigger: 1 },
    });
    // The focus that comes to the field tells it.
    rerender({ trigger: 2 });
    act(() => vi.runAllTimers());
    expect(role()).toBeNull();
    for (const trigger of [3, 4]) {
      rerender({ trigger });
      expect(role()).toBeNull();
      act(() => vi.runAllTimers());
      expect(role()).toBe("alert");
    }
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

  test("pressed again while it is on its way it sends nothing; once answered it sends again", async () => {
    let come = () => {};
    answer.come = new Promise((resolve) => (come = resolve));
    const { getByRole } = render(<Plain />);
    fireEvent.click(getByRole("button"));
    // While its files are copied, and after.
    fireEvent.click(getByRole("button"));
    await waitFor(() => expect(submitted).toHaveLength(1));
    fireEvent.click(getByRole("button"));
    expect(copied).toHaveLength(1);
    await act(async () => come());
    fireEvent.click(getByRole("button"));
    await waitFor(() => expect(submitted).toHaveLength(2));
  });

  test("a photo the phone can no longer read goes as a broken one, for the page to refuse", async () => {
    disk.lost = new File(["a photo"], "foto.jpg", { type: "image/jpeg" });
    const { getByRole } = render(<Photo />);
    fireEvent.click(getByRole("button"));
    await waitFor(() => expect(submitted).toHaveLength(1));
    disk.lost = null;
    const form = submitted[0]?.[0] as FormData;
    expect(form.get("recordId")).toBe("r1");
    const photo = form.get("photo") as File;
    expect([photo.name, photo.type, photo.size]).toEqual(["foto.jpg", "image/jpeg", 1]);
  });
});
