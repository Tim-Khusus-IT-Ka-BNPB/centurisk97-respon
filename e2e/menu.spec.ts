import { readdirSync, readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { noSidewaysScroll, speak, test, wordsOf } from "./support.ts";

// One header row at every width; from 1024px a labelled row under it that stays on screen, below it a
// bottom bar with the report in its middle and Lainnya for the rest.
test("the menus: a labelled sticky row on a wide screen, the bottom bar and Lainnya below 1024px", async ({ page }) => {
  await page.goto("/");
  const width = page.viewportSize()?.width ?? 0;
  expect((await page.locator("header").boundingBox())?.height).toBeLessThanOrEqual(80);
  await expect(page.locator("header").getByRole("link", { name: "Nomor penting" })).toHaveAttribute("href", "/numbers");
  await noSidewaysScroll(page);
  const row = page.getByRole("navigation", { name: "Menu utama" });
  const bar = page.getByRole("navigation", { name: "Menu bawah" });
  if (width >= 1024) {
    await expect(bar).toBeHidden();
    await expect(row.getByRole("link", { name: "Lapor bencana" })).toHaveAttribute("href", "/report");
    await row.getByRole("link", { name: "Bantuan" }).click();
    await expect(page).toHaveURL(/\/help$/);
    await expect(row.getByRole("link", { name: "Bantuan" })).toHaveAttribute("aria-current", "page");
    // Scrolled to the end of a long page, the row and its report button are still in view.
    await page.locator("footer").scrollIntoViewIfNeeded();
    await expect(row.getByRole("link", { name: "Lapor bencana" })).toBeInViewport();
    return;
  }
  await expect(row).toBeHidden();
  await expect(bar.getByRole("link", { name: "Beranda" })).toHaveAttribute("aria-current", "page");
  // Every control the bar shows is a full target; the closed sheet's links are not shown and not measured.
  const targets = async (count?: number) => {
    const shown = await bar.locator("a, summary, button").filter({ visible: true }).all();
    if (count !== undefined) expect(shown).toHaveLength(count);
    for (const cell of shown) {
      const box = await cell.boundingBox();
      expect(box, `${cell} is drawn`).not.toBeNull();
      expect(Math.min(box?.width ?? 0, box?.height ?? 0), `${cell}`).toBeGreaterThanOrEqual(44);
    }
  };
  await targets(5);
  // At the page's end, the footer with the site map ends above the bar.
  // Scrolled by the End key, the browser's own, so it works with no script and on a phone too.
  await page.locator("body").press("End");
  const top = (await bar.boundingBox())?.y ?? 0;
  await expect
    .poll(async () => {
      const footer = await page.locator("footer").boundingBox();
      return (footer?.y ?? Number.POSITIVE_INFINITY) + (footer?.height ?? 0);
    })
    .toBeLessThanOrEqual(top + 1);
  // Lainnya opens a sheet of named groups, with the language and the theme.
  await bar.locator("summary", { hasText: "Lainnya" }).click();
  await expect(
    page.getByRole("region", { name: "Pengaturan" }).getByRole("button", { name: "Pakai tema gelap" }),
  ).toBeVisible();
  // Open, the sheet's close mark, rows, language, theme and privacy link are full targets too.
  await expect(bar.getByRole("link", { name: "Tutup menu" })).toBeVisible();
  await targets();
  await page.getByRole("region", { name: "Panduan" }).getByRole("link", { name: "Bantuan" }).click();
  await expect(page).toHaveURL(/\/help$/);
  await expect(bar.locator("details")).not.toHaveAttribute("open");
});

test("below 1024px what the keyboard moves to stops above the bottom bar", async ({ page, javaScriptEnabled }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 1024, "a wide screen has no bottom bar");
  // The styles alone hold it, the same with scripts on; with them off Safari's engine runs no frame to wait for.
  test.skip(!javaScriptEnabled, "the runs with scripts on measure it");
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const path of ["/info", "/numbers", "/feed?mode=peringatan"]) {
    await page.goto(path);
    const behind = await page.evaluate(async () => {
      const bar = document.querySelector("[data-site-bar]")?.getBoundingClientRect().top ?? 0;
      const found: (string | null)[] = [];
      for (const stop of document.querySelectorAll<HTMLElement>("main a, main button, main summary, footer a")) {
        if (!stop.checkVisibility()) continue;
        stop.focus();
        const under = () => stop.getBoundingClientRect().bottom > bar;
        // Safari brings what has the focus into view a few frames later.
        for (let frame = 0; frame < 20 && under(); frame++) await new Promise(requestAnimationFrame);
        if (under()) found.push(stop.textContent);
      }
      return found;
    });
    expect(behind, path).toEqual([]);
  }
});

// Low on a public page, a report and the choice of a language, so they open high; the desk's own way in keeps the
// kit's height.
test("the header is lower on a public page, a report and the choice of a language than on the desk's sign-in", async ({
  page,
}) => {
  const heightOn = async (path: string) => {
    await page.goto(path);
    return (await page.locator("header").boundingBox())?.height ?? 0;
  };
  const desk = await heightOn("/desk");
  expect(desk).toBeGreaterThanOrEqual(64);
  for (const path of ["/info", "/report", "/language"]) expect(await heightOn(path), path).toBeLessThan(desk);
});

const rowName = (language: string) =>
  (
    JSON.parse(readFileSync(new URL(`../src/copy/tr/${language}.json`, import.meta.url), "utf8")) as Record<
      string,
      string
    >
  )["nav.main"] ?? "Menu utama";

// The row in the languages whose names run longest (Balinese and Batak Toba since the feed became
// Situasi terkini): every name whole, on the screen and clear of the next, from the row's first width.
test("the row keeps every name whole and apart in the longest languages", async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "one wide browser measures the row");
  for (const language of ["ban", "bbc"]) {
    await context.addCookies([{ name: "bahasa", value: language, domain: "localhost", path: "/" }]);
    for (const width of [960, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/feed");
      const row = page.getByRole("navigation", { name: rowName(language) });
      const links = await row.getByRole("link").evaluateAll((all) =>
        all.map((link) => {
          const box = link.getBoundingClientRect();
          return {
            left: box.left,
            right: box.right,
            top: box.top,
            bottom: box.bottom,
            cut: link.scrollWidth > link.clientWidth + 1,
          };
        }),
      );
      expect(links).toHaveLength(7);
      for (const [index, one] of links.entries()) {
        expect(one.cut, `${language} ${width} link ${index} whole`).toBe(false);
        expect(one.left).toBeGreaterThanOrEqual(0);
        expect(one.right).toBeLessThanOrEqual(width);
        for (const other of links.slice(index + 1)) {
          const sameLine = Math.min(one.bottom, other.bottom) > Math.max(one.top, other.top);
          if (sameLine)
            expect(Math.max(one.left, other.left), `${language} ${width} apart`).toBeGreaterThanOrEqual(
              Math.min(one.right, other.right),
            );
        }
      }
      // One line at every width, even in the longest language.
      expect(new Set(links.map((one) => Math.round(one.top))).size, `${language} ${width} one line`).toBe(1);
    }
  }
});

// What the bottom bar does wrong with its words, each measured as drawn: a word broken over two lines (a
// label may break at a space or after its own hyphen only), a word out of its cell, a label over two
// lines, or one under 11px.
const barProblems = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    const bar = [...document.querySelectorAll("nav")].find((one) => getComputedStyle(one).position === "fixed");
    for (const cell of bar?.querySelectorAll(":scope > ul > li > a, :scope > ul > li > details > summary") ?? []) {
      const box = cell.getBoundingClientRect();
      const label = (cell.textContent ?? "").trim();
      const size = Number.parseFloat(getComputedStyle(cell).fontSize);
      if (size < 11) found.push(`"${label}" at ${size}px`);
      const lines = new Set<number>();
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const word of (node.textContent ?? "").matchAll(/[^\s-]+-?/g)) {
          const range = document.createRange();
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          const drawn = [...range.getClientRects()].filter((rect) => rect.width > 0);
          if (new Set(drawn.map((rect) => Math.round(rect.top))).size > 1) found.push(`"${word[0]}" breaks inside`);
          for (const rect of drawn) {
            lines.add(Math.round(rect.top));
            if (rect.left < box.left - 0.5 || rect.right > box.right + 0.5) found.push(`"${word[0]}" leaves its cell`);
          }
        }
      }
      if (lines.size > 2) found.push(`"${label}" takes ${lines.size} lines`);
    }
    return found;
  });

// The bottom bar's words whole in every language at the three phone sizes and in both themes, each cell
// also as the page open, in its bold look (Lainnya bold while open): a word that cannot fit its cell at
// 11px is shortened in its language, never split or shrunk further.
test("the bottom bar keeps every word whole in every language at 320, 360 and 390", async ({ page, context }, info) => {
  test.skip(!["chromium", "webkit"].includes(info.project.name), "one phone in each engine measures the bar");
  test.setTimeout(900_000);
  const languages = [
    "id",
    ...readdirSync(new URL("../src/copy/tr/", import.meta.url)).map((file) => file.replace(/\.json$/, "")),
  ];
  const found: string[] = [];
  for (const [width, height] of [
    [320, 568],
    [360, 640],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const language of languages) {
      await speak(context, language);
      for (const path of ["/", "/info", "/reports"]) {
        await page.goto(path);
        if (path === "/reports")
          await page
            .getByRole("navigation", { name: wordsOf(language)["nav.bar.label"] })
            .locator("summary")
            .click();
        for (const theme of ["light", "dark"]) {
          await page.evaluate((one) => document.documentElement.setAttribute("data-theme", one), theme);
          for (const one of await barProblems(page)) found.push(`${width} ${language} ${path} ${theme}: ${one}`);
        }
      }
    }
  }
  expect(found).toEqual([]);
});

test("the bottom bar steps aside while a field is typed in, so the keyboard cannot lift it over the field", async ({
  page,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 1024, "the row holds the places on a wide screen");
  await page.goto("/info");
  const bar = page.getByRole("navigation", { name: "Menu bawah" });
  await expect(bar).toBeVisible();
  await page.getByRole("searchbox").first().focus();
  await expect(bar).toBeHidden();
  await page.getByRole("searchbox").first().blur();
  await expect(bar).toBeVisible();
});

test("with no signal a menu page opens its kept copy or the page that says so, with 112", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name.includes("no-script"), "the service worker needs script");
  await page.goto("/");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.goto("/reports");
  await page.goto("/help");
  await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/reports")))).toBe(true);
  await context.setOffline(true);
  await page.goto("/reports");
  await expect(page.getByText(/^Disimpan di perangkat ini pada/)).toBeVisible();
  await page.goto("/info");
  await expect(page.getByRole("heading", { level: 1, name: "Tidak ada sinyal" })).toBeVisible();
  await expect(page.locator('a[href="tel:112"]')).toBeVisible();
  await context.setOffline(false);
});

// The kept copy's mark is the first page's alone: back on signal, the next page reached is fresh.
test("a page reached from a kept copy once the signal is back says nothing of being saved", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name.includes("no-script"), "the service worker needs script");
  await page.goto("/");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.goto("/reports");
  await page.goto("/help");
  await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/reports")))).toBe(true);
  await context.setOffline(true);
  await page.goto("/reports");
  await expect(page.getByText(/^Disimpan di perangkat ini pada/)).toBeVisible();
  await context.setOffline(false);
  await page
    .getByRole("navigation", { name: /Menu (bawah|utama)/ })
    .filter({ visible: true })
    .getByRole("link", { name: /Info daerah/ })
    .click();
  await expect(page).toHaveURL(/\/info$/);
  await expect(page.getByRole("searchbox", { name: "Kabupaten, kota, kecamatan, atau desa" })).toBeVisible();
  await expect(page.getByText(/^Disimpan di perangkat ini pada/)).toHaveCount(0);
  expect(await page.locator('meta[name="respon-kept"]').count()).toBe(0);
});

test("with no signal a tap on any link of a kept page opens a page, never a dead tap", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name.includes("no-script"), "the service worker needs script");
  await page.goto("/");
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.goto("/help");
  await page.goto("/reports");
  await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/help")))).toBe(true);
  await page.goto("/help");
  await context.setOffline(true);
  // A link inside the page (not a menu): the help centre's door to Laporan saya, kept before.
  await page
    .getByRole("region", { name: "Yang bisa Anda lakukan sekarang" })
    .getByRole("link", { name: "Cek laporan saya" })
    .click();
  await expect(page).toHaveURL(/\/reports$/);
  await expect(page.getByText(/^Disimpan di perangkat ini pada/)).toBeVisible();
  // A page never kept answers with the page that says there is no signal, at the address tapped.
  await page.getByRole("link", { name: "Lapor bencana" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Tidak ada sinyal" })).toBeVisible();
  await context.setOffline(false);
});

// At 200% text on a small phone (Chromium's text size, as a reader sets it), the header's name wraps beside
// its buttons, never under them, each bottom bar label stays whole in its own cell, and the bar takes at most
// a third of the screen.
test("at 200% text on a 320 by 568 phone the header and the bottom bar keep every label whole", async ({
  page,
  context,
}, info) => {
  test.skip(!info.project.name.startsWith("chromium"), "Chromium sets the reader's text size");
  await page.setViewportSize({ width: 320, height: 568 });
  await (await context.newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
  for (const path of ["/", "/prepare"]) {
    await page.goto(path);
    const problems = await page.evaluate(() => {
      const found: string[] = [];
      const lines = (element: Element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return [...range.getClientRects()].filter((line) => line.width > 0);
      };
      const header = document.querySelector("header") as HTMLElement;
      const home = header.querySelector('a[href="/"]') as HTMLElement;
      const buttons = [...header.querySelectorAll("a, button")].filter(
        (one) => one !== home && one.getBoundingClientRect().width > 0 && !one.classList.contains("sr-only"),
      );
      const first = Math.min(...buttons.map((one) => one.getBoundingClientRect().left));
      // Beside 112 at this size the kit has no room for the name and leaves it to be read out only, in a box of
      // a pixel: nothing of it is drawn then.
      const named = [...home.querySelectorAll("span")].filter(
        (one) => one.childElementCount === 0 && (one.parentElement?.getBoundingClientRect().width ?? 0) > 1,
      );
      for (const line of named.flatMap(lines))
        if (line.right > first) found.push(`name runs to ${line.right}, a button at ${first}`);
      const bar = document.querySelector('nav[aria-label="Menu bawah"]') as HTMLElement;
      const cells = [...bar.querySelectorAll(":scope > ul > li")];
      const labels = cells.flatMap((cell, index) => {
        const box = cell.getBoundingClientRect();
        const text = cell.querySelector(":scope > a, :scope > details > summary") as HTMLElement;
        return lines(text).map((line) => {
          if (line.left < box.left - 0.5 || line.right > box.right + 0.5 || line.bottom > box.bottom + 0.5)
            found.push(`"${text.textContent}" leaves its cell`);
          return { index, line };
        });
      });
      for (const a of labels)
        for (const b of labels)
          if (
            a.index < b.index &&
            a.line.right > b.line.left &&
            b.line.right > a.line.left &&
            a.line.bottom > b.line.top
          )
            if (b.line.bottom > a.line.top) found.push(`cells ${a.index} and ${b.index} overlap`);
      const height = bar.getBoundingClientRect().height;
      if (height > innerHeight / 3) found.push(`the bar takes ${height} of ${innerHeight}`);
      return found;
    });
    expect(problems, path).toEqual([]);
    await noSidewaysScroll(page);
  }
});
