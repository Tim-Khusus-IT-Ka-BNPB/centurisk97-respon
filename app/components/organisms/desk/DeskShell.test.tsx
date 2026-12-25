import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { DeskEmergency } from "../../../../src/contract/desk";
import { FILTERS, renderDesk, SENT, SUMMARY } from "../../../testing/desk";
import { text } from "../../../testing/render";

// The banner rings for an emergency nobody has opened: no sound and no notice in a test.
vi.mock("../../../lib/alarm", async (original) => ({
  ...(await original<typeof import("../../../lib/alarm")>()),
  alarmSound: vi.fn(),
  notify: vi.fn(),
  // A browser that can ring, with the alarm not turned on yet.
  alarmState: () => "off" as const,
}));

import { DeskShell } from "./DeskShell";

type Place = Parameters<typeof DeskShell>[0]["place"];
const LIST = { view: "list" as const, status: "" };
const ACCOUNT = "Pusdalops BNPB, Petugas Uji";
const frame = (place: Place, path = "/desk", fill = false) =>
  renderDesk(
    <DeskShell place={place} account={ACCOUNT} fill={fill}>
      <h1>Antrean</h1>
    </DeskShell>,
    { path },
  );
// The rail of a wide screen. The phone's menu holds the same lines once more.
const rail = () => document.querySelector("aside") as HTMLElement;
const line = (name: string) => within(rail()).getByRole("link", { name });
const reports = text("desk.reports");
const count = (link: HTMLElement) => link.lastElementChild as HTMLElement;

test("each queue says what waits in it, in Indonesian figures, and none waiting is set quieter", async () => {
  const byStatus = { ...SUMMARY.byStatus, new: 1204, forwarded: 0 };
  await frame({ filters: FILTERS, current: LIST, summary: { ...SUMMARY, byStatus } });
  const all = line(`${text("desk.nav.all")}, 1.209 ${reports}`);
  expect([count(all).textContent, all.getAttribute("aria-current")]).toEqual(["1.209", "page"]);
  expect(count(all).className.split(" ")).toContain("font-semibold");
  const fresh = line(`${text("stage.short.new")}, 1.204 ${reports}`);
  expect([count(fresh).textContent, fresh.getAttribute("aria-current")]).toEqual(["1.204", null]);
  const none = line(`${text("stage.short.forwarded")}, 0 ${reports}`);
  expect(count(none).textContent).toBe("0");
  expect(count(none).className.split(" ")).toContain("text-muted");
  expect(count(none).className.split(" ")).not.toContain("font-semibold");
  // The whole list has its icon; a status has its own dot in the icon's place.
  expect(all.querySelector("svg")).not.toBeNull();
  expect(all.querySelector(".desk-dot")).toBeNull();
  expect(fresh.querySelector("svg")).toBeNull();
  expect(fresh.firstElementChild?.className).toBe("flex size-5 shrink-0 items-center justify-center");
  expect(fresh.firstElementChild?.firstElementChild?.className).toContain("desk-dot");
  // The doubted ones are a list of their own under the whole one, with their own icon.
  const doubted = line(`${text("desk.level.diragukan")}, ${SUMMARY.byLevel.diragukan} ${reports}`);
  expect(doubted.getAttribute("aria-current")).toBeNull();
  expect(doubted.querySelector("svg")?.innerHTML).not.toBe(all.querySelector("svg")?.innerHTML);
});

test("the list in use is the one marked: the doubted ones, or one status, never two", async () => {
  const doubtedOpen = await frame({ filters: { ...FILTERS, level: "diragukan" }, current: LIST, summary: SUMMARY });
  const marked = () =>
    within(rail())
      .getAllByRole("link")
      .filter((link) => link.getAttribute("aria-current") === "page")
      .map((link) => link.getAttribute("aria-label"));
  expect(marked()).toEqual([`${text("desk.level.diragukan")}, ${SUMMARY.byLevel.diragukan} ${reports}`]);
  doubtedOpen.unmount();
  await frame({ filters: FILTERS, current: { view: "list", status: "closed" }, summary: SUMMARY });
  expect(marked()).toEqual([`${text("stage.short.closed")}, ${SUMMARY.byStatus.closed} ${reports}`]);
});

test("the folder comes last of the lists: what sits in it, and how much of it is new", async () => {
  const withNew = await frame({
    filters: { ...FILTERS, has: "doubted" },
    current: LIST,
    summary: { ...SUMMARY, folder: { waiting: 5, fresh: 2, week: null, stopped: null } },
  });
  const news = text("desk.doubt.freshCount", { count: 2 });
  const folder = line(`${text("desk.level.sampah")}, 5 ${reports}, ${news}`);
  expect(folder.getAttribute("aria-current")).toBe("page");
  expect(folder.getAttribute("href")).toContain("has=doubted");
  expect(folder.getAttribute("href")).toContain("view=list");
  const badge = within(folder).getByText(news);
  expect(badge.className).toContain("bg-primary");
  expect(badge.className).toContain("text-on-primary");
  expect(count(folder).textContent).toBe("5");
  // Its own icon, not the whole list's.
  expect(folder.querySelector("svg")?.innerHTML).not.toBe(
    within(rail()).getAllByRole("link")[1]?.querySelector("svg")?.innerHTML,
  );
  expect(folder.closest("li")?.nextElementSibling).toBeNull();
  // In the folder, no other list is the one in use.
  expect(rail().querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  withNew.unmount();
  const quiet = await frame({
    filters: FILTERS,
    current: LIST,
    summary: { ...SUMMARY, folder: { waiting: 3, fresh: 0, week: null, stopped: null } },
  });
  const plain = line(`${text("desk.level.sampah")}, 3 ${reports}`);
  expect(plain.querySelectorAll("span")).toHaveLength(1);
  expect(plain.getAttribute("aria-current")).toBeNull();
  quiet.unmount();
  await frame({ filters: FILTERS, current: LIST, summary: SUMMARY });
  expect(within(rail()).queryByRole("link", { name: new RegExp(`^${text("desk.level.sampah")}`) })).toBeNull();
});

test("the desk's other pages say what waits there or what stopped, and a way out of the desk is marked", async () => {
  await frame({ filters: FILTERS, current: null, summary: { ...SUMMARY, sourcesStopped: 2 } }, "/desk/cases");
  const cases = line(`${text("desk.cases.title")}, ${SUMMARY.casesProposed} ${text("desk.cases.waiting")}`);
  expect([cases.getAttribute("href"), cases.getAttribute("aria-current")]).toEqual(["/desk/cases", "page"]);
  // A long name is cut and never wraps under its count.
  expect(within(cases).getByText(text("desk.cases.title")).className).toBe("min-w-0 flex-1 truncate");
  expect(count(cases).textContent).toBe(String(SUMMARY.casesProposed));
  const stopped = text("desk.sources.stopped", { count: 2 });
  const sources = line(`${text("desk.sources.title")}, ${stopped}`);
  expect(within(sources).getByText(stopped).className).toContain("bg-warn-tint");
  expect(sources.getAttribute("aria-current")).toBeNull();
  // A page with no count says none; one that leaves the desk carries the arrow.
  const slides = within(rail()).getByRole("link", { name: text("desk.slides.title") });
  expect(slides.hasAttribute("aria-label")).toBe(false);
  expect(slides.querySelectorAll("svg")).toHaveLength(1);
  for (const key of ["desk.nav.poster", "desk.nav.reportForm"]) {
    const out = within(rail()).getByRole("link", { name: text(key) });
    expect(out.querySelectorAll("svg"), key).toHaveLength(2);
    expect(out.lastElementChild?.getAttribute("class")).toContain("size-4");
  }
  // Every line of the menu changes the page in place.
  for (const link of within(rail()).getAllByRole("link")) expect(link.getAttribute("data-discover")).toBe("true");
});

test("the counts are the ones handed in, and a report's page with none shows none", async () => {
  await frame({ filters: FILTERS, current: null, summary: null }, "/desk/reports/:ticket");
  const all = within(rail()).getByRole("link", { name: text("desk.nav.all") });
  expect(all.hasAttribute("aria-label")).toBe(false);
  expect(all.querySelectorAll("span")).toHaveLength(0);
  expect(rail().querySelector('[aria-current="page"]')).toBeNull();
});

test("the rail opens with the desk's name as the way to its first page, and the theme as an icon", async () => {
  await frame({ filters: FILTERS, current: LIST, summary: SUMMARY });
  const brand = line(`${text("desk.title")}, ${text("app.name")}`);
  expect([brand.getAttribute("href"), brand.getAttribute("data-discover")]).toEqual(["/desk", "true"]);
  expect([...brand.querySelectorAll("span > span")].map((word) => word.textContent)).toEqual([
    text("desk.title"),
    text("app.name"),
  ]);
  const theme = within(rail()).getByRole("button", { name: /Pakai tema/ });
  expect(theme.textContent).toBe("");
  expect(theme.closest("form")?.previousElementSibling).toBe(brand);
  // One that could not be kept is said under it, and the page stays.
  vi.stubGlobal("fetch", async () => ({ type: "basic", status: 503 }));
  await act(async () => fireEvent.click(theme));
  expect(within(rail()).getByText(text("info.warn.failed")).previousElementSibling).toBe(theme.closest("form"));
  expect(screen.getByRole("heading", { name: "Antrean" })).toBeTruthy();
  vi.unstubAllGlobals();
});

test("at the rail's foot: the lost line's place, the alarm, who is signed in, and the way out", async () => {
  await frame({ filters: FILTERS, current: LIST, summary: SUMMARY });
  const foot = rail().lastElementChild as HTMLElement;
  expect(foot.querySelector('p[aria-live="polite"]')).not.toBeNull();
  expect(foot.textContent).toContain(`${text("desk.account")} ${ACCOUNT}`);
  expect(foot.querySelector("span[aria-hidden]")?.textContent).toBe("P");
  const out = within(foot).getByRole("button", { name: text("desk.signOut") });
  const form = out.closest("form") as HTMLFormElement;
  expect([form.getAttribute("method"), form.getAttribute("action")]).toEqual(["post", "/desk"]);
  expect([...form.querySelectorAll("input")].map((input) => [input.type, input.name, input.value])).toEqual([
    ["hidden", "action", "signOut"],
  ]);
  // It posts without leaving the page, and the alarm's switch sits above it.
  expect(form.getAttribute("data-discover")).toBe("true");
  const alarm = within(foot).getByRole("button", { name: new RegExp(text("desk.alarm.turnOn")) });
  expect(alarm.compareDocumentPosition(out) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("on a phone the bar's menu holds the same lines and the account, and closes on each new page", async () => {
  await frame({ filters: FILTERS, current: null, summary: SUMMARY }, "/:desk/:page?");
  const bar = document.querySelector("header") as HTMLElement;
  const menu = () => bar.querySelector("details") as HTMLDetailsElement;
  expect(menu().querySelector("summary")?.textContent).toBe(text("desk.nav.menu"));
  expect(within(menu()).getAllByRole("link")).toHaveLength(within(rail()).getAllByRole("link").length - 1);
  expect(menu().textContent).toContain(ACCOUNT);
  const first = menu();
  first.open = true;
  fireEvent.click(within(rail()).getByRole("link", { name: text("desk.slides.title") }));
  await waitFor(() => expect(menu()).not.toBe(first));
  expect(menu().open).toBe(false);
});

test("an emergency nobody has opened stands above the work, which is padded, or fills the window for the map", async () => {
  const emergency: DeskEmergency = {
    ticketNumber: "LA-241126-01",
    kind: "chat",
    victims: "yes",
    alarm: null,
    hazardType: "flood",
    villageName: "Cot Seumiyong",
    regencyName: "Aceh Utara",
    sentAt: SENT,
  };
  const padded = await frame({
    filters: FILTERS,
    current: LIST,
    summary: { ...SUMMARY, emergencies: [emergency], ringing: { total: 1, lesser: 0 } },
  });
  const main = screen.getByRole("main");
  expect(main.previousElementSibling?.textContent).toContain("LA-241126-01");
  expect(main.className).toContain("gap-5 px-4 py-5");
  padded.unmount();
  await frame({ filters: FILTERS, current: LIST, summary: SUMMARY }, "/desk", true);
  expect(screen.getByRole("main").className).toBe("flex min-w-0 flex-1 flex-col lg:min-h-0");
});
