import { type BrowserContext, expect, type Page } from "@playwright/test";
import { drawnFromPhone, missingFiles, ownAddress, test } from "./support.ts";

test.beforeEach(async ({ context }, info) => {
  test.skip(info.project.name.includes("no-script"), "the service worker needs script");
  await ownAddress(context);
});

// A fresh phone that saw only the home: the worker's install keeps the home whole (its files and the map
// of every public page), the advice, the numbers and the pictures they draw.
async function homeOnly(page: Page): Promise<void> {
  await page.goto("/");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const keys = await Promise.all((await caches.keys()).map(async (name) => (await caches.open(name)).keys()));
        return keys.flat().some((request) => request.url.includes("&whole=1"));
      }),
    )
    .toBe(true);
}

// Each menu tap opens a kept page or the page that says there is no signal, with 112: never a reload of
// the home, never a dead tap.
async function tapAround(page: Page): Promise<void> {
  const bar = page.getByRole("navigation", { name: /Menu (bawah|utama)/ }).filter({ visible: true });
  await bar.getByRole("link", { name: /Info daerah/ }).click();
  await expect(page).toHaveURL(/\/info$/);
  await expect(page.getByRole("heading", { level: 1, name: "Tidak ada sinyal" })).toBeVisible();
  await expect(page.locator('a[href="tel:112"]').first()).toBeVisible();
  await page.goto("/").catch(() => undefined);
  await page.locator("header").locator('a[href="/numbers"]').click();
  await expect(page).toHaveURL(/\/numbers$/);
  await expect(page.getByRole("heading", { level: 1, name: "Nomor penting" })).toBeVisible();
  await page.getByRole("contentinfo").getByRole("link", { name: "Edukasi siaga" }).click();
  await expect(page).toHaveURL(/\/prepare$/);
  await expect(page.getByRole("heading", { level: 1, name: "Edukasi siaga" })).toBeVisible();
}

const deadLine = async (context: BrowserContext, page: Page) => {
  await context.addInitScript(() => Object.defineProperty(navigator, "onLine", { get: () => true }));
  await page.evaluate(() => Object.defineProperty(navigator, "onLine", { get: () => true }));
};

test("after a home-only first visit, with no signal, the kept home runs whole and every tap opens a page", async ({
  page,
  context,
}) => {
  await homeOnly(page);
  const missing = missingFiles(page);
  await context.setOffline(true);
  await page.reload();
  // The kept home runs: its scripts start the router, and every file it loads is kept.
  await expect.poll(() => page.evaluate(() => "__reactRouterRouteModules" in window)).toBe(true);
  await tapAround(page);
  expect(missing).toEqual([]);
  await context.setOffline(false);
});

test("after a home-only first visit, with a signal mark but the service unreachable, taps still open pages", async ({
  page,
  context,
}) => {
  await homeOnly(page);
  const missing = missingFiles(page);
  await context.setOffline(true);
  await deadLine(context, page);
  await tapAround(page);
  expect(missing).toEqual([]);
  await context.setOffline(false);
});

// Everything the kept pages draw comes from the phone, the home's photos and the footer's KRIS mark included,
// with the browser's own cache emptied where a test can do it, and every picture checked in the worker's cache.
test("after a home-only first visit, every picture the kept pages draw comes from the phone", async ({
  page,
  context,
}, info) => {
  await homeOnly(page);
  if (info.project.name.startsWith("chromium"))
    await (await context.newCDPSession(page)).send("Network.clearBrowserCache");
  const missing = missingFiles(page);
  await context.setOffline(true);
  // The kept home, the advice and the numbers kept at install, and a page never reached (the offline page).
  for (const path of ["/", "/prepare", "/numbers", "/missing"]) {
    await page.goto(path);
    expect(await drawnFromPhone(page), path).toEqual([]);
  }
  expect(missing).toEqual([]);
  await context.setOffline(false);
});
