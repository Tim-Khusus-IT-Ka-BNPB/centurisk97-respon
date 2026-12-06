import { act, screen, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { DeskEmergency } from "../../../../src/contract/desk";
import { TextContext } from "../../../lib/text";
import { renderDesk, SENT } from "../../../testing/desk";
import { text } from "../../../testing/render";

const alarm = vi.hoisted(() => ({ sound: vi.fn(), notify: vi.fn() }));
vi.mock("../../../lib/alarm", () => ({ alarmSound: alarm.sound, notify: alarm.notify }));

import { EmergencyBanner } from "./EmergencyBanner";

const FIRST: DeskEmergency = {
  ticketNumber: "LA-241126-01",
  kind: "chat",
  victims: "yes",
  alarm: null,
  hazardType: "flood",
  villageName: "Cot Seumiyong",
  regencyName: "Aceh Utara",
  sentAt: SENT,
};
const SECOND: DeskEmergency = {
  ...FIRST,
  ticketNumber: "LA-241126-02",
  kind: "oneTap",
  victims: "unknown",
  hazardType: "other",
};
const answer = (response: () => Response | Promise<Response>) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => response()),
  );
const draw = (initial: DeskEmergency[]) => renderDesk(<EmergencyBanner initial={initial} />, { path: "/desk" });
const links = () => screen.queryAllByRole("link").map((link) => link.getAttribute("href"));
const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  for (const one of [alarm.sound, alarm.notify]) one.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the desk's emergencies", () => {
  test("stand on top with their place, time and victims, each leading to its report", async () => {
    await draw([SECOND, FIRST]);
    expect(screen.getByRole("alert").textContent).toBe("2 laporan darurat belum dibuka");
    expect(links()).toEqual(["/desk/LA-241126-02", "/desk/LA-241126-01"]);
    const [tap, chat] = screen.getAllByRole("link") as [HTMLElement, HTMLElement];
    expect(within(tap).getByText(/Jenis belum diketahui, Cot Seumiyong, Aceh Utara/)).toBeTruthy();
    expect(tap.textContent).toContain("korban belum diketahui");
    expect(within(chat).getByText(/Banjir, Cot Seumiyong, Aceh Utara/)).toBeTruthy();
    expect(chat.textContent).toContain("ada korban, 24 Nov 2026, 09.30 WIB");
    // What was there when the page opened was not news.
    expect(alarm.sound).not.toHaveBeenCalled();
  });

  test("a new one within 20 seconds sounds and notifies once, with nothing of the reporter in it", async () => {
    answer(() => Response.json({ emergencies: [SECOND, FIRST] }));
    await draw([FIRST]);
    await later(20_000);
    expect(links()).toHaveLength(2);
    expect(alarm.sound).toHaveBeenCalledTimes(1);
    expect(alarm.notify.mock.calls).toEqual([
      ["Laporan darurat baru", "Cot Seumiyong, Aceh Utara", "/desk/LA-241126-02"],
    ]);
    await later(20_000);
    expect(alarm.sound).toHaveBeenCalledTimes(1);
  });

  test("a landslide that rings says why, in the banner and in its notification", async () => {
    const slide = (alarm: NonNullable<DeskEmergency["alarm"]>): DeskEmergency => ({
      ...FIRST,
      ticketNumber: `LA-241126-${alarm}`,
      kind: null,
      victims: null,
      alarm,
      hazardType: "landslide",
    });
    const all = [slide("lifeAtRisk"), slide("signs"), slide("gps"), slide("phones")];
    answer(() => Response.json({ emergencies: [...all, FIRST] }));
    await draw([FIRST]);
    await later(20_000);
    expect(screen.getByRole("alert").textContent).toBe("5 laporan mendesak belum dibuka");
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual([
      expect.stringContaining("nyawa terancam, 24 Nov 2026"),
      expect.stringContaining("tanda longsor: retakan atau gemuruh, 24 Nov 2026"),
      expect.stringContaining("lokasi dari GPS ponsel, 24 Nov 2026"),
      expect.stringContaining("dilaporkan lebih dari satu ponsel, 24 Nov 2026"),
      expect.stringContaining("ada korban, 24 Nov 2026"),
    ]);
    expect(alarm.notify.mock.calls.map(([title]) => title)).toEqual([
      "Tanah longsor, nyawa terancam",
      "Tanda longsor",
      "Laporan longsor baru",
      "Laporan longsor baru",
    ]);
  });

  test("a life at risk of any kind is an emergency like any other, named by its kind", async () => {
    const trapped: DeskEmergency = {
      ...FIRST,
      ticketNumber: "LA-241126-09",
      kind: null,
      victims: null,
      alarm: "lifeAtRisk",
    };
    answer(() => Response.json({ emergencies: [trapped, FIRST] }));
    await draw([FIRST]);
    await later(20_000);
    expect(screen.getByRole("alert").textContent).toBe("2 laporan darurat belum dibuka");
    expect(alarm.notify.mock.calls).toEqual([
      ["Banjir, nyawa terancam", "Cot Seumiyong, Aceh Utara", "/desk/LA-241126-09"],
    ]);
  });

  test("news of a life at risk rings for a report that rang before, named as news with its own time", async () => {
    const news: DeskEmergency = { ...FIRST, alarm: "news", sentAt: { ...SENT, utc: "2026-11-24T04:00:00.000Z" } };
    answer(() => Response.json({ emergencies: [news] }));
    await draw([FIRST]);
    await later(20_000);
    expect(screen.getByRole("alert").textContent).toBe("1 laporan darurat belum dibuka");
    expect(screen.getByRole("link").textContent).toContain(
      "kabar baru, nyawa terancam, 24 Nov 2026, 11.00 WIB, LA-241126-01",
    );
    expect(alarm.sound).toHaveBeenCalledTimes(1);
    expect(alarm.notify.mock.calls).toEqual([
      ["Banjir, kabar baru: nyawa terancam", "Cot Seumiyong, Aceh Utara", "/desk/LA-241126-01"],
    ]);
    // Read again as it is, it is nothing new.
    await later(20_000);
    expect(alarm.sound).toHaveBeenCalledTimes(1);
  });

  test("go once opened; none leaves no banner", async () => {
    answer(() => Response.json({ emergencies: [] }));
    await draw([FIRST]);
    await later(20_000);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(alarm.sound).not.toHaveBeenCalled();
  });

  test("on a report's own page leave that report's row out, though its news still rings", async () => {
    const news: DeskEmergency = { ...FIRST, alarm: "news", sentAt: { ...SENT, utc: "2026-11-24T04:00:00.000Z" } };
    answer(() => Response.json({ emergencies: [news, SECOND] }));
    await renderDesk(<EmergencyBanner initial={[FIRST, SECOND]} />, {
      path: "/desk/:ticketNumber",
      entry: "/desk/LA-241126-01",
    });
    expect(screen.getByRole("alert").textContent).toBe("1 laporan darurat belum dibuka");
    expect(links()).toEqual(["/desk/LA-241126-02"]);
    await later(20_000);
    expect(links()).toEqual(["/desk/LA-241126-02"]);
    expect(alarm.notify.mock.calls.map(([, , link]) => link)).toEqual(["/desk/LA-241126-01"]);
  });

  test("a report's own page with only that report ringing has no banner", async () => {
    answer(() => Response.json({ emergencies: [] }));
    // The page itself, to show the banner is left out rather than not drawn yet.
    await renderDesk(
      <>
        <h1>LA-241126-01</h1>
        <EmergencyBanner initial={[FIRST]} />
      </>,
      { path: "/desk/:ticketNumber", entry: "/desk/LA-241126-01" },
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(links()).toEqual([]);
  });

  test("a refused or lost read keeps what was there", async () => {
    answer(() => new Response(null, { status: 429 }));
    await draw([FIRST]);
    await later(20_000);
    expect(links()).toHaveLength(1);
    answer(() => {
      throw new TypeError("offline");
    });
    await later(20_000);
    expect(links()).toHaveLength(1);
  });

  test("a read that arrives after the page closed draws nothing", async () => {
    let finish: (response: Response) => void = () => {};
    answer(() => new Promise<Response>((resolve) => (finish = resolve)));
    const view = await draw([FIRST]);
    await later(20_000);
    view.unmount();
    finish(Response.json({ emergencies: [SECOND] }));
    await later(10);
    expect(alarm.sound).not.toHaveBeenCalled();
  });

  test("has no button of its own: the alarm is turned on from the menu", async () => {
    await draw([FIRST]);
    await later(10);
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("with no script they are still there, with no button", () => {
    const Stub = createRoutesStub([{ path: "/", Component: Served }]);
    const page = document.createElement("div");
    page.innerHTML = renderToString(<Stub />);
    expect(page.querySelectorAll("a")).toHaveLength(1);
    expect(page.querySelector("button")).toBeNull();
  });
});

function Served() {
  return (
    <TextContext.Provider value={text}>
      <EmergencyBanner initial={[FIRST]} />
    </TextContext.Provider>
  );
}
