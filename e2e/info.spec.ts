import { expect, test } from "@playwright/test";
import { noSidewaysScroll, ownAddress } from "./support.ts";

test.beforeEach(async ({ context }) => ownAddress(context));

// Info daerah is read on the server: a search, a regency's three days and the numbers, with or without script.
test("a resident finds their regency and reads its three days and the numbers to call", async ({ page }) => {
  await page.goto("/info");
  await page.getByRole("searchbox", { name: "Kabupaten, kota, kecamatan, atau desa" }).fill("Aceh Utara");
  await page.getByRole("button", { name: "Cari", exact: true }).click();
  await page
    .getByRole("link", { name: /^Aceh Utara, Aceh$|^Kab\. Aceh Utara, Aceh$/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/info\?regency=11\.08$/);
  await expect(page.getByRole("heading", { name: "Tiga hari ke depan di Kab. Aceh Utara" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: /^Kamis, 26 November$/ })).toBeVisible();
  await expect(page.getByText("Siapkan tas siaga dan pantau ketinggian air sungai")).toBeVisible();
  await expect(page.locator('a[href^="tel:"]')).toHaveCount(3);
  await noSidewaysScroll(page);
  await page.getByRole("link", { name: "Ganti wilayah" }).click();
  await expect(page.getByRole("searchbox", { name: "Kabupaten, kota, kecamatan, atau desa" })).toBeVisible();
});

// On a short phone the search field and its button are both on the first screen, above the bottom bar.
test("at 320 by 568 the search and its button sit above the bottom bar", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/info");
  const top = (await page.getByRole("navigation", { name: "Menu bawah" }).boundingBox())?.y ?? 0;
  for (const part of [
    page.getByRole("searchbox", { name: "Kabupaten, kota, kecamatan, atau desa" }),
    page.getByRole("button", { name: "Cari", exact: true }),
  ]) {
    const box = await part.boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(top);
  }
});

// A place's three days are kept per address: with no signal another place never opens this one's copy.
test("with no signal a kept regency opens its own copy and another regency never takes it", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name.includes("no-script"), "the service worker needs script");
  await page.goto("/");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.goto("/info?regency=11.08");
  await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/info?regency=11.08")))).toBe(true);
  expect(await page.evaluate(async () => Boolean(await caches.match("/info")))).toBe(false);
  await context.setOffline(true);
  await page.goto("/info?regency=11.08");
  await expect(page.getByRole("heading", { name: "Tiga hari ke depan di Kab. Aceh Utara" })).toBeVisible();
  await expect(page.getByText(/^Disimpan di perangkat ini pada/)).toBeVisible();
  for (const other of ["/info?regency=11.01", "/info?q=aceh", "/info"]) {
    await page.goto(other);
    await expect(page.getByRole("heading", { level: 1, name: "Tidak ada sinyal" })).toBeVisible();
  }
  await context.setOffline(false);
});

// What a person typed is never kept, and views kept per address stay few: the oldest goes first.
test("a typed search is never kept and at most five views of a page are", async ({ page }, info) => {
  test.skip(info.project.name.includes("no-script"), "the service worker needs script");
  await page.goto("/");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  const views = ["a", "b", "c", "d", "e", "f"].map((hazard) => `/feed?hazard=${hazard}`);
  for (const view of ["/info?q=aceh", ...views]) await page.goto(view);
  await page.goto("/about");
  const kept = () =>
    page.evaluate(async () => {
      const keys = await Promise.all((await caches.keys()).map(async (name) => (await caches.open(name)).keys()));
      return keys
        .flat()
        .map((request) => new URL(request.url))
        .filter((url) => url.search !== "")
        .map((url) => `${url.pathname}${url.search}`)
        .sort();
    });
  await expect.poll(kept).toEqual(views.slice(1));
});
