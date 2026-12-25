import { type BrowserContext, expect, type Page, type TestInfo } from "@playwright/test";
import { aboveBottomBar, noSidewaysScroll, ownAddress, speak, tapLands, test } from "./support.ts";

test.beforeEach(async ({ context }) => ownAddress(context));

const TERM = "kerbaulima";
const noScript = (info: TestInfo) => info.project.name.includes("no-script");

// Every request this context sends from now on, its service worker's too where the browser reports them,
// read from the browser's network log: its line, its body and each header, a Referer included. Gives the
// request lines that carry the term, naming the headers that did.
function carrying(context: BrowserContext, term = TERM) {
  const seen: Promise<string | null>[] = [];
  context.on("request", (request) => {
    const sent = Promise.race([
      request.allHeaders(),
      new Promise<Record<string, string>>((resolve) => setTimeout(() => resolve(request.headers()), 5_000)),
    ]).catch(() => request.headers());
    seen.push(
      sent.then((headers) => {
        const named = Object.entries(headers).flatMap(([name, value]) => (value.includes(term) ? [name] : []));
        const line = `${request.method()} ${request.url()}`;
        if (named.length > 0) return `${line} (${named.join(", ")})`;
        return `${request.url()} ${request.postData() ?? ""}`.includes(term) ? line : null;
      }),
    );
  });
  return async () => (await Promise.all(seen)).filter((line) => line !== null);
}

const noneFor = (page: Page, term = TERM) =>
  page.getByRole("heading", { level: 2, name: `Tidak ada hasil untuk "${term}"` });

// The term typed into the help search with script, the page answering it; gives the address it was typed
// at, which must not hold it.
async function typeSearch(page: Page) {
  await page.goto("/help", { waitUntil: "networkidle" });
  const field = page.getByRole("searchbox", { name: "Cari pertanyaan" });
  await field.pressSequentially(TERM);
  await expect(noneFor(page)).toBeVisible();
  // The field let go: on a phone the bottom bar, which steps aside while one is typed in, comes back.
  await field.blur();
  return page.url();
}

// From 1024px the switches are in the header; on a phone they are in the bottom bar's Lainnya sheet.
async function inMenu(page: Page, role: "button" | "link", name: string) {
  const header = page.getByRole("banner").getByRole(role, { name });
  if (await header.isVisible()) return header.click();
  const bar = page.getByRole("navigation", { name: "Menu bawah" });
  await expect(bar).toBeVisible();
  await bar.locator("summary").click();
  await bar.getByRole(role, { name }).click();
}

const refreshed = (page: Page) =>
  page.waitForResponse((answer) => /\.data/.test(answer.url()) && answer.request().method() === "GET");

test("help searches with no script as a shareable address, and opens one question by its link", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  await ownAddress(context);
  const carried = carrying(context, "foto");
  const page = await context.newPage();
  await page.goto("/help");
  await page.getByRole("searchbox", { name: "Cari pertanyaan" }).fill("foto");
  await page.getByRole("search").getByRole("button", { name: "Cari" }).click();
  await expect(page).toHaveURL(/\/help\?q=foto$/);
  await expect(page.getByRole("heading", { level: 2, name: /hasil untuk "foto"/ })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await page.waitForLoadState("networkidle");
  // The search is the one request that carries the term: what its page asks for after names only the site.
  expect(await carried()).toEqual([`GET ${baseURL}/help?q=foto`]);
  await page.goto("/help?open=q-after-track#q-after-track");
  await expect(page.locator("#q-after-track")).toHaveAttribute("open", "");
  await expect(page.getByText("Nomor tiket saja tidak bisa membuka laporan")).toBeInViewport();
  await context.close();
});

test("help narrows as the visitor types, never sending the term, and marks the topic in view", async ({
  page,
  context,
}, info) => {
  // Narrowing as one types is the script's; with no script the search is the form's (the first test).
  test.skip(noScript(info), "narrowing as one types needs script");
  const carried = carrying(context, "tiket");
  await page.goto("/help", { waitUntil: "networkidle" });
  await page.getByRole("searchbox", { name: "Cari pertanyaan" }).pressSequentially("tiket");
  await expect(page.getByRole("heading", { level: 2, name: /hasil untuk "tiket"/ })).toBeVisible();
  // Searched in the browser: the term reaches no server, not even this site's, and stays out of the address.
  await expect(page).toHaveURL(/\/help$/);
  expect(await carried()).toEqual([]);
  await page.getByRole("link", { name: "Tampilkan semua pertanyaan" }).click();
  await page.locator('a[href="#help-terms"]').first().click();
  await expect(page.getByRole("navigation", { name: "Topik bantuan" }).locator('[aria-current="true"]')).toHaveText(
    "Istilah",
  );
  await noSidewaysScroll(page);
});

// Each way a search with script could be asked for again: the term stays on the page and in this browser's
// history, never in the address, and no request carries it in its line, its body or a header.
test("a help search comes back on reload, from history, and the reload carries no term", async ({
  page,
  context,
}, info) => {
  test.skip(noScript(info), "the search is typed into with script");
  const carried = carrying(context);
  const typedAt = await typeSearch(page);
  await page.reload();
  await expect(noneFor(page)).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Cari pertanyaan" })).toHaveValue(TERM);
  expect(await carried()).toEqual([]);
  expect([typedAt, page.url()].filter((address) => address.includes(TERM))).toEqual([]);
});

test("a help search comes back on Back from another page, and nothing asked carries the term", async ({
  page,
  context,
}, info) => {
  test.skip(noScript(info), "the search is typed into with script");
  const carried = carrying(context);
  const typedAt = await typeSearch(page);
  // Away inside the site, where the router asks for the page's data on the way back.
  await page.locator('a[href="/"]').filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/$/);
  await page.goBack();
  await expect(noneFor(page)).toBeVisible();
  // Away by a whole page load, which the way back loads whole too.
  await page.goto("/prepare");
  await page.goBack();
  await expect(noneFor(page)).toBeVisible();
  expect(await carried()).toEqual([]);
  expect(typedAt).not.toContain(TERM);
});

test.describe("with no service worker", () => {
  // WebKit does not let a test cut off what passes through the service worker.
  test.use({ serviceWorkers: "block" });

  test("a theme switched mid-search with the refresh after it lost keeps the search, and sends no term", async ({
    page,
    context,
  }, info) => {
    test.skip(noScript(info), "the search is typed into with script");
    const carried = carrying(context);
    const typedAt = await typeSearch(page);
    await page.route(/\.data/, (route) => (route.request().method() === "GET" ? route.abort() : route.continue()));
    const lost = page.waitForEvent("requestfailed", (request) => /\.data/.test(request.url()));
    await inMenu(page, "button", "Pakai tema gelap");
    await lost;
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(noneFor(page)).toBeVisible();
    await expect(page.getByRole("searchbox", { name: "Cari pertanyaan" })).toHaveValue(TERM);
    expect(await carried()).toEqual([]);
    expect(typedAt).not.toContain(TERM);
  });
});

test("a theme switched mid-search sends the term to no server", async ({ page, context }, info) => {
  test.skip(noScript(info), "the search is typed into with script");
  const carried = carrying(context);
  const typedAt = await typeSearch(page);
  const done = refreshed(page);
  await inMenu(page, "button", "Pakai tema gelap");
  await done;
  expect(await carried()).toEqual([]);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect([typedAt, page.url()].filter((address) => address.includes(TERM))).toEqual([]);
});

test("a language picked mid-search sends the term to no server, and the page comes in it", async ({
  page,
  context,
}, info) => {
  test.skip(noScript(info), "the search is typed into with script");
  const carried = carrying(context);
  const typedAt = await typeSearch(page);
  // From the header the chooser is a dialog over the page; from Lainnya on a phone, a page of its own.
  await inMenu(page, "link", "Bahasa: Bahasa Indonesia. Ganti bahasa");
  const done = refreshed(page);
  await page.getByRole("button", { name: "English", exact: true }).click();
  await done;
  expect(await carried()).toEqual([]);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("searchbox", { name: "Search questions" })).toBeVisible();
  expect([typedAt, page.url()].filter((address) => address.includes(TERM))).toEqual([]);
});

// A search shared as an address: the server answers it once, then the term leaves the address for the
// history entry, so a reload shows the search again without asking for it.
test("a shared help search is answered once, then the term leaves the address for history", async ({
  page,
  context,
  baseURL,
}, info) => {
  test.skip(noScript(info), "with no script the shared address is the search");
  const carried = carrying(context);
  await page.goto(`/help?q=${TERM}`, { waitUntil: "networkidle" });
  await expect(noneFor(page)).toBeVisible();
  await page.reload({ waitUntil: "networkidle" });
  await expect(noneFor(page)).toBeVisible();
  expect(await carried()).toEqual([`GET ${baseURL}/help?q=${TERM}`]);
  await expect(page).toHaveURL(/\/help$/);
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

// No copy kept on the phone holds a typed term, and the browser is told to store no page of a search, whose
// later requests name only the site in their referrer.
test("a typed help search is kept nowhere on the phone, with or without signal", async ({ page, context }, info) => {
  const answer = await page.goto("/help?q=kerbaulima");
  expect(answer?.headers()["cache-control"]).toBe("private, no-store");
  expect(answer?.headers()["referrer-policy"]).toBe("strict-origin");
  test.skip(noScript(info), "the service worker needs script");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.goto("/help");
  await page.getByRole("searchbox").pressSequentially("kerbaulima");
  await expect(noneFor(page)).toBeVisible();
  await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/help")))).toBe(true);
  await context.setOffline(true);
  await page.goto("/help");
  await page.getByRole("searchbox").fill("kerbaulima");
  await expect(noneFor(page)).toBeVisible();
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
