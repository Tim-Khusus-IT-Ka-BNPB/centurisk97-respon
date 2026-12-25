import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { renderPage } from "../testing/render";
import { type Args, routeElement, visit } from "../testing/routes";
import OfflineRoute, * as offline from "./offline";

// The page for no signal runs a script of its own, with nothing of the app: here with a page and a phone of the test's.
describe("the page for no signal, once the signal is back", () => {
  const reload = vi.fn();
  const lost = () => Promise.reject(new TypeError("offline"));
  const well = async () => ({ ok: true });
  let answer: () => Promise<{ ok: boolean }> = lost;
  // Each time it asked the service, in seconds since the test began.
  let asked: number[] = [];
  let [hidden, online] = [false, true];

  // One load of the page; what it hears is told to it by name.
  const load = (pathname = "/feed") => {
    const heard = new Map<string, (event: object) => void>();
    const addEventListener = (name: string, run: (event: object) => void) => heard.set(name, run);
    const page = {
      getElementById: () => ({ addEventListener }),
      addEventListener,
      get hidden() {
        return hidden;
      },
    };
    const script = document.querySelector("script[nonce]") as HTMLScriptElement;
    const run = new Function("location", "document", "addEventListener", script.textContent as string);
    run({ pathname, reload }, page, addEventListener);
    return (name: string) => heard.get(name)?.({ preventDefault: () => undefined });
  };
  const wait = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

  beforeEach(async () => {
    const loaderData = offline.loader({ request: visit(), context: { nonce: "n" } } as Args);
    renderPage(routeElement(OfflineRoute, { loaderData }), { path: "/feed" });
    await screen.findByRole("heading", { name: "Tidak ada sinyal" });
    vi.useFakeTimers();
    [asked, answer, hidden, online] = [[], lost, false, true];
    reload.mockClear();
    history.replaceState({ key: "the-router's" }, "");
    const began = Date.now();
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    vi.stubGlobal("fetch", (address: string) => {
      expect(address).toBe("/api/health");
      asked.push((Date.now() - began) / 1000);
      return answer();
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    history.replaceState(null, "");
  });

  test("it asks the service until that answers well, and only then for the page, once", async () => {
    load();
    await wait(100);
    expect(asked).toEqual([0, 5, 15, 35, 65, 95]);
    answer = async () => ({ ok: false });
    await wait(30);
    expect(reload).not.toHaveBeenCalled();
    // On a slow line the answer to one comes after the next was asked.
    let late: (answer: { ok: boolean }) => void = () => undefined;
    answer = () =>
      new Promise((resolve) => {
        late = resolve;
      });
    await wait(30);
    answer = well;
    await wait(30);
    expect(reload).toHaveBeenCalledOnce();
    late({ ok: true });
    await wait(3600);
    expect(reload).toHaveBeenCalledOnce();
    expect(asked.slice(6)).toEqual([125, 155, 185]);
  });

  test("a press asks for the page at once, whatever the service says", () => {
    load()("click");
    expect(reload).toHaveBeenCalledOnce();
  });

  test("on a phone with no signal it asks when that comes back, each time anew", async () => {
    online = false;
    const tell = load();
    await wait(100);
    expect(asked).toEqual([]);
    tell("online");
    await wait(10);
    tell("online");
    await wait(5);
    expect(asked).toEqual([100, 105, 110, 115]);
    answer = well;
    tell("online");
    await wait(0);
    expect(reload).toHaveBeenCalledOnce();
    // The page asked for is on its way.
    tell("online");
    expect(asked).toHaveLength(5);
  });

  test("where the page asked for still does not open, each next try waits twice as long, up to 5 minutes, whatever the signal does", async () => {
    answer = well;
    for (const seconds of [0, 5, 10, 20, 40, 80, 160, 300, 300]) {
      reload.mockClear();
      const tell = load();
      if (seconds > 0) await wait(seconds - 1);
      tell("online");
      await wait(0);
      expect(reload).toHaveBeenCalledTimes(seconds > 0 ? 0 : 1);
      await wait(1);
      expect(reload).toHaveBeenCalledOnce();
    }
    // What the router keeps in this address's history stays.
    expect(history.state).toMatchObject({ key: "the-router's", reloaded: { times: 9 } });
    // It opened, and is lost again some minutes later: that is of another time.
    await wait(300);
    reload.mockClear();
    load();
    await wait(0);
    expect(reload).toHaveBeenCalledOnce();
    // The signal comes back long after the page opened: it has waited enough.
    online = false;
    const tell = load();
    await wait(60);
    tell("online");
    await wait(0);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  test("out of view it asks only when the signal comes back, and again once it is looked at", async () => {
    const tell = load();
    hidden = true;
    tell("visibilitychange");
    await wait(100);
    expect(asked).toEqual([0]);
    tell("online");
    await wait(100);
    expect(asked).toEqual([0, 100]);
    [hidden, online] = [false, false];
    tell("visibilitychange");
    expect(asked).toHaveLength(2);
    online = true;
    tell("visibilitychange");
    await wait(5);
    expect(asked).toEqual([0, 100, 200, 205]);
  });

  test("at its own address it stands in place of no page, and asks nothing", async () => {
    const tell = load("/offline");
    tell("online");
    await wait(100);
    expect(asked).toEqual([]);
    tell("click");
    expect(reload).toHaveBeenCalledOnce();
  });
});
