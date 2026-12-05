import { expect, type Page, test } from "@playwright/test";
import { ownAddress } from "./support.ts";

test.beforeEach(async ({ context }, info) => {
  test.skip(info.project.name.includes("no-script"), "the service worker needs script");
  await ownAddress(context);
});

// A tap on the first link to a page that is drawn: the router's own navigation, never a full load.
const tap = async (page: Page, href: string) => {
  await page.locator(`a[href="${href}"]`).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`${href.replace(/[?#].*$/, "")}(?:[?#].*)?$`));
};
const kept = (page: Page, path: string) => page.evaluate(async (key) => Boolean(await caches.match(key)), path);

// The home loaded whole once; every other page reached only by taps, as a visitor moves through the site.
async function tapThrough(page: Page): Promise<void> {
  await page.goto("/");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.evaluate(() => Object.assign(window, { tappedOnly: true }));
  for (const href of ["/info", "/help", "/about", "/privacy"]) await tap(page, href);
  // No full load on the way: the mark set on the home is still there.
  expect(await page.evaluate(() => "tappedOnly" in window)).toBe(true);
  for (const path of ["/info", "/help", "/about", "/privacy"]) await expect.poll(() => kept(page, path)).toBe(true);
}

test("pages reached only by taps open their own kept copy with no signal", async ({ page, context }) => {
  await tapThrough(page);
  await context.setOffline(true);
  // Loaded whole, each answers its own copy, never the page that says there is no signal.
  for (const [path, name] of [
    ["/info", "Info daerah"],
    ["/help", "Bantuan"],
    ["/privacy", "Kebijakan privasi"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  }
  await page.goto("/info");
  await expect(page.getByText(/^Disimpan di perangkat ini pada/)).toBeVisible();
  // A link to a section of another page opens that page's kept copy at the section.
  await page.goto("/");
  await page.getByRole("navigation", { name: "Layanan lain" }).locator('a[href="/help#help-education"]').click();
  await expect(page).toHaveURL(/\/help#help-education$/);
  await expect(page.getByRole("heading", { level: 2, name: "Edukasi siaga" })).toBeInViewport();
  await tap(page, "/about#about-photos");
  await expect(page.locator("#about-photos")).toBeInViewport();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tentang Respon Bencana BNPB");
  await context.setOffline(false);
});

// The phone believes it has signal but nothing answers (a dead line, the service unreachable): each tap
// asks the router's map and the page's data, and the worker turns that into the page loaded whole, from
// its kept copy or the page that says there is no signal. Tap after tap, never a dead tap or "not found".
test("with the line dead behind a signal mark, tap after tap opens kept pages and honest ones", async ({
  page,
  context,
}) => {
  await tapThrough(page);
  await context.addInitScript(() => Object.defineProperty(navigator, "onLine", { get: () => true }));
  await context.setOffline(true);
  await page.evaluate(() => Object.defineProperty(navigator, "onLine", { get: () => true }));
  await tap(page, "/info");
  await expect(page.getByText(/^Disimpan di perangkat ini pada/)).toBeVisible();
  // Loaded whole: the mark set on the home went with the old document.
  expect(await page.evaluate(() => "tappedOnly" in window)).toBe(false);
  // The second tap from a kept page, and the third.
  await tap(page, "/help");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bantuan");
  await tap(page, "/about");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tentang Respon Bencana BNPB");
  // A page never kept: the header's call icon, and Orang hilang from the site map.
  await page.locator("header").locator('a[href="/numbers"]').click();
  await expect(page).toHaveURL(/\/numbers$/);
  await expect(page.getByRole("heading", { level: 1, name: "Tidak ada sinyal" })).toBeVisible();
  await page.goto("/about");
  await tap(page, "/missing");
  await expect(page.getByRole("heading", { level: 1, name: "Tidak ada sinyal" })).toBeVisible();
  await context.setOffline(false);
});
