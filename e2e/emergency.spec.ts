import { readFileSync } from "node:fs";
import { type Browser, expect, type Page } from "@playwright/test";
import pg from "pg";
import { exifDateTime, withExif } from "../src/testing/jpegs.ts";
import {
  answerCard,
  closeOthers,
  liveCard,
  nextCard,
  noSidewaysScroll,
  ownAddress,
  paced,
  searchPlace,
  syntheticNumber,
  test,
} from "./support.ts";

const DESK_CODE = "seeded-session-desk-officer-local-only";
const REGENCY_CODE = "seeded-session-bpbd-regency-local-only";
const PROVINCE_CODE = "seeded-session-bpbd-province-local-only";
// Inside the seed outline of Desa Cot Seumiyong, Aceh Utara.
const HERE = { latitude: 5.14705, longitude: 97.0482, accuracy: 15 };

// A request the service worker sends carries no test address, so every such one tap counts against the
// machine's own address: its hourly limit is cleared for each test, as a fresh hour would.
test.beforeEach(async ({ context }) => {
  await ownAddress(context);
  const client = new pg.Client({
    connectionString: process.env.E2E_DATABASE_URL ?? "postgres://localhost:5432/respon_e2e",
  });
  await client.connect();
  await client.query("delete from rate_counter where limit_id = 'address.oneTap'");
  await client.end();
});
test.afterEach(async ({ browser, context }) => closeOthers(browser, context));

async function deskPage(browser: Browser, code: string, baseURL: string): Promise<Page> {
  // The desk needs no worker, and with none WebKit's sign-in carries the test address: under one it would
  // count against the machine's own, 30 an hour for the whole run.
  const context = await browser.newContext({ baseURL, serviceWorkers: "block" });
  await ownAddress(context);
  const desk = await context.newPage();
  await desk.goto("/desk");
  await desk.getByLabel("Kode masuk").fill(code);
  await expect(desk.getByLabel("Kode masuk")).toHaveValue(code);
  await desk.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(desk.getByRole("heading", { level: 1, name: "Peta laporan" })).toBeVisible();
  return desk;
}

// The home hero's "Lapor darurat" door, named by its own title, apart from the site map's link.
const homeDoor = (page: Page) =>
  page.getByRole("link", { name: "Lapor darurat" }).and(page.locator('[aria-labelledby="door-emergency"]'));

// Identity and consent, to the chat's first question.
async function identify(page: Page): Promise<void> {
  await page.getByLabel("Warga").check();
  await page.getByLabel("Nama").fill("Uji Satu");
  await page.getByLabel("Nomor HP").fill(syntheticNumber());
  await page.getByRole("button", { name: "Setuju", exact: true }).click();
  await page.getByRole("button", { name: "Ya", exact: true }).click();
  await expect(liveCard(page)).toHaveAttribute("data-card-kind", "placeSearch");
}

// "Lapor darurat" from the home: identity and consent as usual.
async function startEmergency(page: Page): Promise<void> {
  await page.goto("/");
  // The home's own door; the footer's site map has a link of the same name.
  await homeDoor(page).click();
  await expect(page.getByRole("heading", { level: 1, name: "Lapor darurat" })).toBeVisible();
  await identify(page);
}

test("an emergency takes a place, what happened, victims and a send, and the desk alarms for it", async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(180_000);
  const script = !info.project.name.includes("no-script");
  const desk = script ? await deskPage(browser, DESK_CODE, baseURL as string) : null;
  await startEmergency(page);
  await noSidewaysScroll(page);
  let cardId = await liveCard(page).getAttribute("data-card-id");
  await searchPlace(page, "cot seumiyong");
  await paced(() => liveCard(page).locator('button[name="villageCode"]').first().click());
  cardId = await nextCard(page, cardId);
  await expect(liveCard(page).getByText("Kejadian apa yang sedang terjadi?")).toBeVisible();
  await paced(() =>
    liveCard(page)
      .getByRole("button", { name: /^Banjir/ })
      .click(),
  );
  cardId = await nextCard(page, cardId);
  await expect(liveCard(page).getByText("Ada orang terluka, hilang, atau terjebak?")).toBeVisible();
  await noSidewaysScroll(page);
  await paced(() => liveCard(page).getByRole("button", { name: "Ya, ada" }).click());
  cardId = await nextCard(page, cardId);
  // With victims, who is still trapped and who needs medical help (K94, K98).
  await expect(liveCard(page).getByText(/terjebak atau terseret air/)).toBeVisible();
  await paced(() =>
    liveCard(page)
      .getByRole("button", { name: /^Ya, ada yang terlihat/ })
      .click(),
  );
  cardId = await nextCard(page, cardId);
  await paced(() =>
    liveCard(page)
      .getByRole("button", { name: /^Ada luka berat/ })
      .click(),
  );
  cardId = await nextCard(page, cardId);
  await expect(liveCard(page)).toHaveAttribute("data-card-kind", "photos");
  await paced(() => answerCard(liveCard(page), "photos"));
  cardId = await nextCard(page, cardId);
  await expect(liveCard(page).getByText("Laporan darurat, sedang berlangsung")).toBeVisible();
  await noSidewaysScroll(page);
  await paced(() => liveCard(page).getByRole("button", { name: "Kirim", exact: true }).click());
  await nextCard(page, cardId);
  await expect(liveCard(page)).toHaveAttribute("data-card-kind", "sent");

  // The desk page that was already open alarms within 20 seconds; opening the report ends it.
  if (desk === null) return;
  const newest = desk
    .getByRole("region", { name: /laporan darurat belum dibuka/ })
    .getByRole("link")
    .filter({ hasText: "ada korban" })
    .first();
  await expect(newest).toBeVisible({ timeout: 25_000 });
  await noSidewaysScroll(desk);
  await desk.screenshot({ path: info.outputPath("alarm.png") });
  const address = (await newest.getAttribute("href")) as string;
  await newest.click();
  await expect(desk).toHaveURL(new RegExp(address));
  await expect(desk.locator("header").getByText("Darurat", { exact: true }).first()).toBeVisible();
  await expect(desk.locator(`section a[href="${address}"]`)).toHaveCount(0);
});

test("a report begun before and gone on with from 'Lapor darurat' asks what an emergency asks", async ({ page }) => {
  await page.goto("/report");
  await identify(page);
  await page.goto("/report?emergency=1");
  await paced(() => page.getByRole("button", { name: "Lanjutkan laporan", exact: true }).click());
  await expect(page).toHaveURL(/\/report\/[0-9a-f-]{36}$/);
  const cardId = await liveCard(page).getAttribute("data-card-id");
  await searchPlace(page, "cot seumiyong");
  await paced(() => liveCard(page).locator('button[name="villageCode"]').first().click());
  await nextCard(page, cardId);
  await expect(liveCard(page).getByText("Kejadian apa yang sedang terjadi?")).toBeVisible();
});

test("one tap shows who to call before the phone is read, and is for a reporter known here", async ({
  page,
  browser,
  baseURL,
  context,
}, info) => {
  test.setTimeout(120_000);
  test.skip(info.project.name.includes("no-script"), "one tap needs script");
  // Nobody known here: the way leads to the short conversation.
  await page.goto("/emergency");
  await expect(page).toHaveURL(/\/report\?emergency=1$/);
  await startEmergency(page);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(HERE);
  // One tap is no longer offered on the home page; its page opens it.
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Darurat sekali ketuk" })).toHaveCount(0);
  await page.goto("/emergency?ketuk=1");
  // The page's own numbers; the header's sheet holds them too, closed.
  for (const phone of ["112", "117"])
    await expect(page.getByRole("main").locator(`a[href="tel:${phone}"]`).first()).toBeVisible();
  await expect(page.getByText(/Terkirim ke meja BNPB dengan nomor LA-/)).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("link", { name: /BPBD Aceh Utara$/ })).toBeVisible();
  await noSidewaysScroll(page);
  await page.screenshot({ path: info.outputPath("one-tap.png"), fullPage: true });
  const ticket = /LA-\d{6}-\d{2,}/.exec((await page.locator("#point-sent").textContent()) ?? "")?.[0] as string;

  // A second tap is refused with the time it opens again.
  await page.goto("/emergency?ketuk=1");
  await expect(page.getByText(/sudah terkirim dari ponsel ini. Bisa dikirim lagi mulai/)).toBeVisible({
    timeout: 40_000,
  });

  // Its own regency's desk alarms; another province's never does.
  const own = await deskPage(browser, REGENCY_CODE, baseURL as string);
  await expect(own.locator(`a[href="/desk/${ticket}"]`).first()).toBeVisible();
  const other = await deskPage(browser, PROVINCE_CODE, baseURL as string);
  await expect(other.locator(`a[href="/desk/${ticket}"]`)).toHaveCount(0);
});

test("with no signal one tap is kept on the phone with a camera photo, and both reach the desk when signal returns", async ({
  page,
  browser,
  baseURL,
  context,
}, info) => {
  test.setTimeout(120_000);
  test.skip(info.project.name.includes("no-script"), "one tap needs script");
  await startEmergency(page);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(HERE);
  await page.goto("/emergency");
  await context.setOffline(true);
  await page.getByRole("button", { name: "Kirim titik lokasi sekarang" }).click();
  await expect(page.getByText(/^Tidak ada sinyal\./)).toBeVisible();
  const base = new Uint8Array(readFileSync("db/synthetic/photo-base.jpg"));
  const photo = withExif(base, { make: "Uji", model: "Kamera", dateTime: exifDateTime(Date.now() - 10_000, 420) });
  await page
    .getByLabel("Ambil foto")
    .setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: Buffer.from(photo) });
  await expect(page.getByRole("button", { name: "Hapus foto 1" })).toBeVisible();
  await noSidewaysScroll(page);
  await page.screenshot({ path: info.outputPath("kept-photo.png"), fullPage: true });

  // Signal returns; the button sends at once where the browser does not say so itself.
  await context.setOffline(false);
  const sendNow = page.getByRole("button", { name: "Kirim sekarang" });
  // It may have gone on its own meanwhile, taking the button with it.
  if (await sendNow.isVisible()) await sendNow.click({ timeout: 2000 }).catch(() => undefined);
  await expect(page.getByText(/Terkirim ke meja BNPB dengan nomor LA-/)).toBeVisible({ timeout: 40_000 });
  const ticket = /LA-\d{6}-\d{2,}/.exec((await page.locator("#point-sent").textContent()) ?? "")?.[0] as string;
  const desk = await deskPage(browser, DESK_CODE, baseURL as string);
  await desk.goto(`/desk/${ticket}`);
  const photos = desk.getByRole("region", { name: "Foto pelapor" });
  await expect(photos.getByRole("img")).toHaveCount(1);
  // The picture itself opens, not only its place on the page.
  await photos.getByRole("img").scrollIntoViewIfNeeded();
  await expect
    .poll(() => photos.getByRole("img").evaluate((element) => (element as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
});

test("with no signal the emergency door opens the kept one-tap page, and a kept report goes from the home", async ({
  page,
  context,
}, info) => {
  test.setTimeout(120_000);
  test.skip(info.project.name.includes("no-script"), "the kept page needs script");
  await startEmergency(page);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(HERE);
  // The home opened with signal keeps the one-tap page for this known reporter.
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(async () => (await caches.match("/emergency")) !== undefined)).toBe(true);
  // The kept page brings every built file it loads, so it runs with no signal at all.
  const absent = () =>
    page.evaluate(async () => {
      const html = await ((await caches.match("/emergency")) as Response).text();
      const assets = [...new Set(html.match(/\/assets\/[^"'\s)]+/g) ?? [])];
      const missing: string[] = [];
      for (const asset of assets) if ((await caches.match(asset)) === undefined) missing.push(asset);
      return { assets: assets.length, missing };
    });
  await expect.poll(async () => (await absent()).missing, { timeout: 20_000 }).toEqual([]);
  expect((await absent()).assets).toBeGreaterThan(2);
  await context.setOffline(true);
  const door = homeDoor(page);
  await expect(door).toHaveAttribute("href", "/emergency");
  await door.click();
  await expect(page).toHaveURL(/\/emergency$/);
  await page.getByRole("button", { name: "Kirim titik lokasi sekarang" }).click();
  await expect(page.getByText(/^Tidak ada sinyal\./)).toBeVisible();
  await page.screenshot({ path: info.outputPath("kept-from-failed.png"), fullPage: true });
  // Signal back, on the home: the kept report goes, and Laporan saya lists it.
  await context.setOffline(false);
  // The kept page may send it itself as the signal comes back: that send ends before the home is
  // opened, so the two never cross on the way to the desk.
  await page.waitForLoadState("networkidle");
  await page.goto("/");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("respon-offline-reports")), { timeout: 40_000 })
    .toBeNull();
});

test("a kept report whose id another reporter's report holds stays with why and is not sent again, and the next goes", async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(120_000);
  test.skip(info.project.name.includes("no-script"), "the kept queue needs script");
  // Another reporter's one tap, under an id this phone also keeps.
  const clientId = crypto.randomUUID();
  const theirs = await browser.newContext({ baseURL });
  await ownAddress(theirs);
  const their = await theirs.newPage();
  await startEmergency(their);
  const sent = await their.evaluate(
    async ({ id, at }) =>
      (
        await fetch("/api/emergencies", {
          method: "POST",
          headers: { "content-type": "application/json", "x-respon-client": "1" },
          body: JSON.stringify({ clientId: id, lat: at.latitude, lon: at.longitude, accuracyM: at.accuracy }),
        })
      ).status,
    { id: clientId, at: HERE },
  );
  expect(sent).toBe(201);
  await startEmergency(page);
  const kept = (id: string) => ({
    clientId: id,
    lat: HERE.latitude,
    lon: HERE.longitude,
    accuracyM: HERE.accuracy,
    takenAtMs: Date.now(),
  });
  await page.evaluate(
    (reports) => localStorage.setItem("respon-offline-reports", JSON.stringify(reports)),
    [kept(clientId), kept(crypto.randomUUID())],
  );
  // On the home with signal: that one is refused for good, and this phone's own goes after it.
  await page.goto("/");
  const left = () =>
    page.evaluate(() =>
      (
        JSON.parse(localStorage.getItem("respon-offline-reports") ?? "[]") as { clientId: string; refused?: object }[]
      ).map((one) => [one.clientId, one.refused !== undefined]),
    );
  await expect.poll(left, { timeout: 40_000 }).toEqual([[clientId, true]]);
  // It is told on the next page too, until its reporter takes it off.
  await page.reload();
  const card = page.getByRole("region", { name: "Laporan darurat belum terkirim" });
  await expect(card.getByRole("button", { name: "Kirim sekarang" })).toHaveCount(0);
  await card.getByRole("button", { name: "Hapus laporan ini" }).click();
  await card.getByRole("button", { name: "Ya, hapus" }).click();
  await expect(page.getByText("Laporan dihapus dari ponsel ini.")).toBeVisible();
  expect(await left()).toEqual([]);
});
