import { readdirSync, readFileSync } from "node:fs";
import {
  type Browser,
  type BrowserContext,
  test as base,
  type ConsoleMessage,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";

// A page loaded whole is used once its script has taken it over, which the page marks on its root: a tap or
// a letter before that lands while the page draws itself for script, and on a slow machine it goes astray.
// A page that runs no script (no-script projects, the kept page that says there is no signal, an answer
// that is no page) is used at once, and so is one asked for at its first byte, to type into it early.
async function scriptTookOver(page: Page): Promise<void> {
  const runs = await page.evaluate(() => "__reactRouterRouteModules" in window).catch(() => false);
  if (runs) await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
}

const waiting = new WeakSet<Page>();
// Every load of a page whole, by goto, reload or the history, waits for its script to take it over.
function waitsForScript(page: Page): void {
  if (waiting.has(page)) return;
  waiting.add(page);
  const goto = page.goto.bind(page);
  const reload = page.reload.bind(page);
  const goBack = page.goBack.bind(page);
  const goForward = page.goForward.bind(page);
  const settled = async <T>(loaded: Promise<T>, waitUntil?: string): Promise<T> => {
    const response = await loaded;
    if (waitUntil !== "commit") await scriptTookOver(page);
    return response;
  };
  page.goto = (url, options) => settled(goto(url, options), options?.waitUntil);
  page.reload = (options) => settled(reload(options), options?.waitUntil);
  page.goBack = (options) => settled(goBack(options), options?.waitUntil);
  page.goForward = (options) => settled(goForward(options), options?.waitUntil);
}

// The tests' own test: each page any context of a test opens waits for its script after a whole load, and none may
// ask for what its policy refuses: the browser's own line in the console, or its event, for what a script catches.
// Another site's page that frames ours may (headers.spec.ts).
export const test = base.extend<{ waitsForScript: undefined }>({
  waitsForScript: [
    async ({ browser, context }, use) => {
      const refused: string[] = [];
      const heard = (message: ConsoleMessage) => {
        const text = message.text();
        if (text.includes("Content Security Policy") && !text.includes("frame-ancestors")) refused.push(text);
      };
      const watched = async (one: BrowserContext) => {
        one.on("console", heard);
        await one.exposeFunction("policyRefused", (what: string) => refused.push(what));
        await one.addInitScript(() =>
          addEventListener("securitypolicyviolation", (event) =>
            (globalThis as unknown as { policyRefused(what: string): void }).policyRefused(
              `${event.effectiveDirective} refused ${event.blockedURI}`,
            ),
          ),
        );
      };
      await watched(context);
      context.on("page", waitsForScript);
      for (const page of context.pages()) waitsForScript(page);
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (options) => {
        const made = await newContext(options);
        await watched(made);
        made.on("page", waitsForScript);
        return made;
      };
      await use(undefined);
      browser.newContext = newContext;
      expect(refused).toEqual([]);
    },
    { auto: true },
  ],
});

// Every test reports from its own address, so the per-address limits of one run (three one-tap
// points an hour) never meet another test's, in either browser. The server keeps it under APP_ENV
// test, from this machine only. Only our own host gets it: on a request to another host (the map
// tiles) it would force a preflight that host refuses.
export async function ownAddress(context: BrowserContext): Promise<void> {
  const part = () => Math.floor(Math.random() * 250) + 1;
  const address = `10.${part()}.${part()}.${part()}`;
  await context.route(
    (url) => url.hostname === "localhost",
    (route) => route.continue({ headers: { ...route.request().headers(), "x-client-address": address } }),
  );
}

// What a test opened beside its own page. Left open, a desk's live map and its alarm go on in the
// same browser and slow every test after it.
export async function closeOthers(browser: Browser, own: BrowserContext): Promise<void> {
  await Promise.all(browser.contexts().map((context) => (context === own ? undefined : context.close())));
}

// A synthetic number in the 0800 range, new for each run.
export const syntheticNumber = () => `0800${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

export const liveCard = (page: Page): Locator => page.locator("[data-card-kind]").last();

export async function noSidewaysScroll(page: Page): Promise<void> {
  // Measured once the page's stylesheet is in: a page loaded whole has its words before its styles, and
  // unstyled it is as wide as its widest picture.
  await page.waitForLoadState("load");
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  const screen = page.viewportSize()?.width ?? 0;
  // What sticks out past the screen, named, so a failure says where to look. A phone widens its own
  // viewport to fit what is too wide, so the screen's width is the measure, not the page's.
  const wide =
    width <= screen
      ? []
      : await page.evaluate((limit) => {
          // A box past the screen, or one whose own content runs past it, text that will not wrap too.
          const past = (one: Element) => {
            const box = one.getBoundingClientRect();
            return box.right > limit || box.left + one.scrollWidth > limit + 1;
          };
          return [...document.querySelectorAll("body *")]
            .filter(past)
            .slice(-6)
            .map(
              (one) =>
                `${one.tagName.toLowerCase()}.${one.className.toString().slice(0, 60)} ${Math.round(one.getBoundingClientRect().left + one.scrollWidth)}px "${(one.textContent ?? "").trim().slice(0, 40)}"`,
            );
        }, screen);
  expect(width, wide.join(" | ")).toBeLessThanOrEqual(screen);
}

// A person reads a page that just came before pressing on it. The second of two quick presses at one spot is held back
// (app/lib/strayPress.ts), so a press that may land where the last one did waits that out.
export const readFirst = (page: Page) => page.waitForTimeout(700);

// Fills the identity and consent form and stores it through the read-back.
export async function startReport(page: Page, name: string, number: string): Promise<void> {
  await page.goto("/");
  // The home hero's door, by its own title: the footer's site map has a link of the same name.
  await page.getByRole("link", { name: "Lapor bencana" }).and(page.locator('[aria-labelledby="door-report"]')).click();
  await expect(page.getByRole("heading", { name: "Data pelapor" })).toBeVisible();
  await page.getByLabel("Warga").check();
  await page.getByLabel("Nama").fill(name);
  await page.getByLabel("Nomor HP").fill(number);
  await page.getByRole("button", { name: "Setuju", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Periksa nomor Anda" })).toBeVisible();
  await page.getByRole("button", { name: "Ya", exact: true }).click();
  await expect(liveCard(page)).toHaveAttribute("data-card-kind", "placeSearch");
  await readFirst(page);
}

// A place searched for once the page has settled: typed while the number's read-back was still
// landing, the words were lost and an empty search went out (WebKit with no script, on CI).
export async function searchPlace(page: Page, words: string): Promise<void> {
  await page.waitForLoadState();
  const search = page.getByLabel("Cari tempat");
  await search.fill(words);
  await expect(search).toHaveValue(words);
  await page.getByRole("button", { name: "Cari tempat" }).click();
}

// Turns are paced so the 20-a-minute message limit is never reached on one number.
const PACE_MS = 3100;
let lastTurn = 0;
export async function paced(action: () => Promise<void>): Promise<void> {
  const wait = lastTurn + PACE_MS - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastTurn = Date.now();
  await action();
}

// Waits until the live card is a different one from before.
export async function nextCard(page: Page, previousId: string | null): Promise<string> {
  await expect.poll(async () => liveCard(page).getAttribute("data-card-id"), { timeout: 15_000 }).not.toBe(previousId);
  return (await liveCard(page).getAttribute("data-card-id")) as string;
}

// The reporter's answer to whatever card shows, as the main walk gives it: the first offer,
// "Tidak ada semua" or "Tidak tahu" on forms, no hour on the time card.
export async function answerCard(card: Locator, kind: string): Promise<void> {
  const buttons = card.locator('button[name="optionIds"]');
  switch (kind) {
    case "neighbourhood":
    case "textQuestion":
      return card.getByRole("button", { name: "Tidak tahu", exact: true }).click();
    case "numberForm":
      return card.getByRole("button", { name: "Tidak ada semua" }).click();
    case "chronologyReview":
      return card.getByRole("button", { name: "Tidak ada, lanjut" }).click();
    case "timeCard":
      await card.getByLabel("Hari ini").check();
      await card.getByLabel("Tidak tahu jamnya").check();
      return card.getByRole("button", { name: "Simpan jawaban" }).click();
    default: {
      // Offered a report nearby, the plain walk tells of its own event.
      if ((await card.getByRole("heading", { name: "Kejadian yang sama?" }).count()) > 0)
        return card.getByRole("button", { name: /^Bukan, kejadian lain/ }).click();
      const tiles = card.locator('input[name="optionIds"]');
      if ((await tiles.count()) === 0) return buttons.first().click();
      await tiles.first().check();
      return card.getByRole("button", { name: "Simpan jawaban" }).click();
    }
  }
}

// Right after "Kirim": the thank-you screen, a tap, a rating, then the ticket card.
export async function rateThenTicket(page: Page, rating = 4): Promise<void> {
  const thanks = page.getByRole("alertdialog");
  await expect(thanks.getByRole("heading", { name: /^Terima kasih, / })).toBeVisible();
  await thanks.getByRole("link").click();
  await expect(thanks.getByRole("heading", { name: "Bagaimana pengalaman melapor Anda?" })).toBeVisible();
  await thanks.getByRole("button", { name: `Nilai ${rating} dari 5` }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Terima kasih, laporan Anda sudah kami terima" })).toBeVisible();
}

// A language's words as the pages show them: its own line, or the Indonesian one it has not translated.
const read = (path: string) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as Record<string, string>;
export function wordsOf(language: string): Readonly<Record<string, string>> {
  const indonesian = Object.assign(
    {},
    ...readdirSync(new URL("../src/copy/id/", import.meta.url)).map((file) => read(`../src/copy/id/${file}`)),
  );
  return language === "id" ? indonesian : { ...indonesian, ...read(`../src/copy/tr/${language}.json`) };
}

// The visitor's language, as picked from the header.
export const speak = (context: BrowserContext, language: string) =>
  context.addCookies([{ name: "bahasa", value: language, domain: "localhost", path: "/" }]);

// Each part is drawn and whole above the bottom bar, on the first screen: a part not drawn has no box
// and fails, never passes as sitting at the top.
export async function aboveBottomBar(page: Page, language: string, parts: readonly Locator[]): Promise<void> {
  const bar = await page.getByRole("navigation", { name: wordsOf(language)["nav.bar.label"] }).boundingBox();
  expect(bar).not.toBeNull();
  for (const part of parts) {
    const box = await part.boundingBox();
    expect(box, `${part} is drawn`).not.toBeNull();
    expect((box?.y ?? 0) + (box?.height ?? 0), `${part} ends above the bar`).toBeLessThanOrEqual(bar?.y ?? 0);
    expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
  }
}

// A tap at the centre of a link lands on that link, not on something drawn over it.
export async function tapLands(link: Locator): Promise<void> {
  const box = await link.boundingBox();
  expect(box).not.toBeNull();
  const x = (box?.x ?? -1) + (box?.width ?? 0) / 2;
  const y = (box?.y ?? -1) + (box?.height ?? 0) / 2;
  expect(
    await link.evaluate((own, [atX, atY]) => own.contains(document.elementFromPoint(atX, atY)), [x, y] as const),
  ).toBe(true);
}

// The phone's own files a page asked for and could not get: built files, the home's maps and the marks every
// page draws. A page kept whole asks for none it cannot get, but for the frames Sigap moves to, asked for ahead
// and passed over when out of reach; those it draws, drawnFromPhone checks.
const OWN_FILES = /^\/(?:assets|map)\/|^\/(?:bnpb-emblem\.png|kris-swirl\.webp|kris-logo\.webp)$/;
export function missingFiles(page: Page): string[] {
  const missing: string[] = [];
  page.on("requestfailed", (request) => {
    const path = new URL(request.url()).pathname;
    if (OWN_FILES.test(path)) missing.push(path);
  });
  return missing;
}

// Every picture the page draws comes from the phone: each one scrolled into view, loaded and decoded within
// five seconds, and found in the worker's cache, so the browser's own cache cannot hide one that is missing.
// A lazy picture far down is asked for once it is in view, never counted broken before.
export async function drawnFromPhone(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const problems: string[] = [];
    for (const image of [...document.images].filter((one) => one.checkVisibility())) {
      image.scrollIntoView({ block: "center" });
      const loaded = await new Promise<boolean>((settle) => {
        if (image.complete) return settle(image.naturalWidth > 0);
        image.addEventListener("load", () => settle(true), { once: true });
        image.addEventListener("error", () => settle(false), { once: true });
        setTimeout(() => settle(image.complete && image.naturalWidth > 0), 5000);
      });
      const drawn =
        loaded &&
        (await image.decode().then(
          () => true,
          () => false,
        ));
      const source = image.currentSrc || image.src;
      const path = new URL(source).pathname;
      if (!drawn) problems.push(`${path} not drawn`);
      if ((await caches.match(source)) === undefined) problems.push(`${path} not on the phone`);
    }
    return problems;
  });
}
