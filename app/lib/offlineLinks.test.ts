import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { followLinksOffline } from "./offlineLinks";

let stop: () => void = () => undefined;
const clicks: string[] = [];
const loads: string[] = [];
const closed: string[] = [];
// The router's own handler stands in for a client link: like React Router's, it leaves a click
// something prevented before it.
const router = (event: Event) => {
  if (event.defaultPrevented) return;
  clicks.push((event.target as HTMLElement).closest("a")?.getAttribute("href") ?? "");
  event.preventDefault();
};
// A page's own handler on a link, like the Lainnya close mark or the language opener.
const own = (event: Event) => {
  closed.push((event.currentTarget as HTMLElement).textContent ?? "");
  event.preventDefault();
};

beforeEach(() => {
  history.replaceState(null, "", "/help?from=menu");
  document.body.innerHTML = `
    <a href="/reports">Laporan saya</a>
    <a href="#steps">Cara kerjanya</a>
    <a href="https://bnpb.go.id/">BNPB</a>
    <a href="/privacy" target="_blank">Privasi</a>
    <a href="/help" download>Unduh</a>
    <a href="/info"><span>Info daerah</span></a>
    <a href="/help?from=menu" id="close">Tutup</a>
    <a href="/language?back=%2Fhelp" id="language">Bahasa</a>
    <a href="/about" data-offline-skip>Tentang</a>
    <a href="/help">Bantuan</a>
    <a href="/about#about-contact">Kontak</a>
    <a href="/help#help-before">Sebelum bencana</a>
    <a href="/help?from=menu#help-before">Bagian ini</a>
    <p>Teks biasa</p>`;
  document.getElementById("close")?.addEventListener("click", own);
  document.getElementById("language")?.addEventListener("click", own);
  document.body.addEventListener("click", router);
  stop = followLinksOffline(document, (href) => loads.push(new URL(href).pathname));
  clicks.length = 0;
  loads.length = 0;
  closed.length = 0;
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
const offline = () => vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

test("with signal every click is the router's", () => {
  click("Laporan saya");
  expect(clicks).toEqual(["/reports"]);
  expect(loads).toEqual([]);
});

test("offline, a link to another page of this site is a full page load the worker answers", () => {
  offline();
  const event = click("Info daerah");
  // The router never navigated; the browser was sent to the page.
  expect(clicks).toEqual([]);
  expect(loads).toEqual(["/info"]);
  expect(event.defaultPrevented).toBe(true);
  // Another path of this site, even one sharing a name with the page open.
  click("Bantuan");
  expect(loads).toEqual(["/info", "/help"]);
});

test("offline, a click the page's own handler takes stays with the page", () => {
  offline();
  // The close mark points at the page open; the language opener at another page.
  click("Tutup");
  click("Bahasa");
  expect(closed).toEqual(["Tutup", "Bahasa"]);
  expect(loads).toEqual([]);
  expect(clicks).toEqual([]);
});

test("offline, a link to the page open is loaded whole, like the logo on the home page", () => {
  offline();
  // With no handler of its own, the router would ask the server for the open page again and die there.
  document.getElementById("close")?.removeEventListener("click", own);
  click("Tutup");
  expect(clicks).toEqual([]);
  expect(loads).toEqual(["/help"]);
});

test("offline, a section of another page, or of this page at another address, is loaded whole", () => {
  offline();
  // Only the path and the query make a jump within the page: a hash alone never does.
  click("Kontak");
  click("Sebelum bencana");
  expect(clicks).toEqual([]);
  expect(loads).toEqual(["/about", "/help"]);
  // The same address with a section is a jump the router makes.
  click("Bagian ini");
  expect(clicks).toEqual(["/help?from=menu#help-before"]);
  expect(loads).toEqual(["/about", "/help"]);
});

test("offline, a link marked to skip is left alone", () => {
  offline();
  click("Tentang");
  expect(loads).toEqual([]);
  expect(clicks).toEqual(["/about"]);
});

test("offline, a jump within the page, another site, a new tab, a download or a modified click stay as they are", () => {
  offline();
  click("Teks biasa");
  click("Cara kerjanya");
  click("BNPB");
  click("Privasi");
  click("Unduh");
  click("Laporan saya", { ctrlKey: true });
  click("Laporan saya", { button: 1 });
  expect(clicks).toEqual(["", "#steps", "https://bnpb.go.id/", "/privacy", "/help", "/reports", "/reports"]);
  expect(loads).toEqual([]);
  // A click something else already handled is left alone.
  const handled = (event: Event) => event.preventDefault();
  document.addEventListener("click", handled, true);
  stop();
  stop = followLinksOffline(document, (href) => loads.push(href));
  click("Laporan saya");
  document.removeEventListener("click", handled, true);
  expect(loads).toEqual([]);
});

test("the default load goes through the document's location", () => {
  offline();
  stop();
  const assign = vi.fn();
  const doc = { location: { href: location.href, assign }, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  stop = followLinksOffline(doc as unknown as Document);
  const [, hold] = doc.addEventListener.mock.calls[0] as [string, (event: MouseEvent) => void];
  const [, follow] = doc.addEventListener.mock.calls[1] as [string, (event: MouseEvent) => void];
  const link = document.querySelector('a[href="/reports"]') as HTMLAnchorElement;
  const event = new MouseEvent("click", { cancelable: true, button: 0 });
  Object.defineProperty(event, "target", { value: link });
  hold(event);
  follow(event);
  expect(assign).toHaveBeenCalledWith(`${location.origin}/reports`);
});
