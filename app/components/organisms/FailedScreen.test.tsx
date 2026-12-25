import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { CopyError } from "../../../src/copy/catalogue";
import { STRAY_MS } from "../../lib/strayPress";
import { renderPage } from "../../testing/render";
import { FailedScreen, HOME_WAIT_MS } from "./FailedScreen";

const PATH = "/reports/LA-231126-01";

// A page whose loader answers as told, one after another.
async function failing(answers: (() => unknown)[]) {
  const asked: number[] = [];
  renderPage(<p>Laporan</p>, {
    path: PATH,
    entry: `${PATH}?saved=sent`,
    errorBoundary: FailedScreen,
    loader: () => {
      asked.push(1);
      return (answers.shift() as () => unknown)();
    },
  });
  const reload = await screen.findByRole("link", { name: "Muat ulang" });
  return { asked, reload };
}

const Nothing = () => null;
const Beranda = () => <p>Beranda</p>;
const lost = () => {
  throw new TypeError("Load failed");
};

// The service's own answer to how it is: a bare word, no JSON.
const healthy = () => new Response("ok");

const failedLoad = () => Promise.reject(new TypeError("Load failed"));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  history.replaceState(null, "");
});

describe("a page that cannot be shown", () => {
  test("where this phone keeps the one-tap page, it offers a report with no signal; elsewhere it does not", async () => {
    vi.stubGlobal("caches", { match: async (path: string) => (path === "/emergency" ? new Response("") : undefined) });
    await failing([lost]);
    expect((await screen.findByRole("link", { name: "Lapor darurat tanpa sinyal" })).getAttribute("href")).toBe(
      "/emergency",
    );
  });

  test.each([
    ["no one-tap page kept", async () => undefined],
    ["the phone's store refusing", async () => Promise.reject(new Error("no"))],
  ])("with %s there is no such offer", async (_why, answer) => {
    const match = vi.fn(answer);
    vi.stubGlobal("caches", { match });
    await failing([lost]);
    await waitFor(() => expect(match).toHaveBeenCalledWith("/emergency"));
    await act(async () => undefined);
    expect(screen.queryByRole("link", { name: "Lapor darurat tanpa sinyal" })).toBeNull();
  });

  test("it says so, with the way to call and the way home", async () => {
    const { reload } = await failing([lost]);
    expect(screen.getByRole("alert").textContent).toMatch(/^Halaman belum bisa dibukaSambungan internet/);
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "#main",
      "/",
      "/reports/LA-231126-01?saved=sent",
      "/",
      "tel:112",
      "tel:117",
    ]);
    // With no script the link itself asks for the page again.
    expect(reload.getAttribute("href")).toBe("/reports/LA-231126-01?saved=sent");
    expect(screen.getByRole("status").textContent).toBe("");
  });

  test("reloading asks the service once at a time, says when it is still gone, and loads the page whole once it answers", async () => {
    const answers: ((answer: Response | Error) => void)[] = [];
    const ask = vi.fn(
      (_path: string) =>
        new Promise<Response>((resolve, reject) => {
          answers.push((answer) => (answer instanceof Error ? reject(answer) : resolve(answer)));
        }),
    );
    const load = vi.fn();
    vi.stubGlobal("fetch", ask);
    vi.stubGlobal("location", { reload: load });
    const { asked, reload } = await failing([lost]);
    const status = screen.getByRole("status");
    fireEvent.click(reload);
    const busy = await screen.findByRole("link", { name: "Memuat ulang..." });
    expect(busy.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(busy);
    expect(ask.mock.calls.map(([path]) => path)).toEqual(["/api/health"]);
    expect(status.textContent).toBe("");
    await act(async () => answers[0]?.(new TypeError("Load failed")));
    expect(status.textContent).toMatch(/^Masih belum bisa dibuka\./);
    expect(load).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link", { name: "Muat ulang" }));
    expect(status.textContent).toBe("");
    await act(async () => answers[1]?.(healthy()));
    expect(load).toHaveBeenCalledOnce();
    expect(asked).toHaveLength(1);
  });

  test("a page left open from the version before is loaded whole for its reader, once", async () => {
    const [ask, load] = [vi.fn(async () => healthy()), vi.fn()];
    vi.stubGlobal("fetch", ask);
    vi.stubGlobal("location", { reload: load });
    history.replaceState({ key: "k", idx: 2 }, "");
    const missing = () => {
      throw new CopyError("Copy key nav.new is missing");
    };
    await failing([missing]);
    await waitFor(() => expect(load).toHaveBeenCalledOnce());
    // The router's own marks stay with it.
    expect(history.state).toEqual({ key: "k", idx: 2, anew: true });
    cleanup();
    await failing([missing]);
    await act(async () => undefined);
    expect([ask.mock.calls.length, load.mock.calls.length]).toEqual([1, 1]);
    cleanup();
    // Any other fault is not mended by it.
    history.replaceState(null, "");
    await failing([lost]);
    await act(async () => undefined);
    expect([ask.mock.calls.length, history.state]).toEqual([1, null]);
  });

  test("the way home is a whole load once the service answers, asked for once", async () => {
    let answer: (answer: Response) => void = () => undefined;
    const ask = vi.fn((_path: string) => new Promise<Response>((resolve) => (answer = resolve)));
    const go = vi.fn();
    vi.stubGlobal("fetch", ask);
    vi.stubGlobal("location", { assign: go, href: `http://localhost${PATH}` });
    await failing([lost]);
    const home = screen.getByRole("link", { name: "Ke halaman awal" });
    // Opened in a tab of its own, it is left to the browser.
    expect([fireEvent.click(home, { ctrlKey: true }), ask.mock.calls.length]).toEqual([true, 0]);
    fireEvent.click(home);
    expect(document.querySelector(".nav-progress")).toBeTruthy();
    expect(fireEvent.click(home)).toBe(false);
    expect(ask.mock.calls.map(([path]) => path)).toEqual(["/api/health"]);
    expect(go).not.toHaveBeenCalled();
    await act(async () => answer(healthy()));
    expect(document.querySelector(".nav-progress")).toBeTruthy();
    expect(fireEvent.click(home)).toBe(false);
    expect([go.mock.calls, ask.mock.calls.length]).toEqual([[["/"]], 1]);
    // Back brings this page as it stood, and the way works again.
    act(() => void window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    expect(document.querySelector(".nav-progress")).toBeNull();
    fireEvent.click(home);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  test("a service that refuses, or does not answer in time, leaves the way home to the router", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const [ask, asked] = [vi.fn(), vi.fn(() => null)];
    const answers = [async () => Response.json({}, { status: 503 }), () => new Promise<Response>(() => undefined)];
    vi.stubGlobal("fetch", ask);
    for (const answer of answers) {
      ask.mockImplementation(answer);
      const Site = createRoutesStub([
        {
          ErrorBoundary: FailedScreen,
          HydrateFallback: Nothing,
          children: [
            { path: "/", loader: asked, Component: Beranda },
            { path: "/reports", loader: lost },
          ],
        },
      ]);
      render(<Site initialEntries={["/reports"]} />);
      fireEvent.click(await screen.findByRole("link", { name: "Ke halaman awal" }));
      await act(async () => vi.advanceTimersByTimeAsync(HOME_WAIT_MS));
      expect(await screen.findByText("Beranda")).toBeTruthy();
      cleanup();
    }
    expect([ask.mock.calls.length, asked.mock.calls.length]).toEqual([2, 2]);
  });

  test("the way home shows the line at the top while it is on its way, and says when the home does not come either", async () => {
    // With no signal nothing is asked of the service first.
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const ask = vi.fn(failedLoad);
    vi.stubGlobal("fetch", ask);
    let answer: (failed: Error) => void = () => undefined;
    const home = () =>
      new Promise((_, reject) => {
        answer = reject;
      });
    // As on the site: one page stands in for any page that cannot be shown.
    const Site = createRoutesStub([
      {
        ErrorBoundary: FailedScreen,
        HydrateFallback: Nothing,
        children: [
          { path: "/", loader: home },
          { path: "/reports", loader: lost },
        ],
      },
    ]);
    render(<Site initialEntries={["/reports"]} />);
    const way = await screen.findByRole("link", { name: "Ke halaman awal" });
    expect(document.querySelector(".nav-progress")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("");
    for (const _press of ["from Laporan saya", "from the home itself"]) {
      await act(async () => fireEvent.click(way));
      expect(document.querySelector(".nav-progress")).toBeTruthy();
      expect(screen.getByRole("status").textContent).toBe("");
      await act(async () => answer(new TypeError("Load failed")));
      expect(await screen.findByText(/^Masih belum bisa dibuka\./)).toBeTruthy();
      expect(document.querySelector(".nav-progress")).toBeNull();
    }
    expect(ask).not.toHaveBeenCalled();
  });

  test("the second of two quick presses on the link that led here does not call", async () => {
    const { reload } = await failing([lost]);
    const call = document.querySelector('a[href="tel:112"]') as HTMLElement;
    const press = (since: number) => {
      const event = new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 });
      Object.defineProperty(event, "timeStamp", { value: since });
      return call.dispatchEvent(event);
    };
    expect(reload).toBeTruthy();
    expect(press(performance.now())).toBe(false);
    expect(press(performance.now() + STRAY_MS)).toBe(true);
  });
});
