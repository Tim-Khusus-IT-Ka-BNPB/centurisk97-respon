import { expect, test } from "@playwright/test";
import { aboveBottomBar, noSidewaysScroll, ownAddress, speak, tapLands } from "./support.ts";

test.beforeEach(async ({ context }) => ownAddress(context));

test("help searches with no script as a shareable address, and opens one question by its link", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  await ownAddress(context);
  const page = await context.newPage();
  await page.goto("/help");
  await page.getByRole("searchbox", { name: "Cari pertanyaan" }).fill("foto");
  await page.getByRole("search").getByRole("button", { name: "Cari" }).click();
  await expect(page).toHaveURL(/\/help\?q=foto$/);
  await expect(page.getByRole("heading", { level: 2, name: /hasil untuk "foto"/ })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await page.goto("/help?open=q-after-track#q-after-track");
  await expect(page.locator("#q-after-track")).toHaveAttribute("open", "");
  await expect(page.getByText("Nomor tiket saja tidak bisa membuka laporan")).toBeInViewport();
  await context.close();
});

test("help narrows as the visitor types, never sending the term, and marks the topic in view", async ({
  page,
}, info) => {
  // Narrowing as one types is the script's; with no script the search is the form's (the first test).
  test.skip(info.project.name.includes("no-script"), "narrowing as one types needs script");
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  await page.goto("/help", { waitUntil: "networkidle" });
  await page.getByRole("searchbox", { name: "Cari pertanyaan" }).pressSequentially("tiket");
  await expect(page).toHaveURL(/\/help\?q=tiket$/);
  // Searched in the browser: the term reaches no server, not even this site's.
  expect(asked.filter((url) => url.includes("tiket"))).toEqual([]);
  await expect(page.getByRole("heading", { level: 2, name: /hasil untuk "tiket"/ })).toBeVisible();
  await page.getByRole("link", { name: "Tampilkan semua pertanyaan" }).click();
  await page.locator('a[href="#help-terms"]').first().click();
  await expect(page.getByRole("navigation", { name: "Topik bantuan" }).locator('[aria-current="true"]')).toHaveText(
    "Istilah",
  );
  await noSidewaysScroll(page);
});

test("old help and about addresses land on the sections that took them over", async ({ page }) => {
  // Edukasi siaga's old section address lands on its card, which leads to its own page.
  await page.goto("/help#help-education");
  await expect(page.locator("#help-education")).toBeInViewport();
  await expect(page.locator("#help-education")).toHaveAttribute("href", "/prepare");
  await page.goto("/about#about-emergency");
  await expect(page.getByRole("heading", { level: 2, name: "Hubungi BNPB" })).toBeInViewport();
});

// On a small phone the life-in-danger door's call to 112 is on the first screen, above the bottom bar,
// with the search above it: in Indonesian and in the languages whose first screen runs longest.
for (const [width, height] of [
  [320, 568],
  [360, 640],
] as const) {
  for (const language of ["id", "jv", "bbc"]) {
    test(`at ${width} by ${height} in ${language} the call to 112 and the search sit above the bottom bar`, async ({
      page,
      context,
    }) => {
      await speak(context, language);
      await page.setViewportSize({ width, height });
      await page.goto("/help");
      const call = page.locator('main a[href="tel:112"]').first();
      await aboveBottomBar(page, language, [page.getByRole("searchbox"), call]);
      await tapLands(call);
    });
  }
}

// What a visitor types into the search stays in the address: no copy kept on the phone holds it, and the
// browser is told to store no page of it.
test("a typed help search is kept nowhere on the phone, with or without signal", async ({ page, context }, info) => {
  const answer = await page.goto("/help?q=kerbaulima");
  expect(answer?.headers()["cache-control"]).toBe("private, no-store");
  test.skip(info.project.name.includes("no-script"), "the service worker needs script");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.goto("/help");
  await page.getByRole("searchbox").pressSequentially("kerbaulima");
  await expect(page).toHaveURL(/\/help\?q=kerbaulima$/);
  await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/help")))).toBe(true);
  await context.setOffline(true);
  await page.goto("/help");
  await page.getByRole("searchbox").fill("kerbaulima");
  await expect(page).toHaveURL(/\/help\?q=kerbaulima$/);
  await context.setOffline(false);
  const held = await page.evaluate(async () => {
    const found: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const body = (await (await cache.match(request))?.text()) ?? "";
        if (request.url.includes("kerbaulima") || body.includes("kerbaulima")) found.push(request.url);
      }
    }
    return found;
  });
  expect(held).toEqual([]);
});
