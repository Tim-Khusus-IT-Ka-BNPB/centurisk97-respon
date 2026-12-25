import { act, fireEvent, screen, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PRIVACY } from "../../../src/domain/privacy";
import { TextContext } from "../../lib/text";
import { renderPage, text } from "../../testing/render";
import { HomeFlow } from "./HomeFlow";
import { HomeHero } from "./HomeHero";
import { HomeScreen } from "./HomeScreen";

const scrolled: string[] = [];

beforeEach(() => {
  scrolled.length = 0;
  // jsdom draws nothing and has no dialog: what is hidden has no box, and closing says so.
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
    return (this.closest("[hidden]") ? [] : [{}]) as unknown as DOMRectList;
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    top: 100,
    left: 20,
    width: 200,
    height: 80,
    bottom: 180,
  } as DOMRect);
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this.getAttribute("aria-labelledby") ?? this.textContent);
  };
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});
afterEach(() => vi.restoreAllMocks());

const home = (menu = false) =>
  renderPage(
    <>
      <header>
        <a href="/language?back=%2F" hidden>
          Bahasa
        </a>
      </header>
      {/* Laporan saya's place in the menu, which the last step lights. */}
      <a href="/reports" data-tour="reports" hidden={!menu}>
        Laporan saya
      </a>
      <HomeHero nation={null} />
      <HomeScreen
        me={{ knownReporters: [], reports: [], privacyVersion: PRIVACY.version, session: null }}
        missing={[]}
        newest={[]}
      />
    </>,
    { path: "/" },
  );

test("the home's tour lights each part it can show, back and on, and ends or is skipped", async () => {
  home();
  fireEvent.click(await screen.findByRole("button", { name: "Lihat tur singkat" }));
  const tour = () => within(document.querySelector("dialog") as HTMLElement);
  expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce();
  expect(tour().getByRole("heading").textContent).toBe("Selamat datang di Respon Bencana");
  // It opens on the way forward, not on Sigap himself.
  expect(document.activeElement).toBe(tour().getByRole("button", { name: "Lanjut" }));
  // The hidden language is not shown, nor Laporan saya with nothing sent: the doors all are.
  expect(tour().getByText("1 dari 7")).toBeTruthy();
  expect(tour().queryByRole("button", { name: "Kembali" })).toBeNull();
  fireEvent.click(tour().getByRole("button", { name: "Lanjut" }));
  expect(tour().getByRole("heading").textContent).toBe("Lapor bencana");
  expect(scrolled).toEqual(["door-report"]);
  // The focus stays on the button pressed, so the new words are read out by themselves.
  const told = tour().getByRole("heading").closest("[aria-live=polite]") as HTMLElement;
  expect(told.textContent).toMatch(/^2 dari 7Lapor bencana/);
  expect(within(told).queryByRole("button")).toBeNull();
  const light = document.querySelector("dialog .ring-4") as HTMLElement;
  expect([light.style.top, light.style.left, light.style.width, light.style.height]).toEqual([
    "94px",
    "14px",
    "212px",
    "92px",
  ]);
  await act(async () => dispatchEvent(new Event("resize")));
  const back = tour().getByRole("button", { name: "Kembali" });
  back.focus();
  fireEvent.click(back);
  expect(tour().getByRole("heading").textContent).toBe("Selamat datang di Respon Bencana");
  // There is no step before it, so the button that had the focus is gone.
  expect(document.activeElement).toBe(tour().getByRole("button", { name: "Lanjut" }));
  for (let n = 0; n < 6; n += 1) fireEvent.click(tour().getByRole("button", { name: "Lanjut" }));
  expect(tour().getByRole("heading").textContent).toBe("Edukasi siaga");
  // From the top of the page down, never back up.
  expect(scrolled.slice(-6)).toEqual([
    "door-report",
    "door-emergency",
    "door-missing",
    "door-info",
    "door-numbers",
    "door-education",
  ]);
  expect(tour().queryByRole("button", { name: "Lewati tur" })).toBeNull();
  fireEvent.click(tour().getByRole("button", { name: "Selesai" }));
  expect(document.querySelector("dialog")).toBeNull();
  // The page is brought back to where the tour was started, and the focus with it.
  const start = screen.getByRole("button", { name: "Lihat tur singkat" });
  expect([scrolled.at(-1), document.activeElement]).toEqual(["Lihat tur singkat", start]);

  fireEvent.click(start);
  fireEvent.click(tour().getByRole("button", { name: "Lewati tur" }));
  expect(document.querySelector("dialog")).toBeNull();
});

test("the last step lights Laporan saya's place in the menu", async () => {
  home(true);
  fireEvent.click(await screen.findByRole("button", { name: "Lihat tur singkat" }));
  const tour = within(document.querySelector("dialog") as HTMLElement);
  for (let n = 0; n < 7; n += 1) fireEvent.click(tour.getByRole("button", { name: "Lanjut" }));
  expect(tour.getByRole("heading").textContent).toBe("Laporan saya");
  // Back from any step but the second, the focus stays where it was.
  const back = tour.getByRole("button", { name: "Kembali" });
  back.focus();
  fireEvent.click(back);
  expect(tour.getByRole("heading").textContent).toBe("Edukasi siaga");
  expect(document.activeElement).toBe(back);
});

const Served = () => (
  <TextContext.Provider value={text}>
    <HomeFlow />
  </TextContext.Provider>
);

test("with no script the steps show, and no tour is offered", () => {
  const Stub = createRoutesStub([{ path: "/", Component: Served }]);
  const page = document.createElement("div");
  page.innerHTML = renderToString(<Stub />);
  expect(page.textContent).toContain("Ceritakan kepada Sigap");
  expect(page.textContent).not.toContain("Lihat tur singkat");
});

test("the card stands where there is room beside the part lit, no higher than that, its buttons always in sight", async () => {
  const place = (top: number, height: number) =>
    vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockReturnValue({ top, left: 20, width: 80, height, bottom: top + height } as DOMRect);
  const moved = vi.spyOn(window, "scrollBy").mockReturnValue(undefined);
  home();
  fireEvent.click(await screen.findByRole("button", { name: "Lihat tur singkat" }));
  const words = () => document.querySelector("dialog section") as HTMLElement;
  const stands = () => {
    const { className } = words().closest(".fixed") as HTMLElement;
    return [className.includes("bottom-4"), className.includes("top-[calc(1rem"), words().style.maxHeight];
  };
  const go = (name: string) =>
    fireEvent.click(within(document.querySelector("dialog") as HTMLElement).getByRole("button", { name }));
  expect(stands()).toEqual([true, false, ""]);
  // Low on the screen, as the phone's bar: over it.
  place(innerHeight - 60, 56);
  go("Lanjut");
  expect(stands()).toEqual([false, true, `${innerHeight - 60 - 16 - 12}px`]);
  expect(moved).not.toHaveBeenCalled();
  // At the very top, where its light would be cut: a little lower, and the card under it.
  place(0, 100);
  go("Lanjut");
  expect(stands()).toEqual([true, false, `${innerHeight - 100 - 16 - 12}px`]);
  expect(moved.mock.calls).toEqual([[{ top: -18, behavior: "instant" }]]);
  // One that large letters make as high as the screen leaves the card its better half.
  place(20, innerHeight);
  go("Lanjut");
  expect(stands()).toEqual([false, true, `${Math.round(innerHeight * 0.6)}px`]);
  // Where that leaves the words, over the buttons, less than 12 letters' height, they take the whole height.
  const height = innerHeight;
  const turn = (to: number) => {
    window.innerHeight = to;
    fireEvent(window, new Event("resize"));
    return words().style.maxHeight;
  };
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(100);
  const needed = vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(500);
  expect([turn(486), turn(485)]).toEqual(["292px", ""]);
  // Short words need no more than they are.
  needed.mockReturnValue(150);
  expect([turn(485), turn(416), turn(415)]).toEqual(["291px", "250px", ""]);
  // Letters twice as large need twice the room.
  document.documentElement.style.fontSize = "32px";
  needed.mockReturnValue(500);
  expect([turn(806), turn(805)]).toEqual(["484px", ""]);
  document.documentElement.style.fontSize = "";
  turn(height);
  // The welcome lights nothing.
  for (let n = 0; n < 3; n += 1) go("Kembali");
  expect(stands()).toEqual([true, false, ""]);
  // Under a phone's status bar there is no room for the card, nor for the light.
  document.body.style.paddingTop = "59px";
  place(innerHeight - 60, 56);
  go("Lanjut");
  expect(stands()).toEqual([false, true, `${innerHeight - 60 - 59 - 16 - 12}px`]);
  moved.mockClear();
  place(59, 100);
  go("Lanjut");
  expect(moved.mock.calls).toEqual([[{ top: -18, behavior: "instant" }]]);
  document.body.style.paddingTop = "";
});
