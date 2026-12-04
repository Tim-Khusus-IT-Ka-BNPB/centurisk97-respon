import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { followLinksOffline } from "./offlineLinks";

let stop: () => void = () => undefined;
const clicks: string[] = [];
// The router's own handler stands in for a client link: it sees only the clicks let through.
const router = (event: Event) => {
  clicks.push((event.target as HTMLElement).closest("a")?.getAttribute("href") ?? "");
  event.preventDefault();
};

beforeEach(() => {
  document.body.innerHTML = `
    <a href="/reports">Laporan saya</a>
    <a href="#steps">Cara kerjanya</a>
    <a href="https://bnpb.go.id/">BNPB</a>
    <a href="/privacy" target="_blank">Privasi</a>
    <a href="/help" download>Unduh</a>
    <a href="/info"><span>Info daerah</span></a>
    <p>Teks biasa</p>`;
  document.body.addEventListener("click", router);
  stop = followLinksOffline(document);
  clicks.length = 0;
});
afterEach(() => {
  stop();
  document.body.removeEventListener("click", router);
  vi.restoreAllMocks();
});

const click = (text: string, init: MouseEventInit = {}) => {
  const target = [...document.querySelectorAll("a, span, p")].find((el) => el.textContent === text) as HTMLElement;
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
  target.dispatchEvent(event);
  return event;
};

test("with signal every click is the router's", () => {
  click("Laporan saya");
  expect(clicks).toEqual(["/reports"]);
});

test("offline, a link to another page of this site is a full page load the worker answers", () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const event = click("Info daerah");
  // The router never saw it; the browser was sent to the page (jsdom does not navigate).
  expect(clicks).toEqual([]);
  expect(event.defaultPrevented).toBe(true);
});

test("offline, a jump within the page, another site, a new tab, a download or a modified click stay as they are", () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  click("Teks biasa");
  click("Cara kerjanya");
  click("BNPB");
  click("Privasi");
  click("Unduh");
  click("Laporan saya", { ctrlKey: true });
  click("Laporan saya", { button: 1 });
  expect(clicks).toEqual(["", "#steps", "https://bnpb.go.id/", "/privacy", "/help", "/reports", "/reports"]);
  // A click something else already handled is left alone.
  const handled = (event: Event) => event.preventDefault();
  document.addEventListener("click", handled, true);
  stop();
  stop = followLinksOffline(document);
  click("Laporan saya");
  document.removeEventListener("click", handled, true);
  expect(clicks.at(-1)).toBe("/reports");
});
