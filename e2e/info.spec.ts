import { expect } from "@playwright/test";
import { aboveBottomBar, noSidewaysScroll, ownAddress, speak, test, wordsOf } from "./support.ts";

test.beforeEach(async ({ context }) => ownAddress(context));

// Its made-up forecast begins today (db/seed/0004_forecast.ts).
const TODAY = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "Asia/Jakarta",
}).format(new Date());

// Info daerah is read on the server: a search, a regency's three days and the numbers, with or without script.
test("a resident finds their regency and reads its three days and the numbers to call", async ({ page }) => {
  await page.goto("/info");
  await page.getByRole("searchbox", { name: "Kabupaten, kota, kecamatan, atau desa" }).fill("Aceh Utara");
  await page.getByRole("button", { name: "Cari", exact: true }).click();
  // The one regency of that name opens at once.
  await expect(page).toHaveURL(/\/info\?regency=11\.08$/);
  await expect(page.getByRole("heading", { name: "Tiga hari ke depan di Kab. Aceh Utara" })).toBeVisible();
  await expect(page.getByRole("radio", { name: new RegExp(`^${TODAY}`) })).toBeVisible();
  // What to do about each threat of the three days, the highest first.
  const advice = page.locator("li", { hasText: /Bersihkan selokan|Jauhi lereng/ });
  await expect(advice).toHaveText([/^Banjir\s*Siaga/, /^Longsor\s*Waspada/]);
  // The page's own three; the footer's call centre is not the place's.
  await expect(page.getByRole("main").locator('a[href^="tel:"]')).toHaveCount(3);
  await noSidewaysScroll(page);
  // Another place is searched for from the same page.
  await page.getByPlaceholder("Ganti wilayah").fill("Bandung");
  await page.getByRole("button", { name: "Cari", exact: true }).click();
  await expect(page.getByRole("searchbox", { name: "Kabupaten, kota, kecamatan, atau desa" })).toHaveValue("Bandung");
  // The regency and the city of that name are listed right under the search, on the screen without scrolling.
  const second = page.getByRole("region", { name: "Pilih kabupaten atau kota" }).getByRole("link").nth(1);
  await expect(second).toBeInViewport({ ratio: 1 });
  await second.click();
  await expect(page).toHaveURL(/\/info\?regency=32\.\d\d$/);
});

// On a short phone the search field and its button are both on the first screen, above the bottom bar,
// in Indonesian and in the language whose band and search run longest.
for (const [width, height] of [
  [320, 568],
  [360, 640],
] as const) {
  for (const language of ["id", "jv"]) {
    test(`at ${width} by ${height} in ${language} the search and its button sit above the bottom bar`, async ({
      page,
      context,
    }) => {
      await speak(context, language);
      await page.setViewportSize({ width, height });
      await page.goto("/info");
      const words = wordsOf(language);
      await aboveBottomBar(page, language, [
        page.getByRole("searchbox", { name: words["info.search.label"] }),
        page.getByRole("button", { name: words["info.search.submit"], exact: true }),
      ]);
    });
  }
}

test("the page of a typed place search is stored by no browser", async ({ page }) => {
  const answer = await page.goto("/info?q=bandung");
  expect(answer?.headers()["cache-control"]).toBe("private, no-store");
  // Nor is the way to the one regency found.
  const led = await page.request.get("/info?q=aceh", { maxRedirects: 0 });
  expect([led.status(), led.headers()["cache-control"]]).toEqual([303, "private, no-store"]);
  // A regency's page may be kept by this browser: no rule of no-store on it.
  expect((await page.goto("/info?regency=11.08"))?.headers()["cache-control"] ?? "").not.toContain("no-store");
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

// What a person typed is never kept, and views kept per address stay few: the one opened longest ago
// goes first, and a view opened again is the newest, in WebKit as in Chromium.
test("a typed search is never kept and at most five views of a page are, the newest ones", async ({ page }, info) => {
  test.skip(info.project.name.includes("no-script"), "the service worker needs script");
  await page.goto("/");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  // The views kept with a query, in the order the cache lists them: the oldest first. The maps the pages draw have
  // their own address and their own limit.
  const kept = () =>
    page.evaluate(async () => {
      const keys = await Promise.all((await caches.keys()).map(async (name) => (await caches.open(name)).keys()));
      return keys
        .flat()
        .map((request) => new URL(request.url))
        .filter((url) => url.search !== "" && url.pathname !== "/__manifest" && !url.pathname.startsWith("/map/"))
        .map((url) => `${url.pathname}${url.search}`);
    });
  const [a, b, c, d, e, f] = (["a", "b", "c", "d", "e", "f"] as const).map((hazard) => `/feed?hazard=${hazard}`) as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  await page.goto("/info?q=bandung");
  for (const view of [a, b, c, d, e]) {
    await page.goto(view);
    await expect.poll(kept).toContain(view);
  }
  // Opened again before the sixth, the first view becomes the newest, so the second is the one to go.
  await page.goto(a);
  await expect.poll(kept).toEqual([b, c, d, e, a]);
  await page.goto(f);
  await expect.poll(kept).toEqual([c, d, e, a, f]);
});
