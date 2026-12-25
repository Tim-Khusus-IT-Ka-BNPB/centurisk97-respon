import { expect, type Page } from "@playwright/test";
import { missingFiles, ownAddress, startReport, syntheticNumber, test } from "./support.ts";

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
  const missing = missingFiles(page);
  await context.setOffline(true);
  // Loaded whole, each answers its own copy, never the page that says there is no signal.
  for (const [path, name] of [
    ["/info", "Info daerah"],
    ["/help", "Bantuan"],
    ["/about", "Tentang Respon Bencana BNPB"],
    ["/privacy", "Kebijakan privasi"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  }
  await page.goto("/info");
  await expect(page.getByText(/^Disimpan di perangkat ini pada/)).toBeVisible();
  // An old address of a section lands on what took it over: help's Edukasi siaga card.
  await page.goto("/help#help-education");
  await expect(page.locator("#help-education")).toBeInViewport();
  // A link to a section of another page opens that page's kept copy at the section: a topic help's search found.
  await page.getByRole("searchbox").fill("tas siaga");
  await tap(page, "/prepare#prepare-tas-siaga");
  await expect(page.locator("#prepare-tas-siaga")).toBeInViewport();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Edukasi siaga");
  // Each kept page brought every file it asks for: built files, figures, maps and marks.
  expect(missing).toEqual([]);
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
  // Nomor penting is kept at install: the header's call icon opens it. Orang hilang was never kept.
  await page.locator("header").locator('a[href="/numbers"]').click();
  await expect(page).toHaveURL(/\/numbers$/);
  await expect(page.getByRole("heading", { level: 1, name: "Nomor penting" })).toBeVisible();
  await page.goto("/about");
  await tap(page, "/missing");
  await expect(page.getByRole("heading", { level: 1, name: "Tidak ada sinyal" })).toBeVisible();
  await context.setOffline(false);
});

// Edukasi siaga and Nomor penting are kept at install: with no signal they open from the first visit,
// though never opened before, by the home's door and the page's own link.
test("the advice and the numbers open with no signal after one home visit, never opened before", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  for (const path of ["/prepare", "/numbers"]) await expect.poll(() => kept(page, path)).toBe(true);
  await context.setOffline(true);
  await page.getByRole("region", { name: "Layanan lain" }).locator('a[href="/prepare"]').click();
  await expect(page).toHaveURL(/\/prepare$/);
  await expect(page.getByRole("heading", { level: 1, name: "Edukasi siaga" })).toBeVisible();
  await expect(page.getByText(/^Disimpan di perangkat ini pada/)).toBeVisible();
  // A jump to a topic works on the kept copy.
  await page
    .getByRole("navigation", { name: "Topik Edukasi siaga" })
    .getByRole("link", { name: /Banjir/ })
    .click();
  await expect(page.locator("#prepare-banjir")).toBeInViewport();
  await page.locator("main").getByRole("link", { name: "Nomor penting" }).click();
  await expect(page).toHaveURL(/\/numbers$/);
  await expect(page.locator('main a[href="tel:112"]').first()).toBeVisible();
  // It holds no data, so it says nothing of being saved.
  await expect(page.getByText(/^Disimpan di perangkat ini pada/)).toHaveCount(0);
  await context.setOffline(false);
});

// The home's place search needs the service: asked with no signal, it says so under its field, which keeps the word. Where
// the phone believes it has signal, the search goes and a page of its own says so, and the way back opens the home again.
test("the home's place search with no signal says so and keeps the word, and with signal it finds the place", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.reload();
  for (const path of ["/", "/offline"]) await expect.poll(() => kept(page, path), path).toBe(true);
  const field = page.getByLabel("Kabupaten, kota, kecamatan, atau desa");
  const search = () => page.getByRole("button", { name: "Cari" }).click();
  await context.setOffline(true);
  await field.fill("bogor");
  await search();
  await expect(page.getByRole("alert").filter({ hasText: "Pencarian wilayah belum bisa dijangkau" })).toBeInViewport();
  await expect(field).toHaveValue("bogor");
  await expect(page.locator("#home-heading")).toBeAttached();
  await page.evaluate(() => Object.defineProperty(navigator, "onLine", { get: () => true }));
  await search();
  await expect(page.getByRole("heading", { level: 1, name: "Tidak ada sinyal" })).toBeVisible();
  await page.getByRole("link", { name: "Ke halaman awal" }).click();
  await expect(page.locator("#home-heading")).toBeVisible();
  await context.setOffline(false);
  await field.fill("bogor");
  await search();
  // The one regency of that name opens at once.
  await expect(page).toHaveURL(/\/info\?regency=32\.01$/);
  await expect(page.getByRole("heading", { level: 1, name: "Kab. Bogor" })).toBeVisible();
});

// "Hapus dari perangkat ini" leaves nothing on the phone that names the reporter: the kept Laporan saya, the
// one-tap page and the home go at the removal, so with no signal each opens the page that says so.
test("a reporter removed from the phone leaves no kept page that names them", async ({ page, context }) => {
  await startReport(page, "Uji Lupa", syntheticNumber());
  await page.goto("/");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  // In the worker's charge, the home keeps itself and this known reporter's one-tap page.
  await page.reload();
  await page.goto("/reports");
  for (const path of ["/", "/emergency", "/reports"]) await expect.poll(() => kept(page, path), path).toBe(true);
  await page.getByRole("button", { name: "Hapus dari perangkat ini" }).click();
  await page.getByRole("button", { name: "Hapus nomor ini" }).click();
  for (const path of ["/", "/emergency", "/reports"]) await expect.poll(() => kept(page, path), path).toBe(false);
  await context.setOffline(true);
  for (const path of ["/reports", "/emergency", "/"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: "Tidak ada sinyal" })).toBeVisible();
    await expect(page.getByText("Uji Lupa")).toHaveCount(0);
  }
  await context.setOffline(false);
});

// Kia's D1: a draft's own page is never in the kept route map. Drawn while the router could read only
// that map, a link to the draft must still open it once the signal is back, never the error page.
test("after a spell offline on the kept Laporan saya, Lanjutkan opens the draft with signal back", async ({
  page: starter,
  context: first,
  browser,
}) => {
  // The draft is started on this phone, but its page was never opened under this worker, so the kept route
  // map has no draft route (a draft from before an update, or made by the walk's fixture).
  await startReport(starter, "Uji Lanjut", syntheticNumber());
  const draftPath = new URL(starter.url()).pathname;
  const context = await browser.newContext({ storageState: await first.storageState() });
  await ownAddress(context);
  const page = await context.newPage();
  await page.goto("/");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await tap(page, "/reports");
  await expect.poll(() => kept(page, "/reports")).toBe(true);
  await context.setOffline(true);
  await tap(page, "/reports");
  await expect(page.getByText("Perlu sinyal untuk melanjutkan").filter({ visible: true })).not.toHaveCount(0);
  // The page has run (its own disabled buttons, not only the worker's mark) and asked for its links' routes.
  await expect(page.getByRole("button", { name: "Lanjutkan laporan" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await context.setOffline(false);
  // With no reload, the line goes and the actions look as usual.
  await expect(page.getByText("Perlu sinyal untuk melanjutkan")).toHaveCount(0);
  const resume = page.getByRole("link", { name: "Lanjutkan laporan", exact: true });
  await expect(resume).toHaveCSS("opacity", "1");
  await expect(resume).toBeVisible();
  await resume.click();
  await expect(page).toHaveURL(new RegExp(`${draftPath}$`));
  await expect(page.locator("[data-card-kind]").last()).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Halaman belum bisa dibuka");
  await context.close();
});
