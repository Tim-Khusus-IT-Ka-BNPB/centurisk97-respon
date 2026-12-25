import { expect, type Page, type Request } from "@playwright/test";
import { noSidewaysScroll, ownAddress, test } from "./support.ts";

test.beforeEach(async ({ context }, info) => {
  test.skip(info.project.name.includes("no-script"), "Without script every page is asked for whole");
  await ownAddress(context);
});

// From 1024px the switch is in the header; on a phone it is in the bottom bar's Lainnya sheet.
async function pressTheme(page: Page, name: string) {
  const header = page.getByRole("banner").getByRole("button", { name });
  if (await header.isVisible()) return header.click();
  const bar = page.getByRole("navigation", { name: "Menu bawah" });
  if ((await bar.locator("details").getAttribute("open")) === null) await bar.locator("summary").click();
  await bar.getByRole("button", { name }).click();
}

const drawn = (page: Page, theme: "light" | "dark") =>
  expect(page.locator("html")).toHaveAttribute("data-theme", theme);
const heading = (page: Page) => page.getByRole("heading", { level: 1 });

// No request of the page on its way for half a second: what networkidle waits for once per page load, asked
// for again whenever the signal is about to change. A route-map read the signal or a reload cuts short is a
// page error to WebKit, though the router catches it.
function quietness(page: Page): () => Promise<void> {
  const open = new Set<Request>();
  let last = Date.now();
  page.on("request", (request) => {
    open.add(request);
    last = Date.now();
  });
  const done = (request: Request) => {
    open.delete(request);
    last = Date.now();
  };
  page.on("requestfinished", done);
  page.on("requestfailed", done);
  return () => expect.poll(() => open.size === 0 && Date.now() - last >= 500).toBe(true);
}

test("cut off from the service a page stays and says a theme was not kept; one that cannot come says so, and comes back", async ({
  page,
  context,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const quiet = quietness(page);
  // From a page the worker never keeps, so with no signal the way back to it finds nothing.
  await page.goto("/language?back=%2Fhelp", { waitUntil: "networkidle" });
  // In the worker's charge, so what the page asks for next passes through it.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.getByRole("link", { name: "Tutup", exact: true }).click();
  await expect(heading(page)).toHaveText("Bantuan");
  // Once with a signal: the page is refreshed after it.
  const refreshed = page.waitForResponse(
    (answer) => /\.data/.test(answer.url()) && answer.request().method() === "GET",
  );
  await pressTheme(page, "Pakai tema gelap");
  await (await refreshed).finished();
  await drawn(page, "dark");
  // Reached with signal, the page is kept by the worker, and anew in the theme picked.
  await expect
    .poll(
      () => page.evaluate(async () => (await (await caches.match("/help"))?.text())?.includes('data-theme="dark"')),
      {
        timeout: 20_000,
      },
    )
    .toBe(true);

  await quiet();
  await context.setOffline(true);
  await pressTheme(page, "Pakai tema terang");
  await expect(page.getByText("Belum tersimpan. Periksa sambungan internet, lalu coba lagi.")).toBeInViewport();
  await expect(heading(page)).toHaveText("Bantuan");
  await drawn(page, "dark");

  await page.goBack();
  await expect(heading(page)).toHaveText("Halaman belum bisa dibuka");
  await expect(page).toHaveTitle("Halaman belum bisa dibuka, Respon Bencana BNPB");
  await drawn(page, "dark");
  // Nothing it needs is asked for now: it is drawn in full.
  await expect(page.getByRole("main")).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  // The emblem and the KRIS mark of this width, kept by the worker, both drawn.
  await expect(page.locator("header img:visible")).toHaveCount(2);
  for (const image of await page.locator("header img:visible").all())
    await expect.poll(() => image.evaluate((one: HTMLImageElement) => one.naturalWidth)).toBeGreaterThan(0);
  for (const number of ["112", "117"])
    await expect(page.getByRole("link", { name: new RegExp(number) })).toHaveAttribute("href", `tel:${number}`);
  await noSidewaysScroll(page);
  await page.screenshot({ path: info.outputPath("failed.png"), fullPage: true });

  // Still no signal: asked for again, it says so in place; a page the worker keeps opens from its copy.
  await page.getByRole("link", { name: "Muat ulang" }).click();
  await expect(page.getByText(/^Masih belum bisa dibuka\./)).toBeVisible();
  await page.goto("/help");
  await expect(heading(page)).toHaveText("Bantuan");
  await drawn(page, "dark");
  // Once the copy runs, and again as the signal comes back and the page draws anew, its router reads the
  // route map: the reload waits for those reads.
  await quiet();
  await context.setOffline(false);
  await quiet();
  await page.reload();
  await expect(heading(page)).toHaveText("Bantuan");
  await drawn(page, "dark");
  expect(errors).toEqual([]);
});

test.describe("with no service worker", () => {
  // WebKit does not let a test cut off what passes through the service worker.
  test.use({ serviceWorkers: "block" });

  test("a theme picked stays, and the page with it, when the page cannot be read anew after", async ({ page }) => {
    await page.goto("/help", { waitUntil: "networkidle" });
    await page.route(/\.data/, (route) => (route.request().method() === "GET" ? route.abort() : route.continue()));
    const lost = page.waitForEvent("requestfailed", (request) => /\.data/.test(request.url()));
    await pressTheme(page, "Pakai tema gelap");
    await lost;
    await expect(heading(page)).toHaveText("Bantuan");
    await drawn(page, "dark");
    await page.unroute(/\.data/);
    await page.reload();
    await expect(heading(page)).toHaveText("Bantuan");
    await drawn(page, "dark");
  });
});
