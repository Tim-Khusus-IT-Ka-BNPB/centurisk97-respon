import { readdirSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { ownAddress, speak, test } from "./support.ts";

test.beforeEach(async ({ context }) => ownAddress(context));

// Every page the menu reaches, and the views and pages one tap further.
const PAGES = [
  "/",
  "/info",
  "/info?regency=11.08",
  "/feed",
  "/feed?mode=peringatan",
  "/missing",
  "/numbers",
  "/help",
  "/reports",
  "/report",
  "/emergency",
  "/prepare",
  "/about",
  "/privacy",
  "/track",
];

// Indonesian and every language with words of its own.
const LANGUAGES = [
  "id",
  ...readdirSync(new URL("../src/copy/tr/", import.meta.url)).map((file) => file.replace(/\.json$/, "")),
];

// How long a page's drawn words run, to name its longest language.
const lengthOf = (page: Page) =>
  page.evaluate(() => {
    const drawn = document.body.cloneNode(true) as HTMLElement;
    for (const hidden of drawn.querySelectorAll("script, style, template, .sr-only")) hidden.remove();
    return (drawn.textContent ?? "").replace(/\s+/g, " ").length;
  });

// What the page does wrong at this text size: it scrolls sideways, words run off the screen or out of their
// box, or a box cuts the words it holds. A row that scrolls on its own (a chip row) scrolls rather than cuts,
// and a clamp to a few lines is a choice made at every size, so neither counts.
const problemsOf = (page: Page) =>
  page.evaluate((screen) => {
    const found: string[] = [];
    // A phone widens its own viewport to fit what is too wide, so the screen's width is the measure.
    const wide = document.documentElement.scrollWidth;
    if (wide > screen) found.push(`the page scrolls sideways to ${wide}px`);
    const named = (one: Element) => `${one.tagName.toLowerCase()} "${(one.textContent ?? "").trim().slice(0, 40)}"`;
    // Read out only: a box of a pixel that clips the rest, as sr-only draws, here or above.
    const readOnly = (one: Element) => {
      for (let up: Element | null = one; up; up = up.parentElement) {
        const box = up.getBoundingClientRect();
        if (box.width <= 1 && box.height <= 1 && getComputedStyle(up).overflow !== "visible") return true;
      }
      return false;
    };
    // Words in a row that scrolls on its own are reached by scrolling it.
    const row = (from: Element) => {
      for (let up = from.parentElement; up; up = up.parentElement)
        if (/auto|scroll/.test(getComputedStyle(up).overflowX)) return true;
      return false;
    };
    for (const one of document.querySelectorAll("body *")) {
      if (!one.checkVisibility({ visibilityProperty: true }) || readOnly(one)) continue;
      const style = getComputedStyle(one);
      // biome-ignore lint/performance/useDomNodeTextContent: words not drawn are not cut, as a map's names for a wider screen
      const words = one instanceof HTMLElement && one.innerText.trim() !== "";
      if (words && style.webkitLineClamp === "none") {
        if (/hidden|clip/.test(style.overflowX) && one.scrollWidth > one.clientWidth + 1)
          found.push(`${named(one)} is cut at its side`);
        if (/hidden|clip/.test(style.overflowY) && one.scrollHeight > one.clientHeight + 1)
          found.push(`${named(one)} is cut below`);
      }
      // A box its own words run out of, over whatever is beside it.
      const own = [...one.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
      if (own && style.display !== "inline" && style.overflowX === "visible" && one.scrollWidth > one.clientWidth + 1)
        found.push(`${named(one)} runs out of its box`);
      for (const node of one.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || (node.textContent ?? "").trim() === "" || row(one)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        if ([...range.getClientRects()].some((line) => line.width > 0 && (line.right > screen + 1 || line.left < -1)))
          found.push(`${named(one)} runs off the screen`);
      }
    }
    return found;
  }, page.viewportSize()?.width ?? 0);

// At the size most people read, no word is broken over two lines: a label squeezed by what is beside it breaks to a
// letter a line ("PDF" on Edukasi siaga did). A small phone, a common one, three tablets and a wide screen, closed
// parts opened too. A line may end after a hyphen or a slash.
async function brokenWords(page: Page): Promise<string[]> {
  await page.evaluate(async () => {
    for (const one of document.querySelectorAll("details")) one.open = true;
    await document.fonts.ready;
  });
  const found: string[] = [];
  for (const width of [320, 390, 600, 768, 900, 1920]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForFunction((wide) => document.documentElement.clientWidth === wide, width);
    const broken = await page.evaluate(() => {
      const words: string[] = [];
      const range = document.createRange();
      const lines = () => new Set([...range.getClientRects()].filter((line) => line.width > 0).map((line) => line.top));
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        range.selectNodeContents(node);
        if (lines().size < 2) continue;
        // Not drawn, or read out only.
        const around = node.parentElement;
        if (!around?.checkVisibility({ visibilityProperty: true }) || around.getBoundingClientRect().width <= 1)
          continue;
        for (const word of (node.textContent ?? "").matchAll(/[^\s\u200b/-]{2,}/g)) {
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          if (lines().size > 1) words.push(word[0]);
        }
      }
      return words;
    });
    found.push(...broken.map((word) => `"${word}" at ${width}px`));
  }
  return found;
}

// At 200% text on a small phone (Chromium's text size, as a reader sets it), no page the menu reaches
// scrolls sideways or cuts its words, in Indonesian, in the page's longest language and in every other; at the usual
// size no word is broken.
for (const path of PAGES)
  test(`at 200% text on a 320 by 568 phone ${path} neither scrolls sideways nor cuts text, and at 100% breaks no word`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== "chromium", "Chromium sets the reader's text size");
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 320, height: 568 });
    await (await context.newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
    // The same page beside it, at the usual text size.
    const usual = await context.newPage();
    let longest = { language: "id", length: 0 };
    for (const language of LANGUAGES) {
      await speak(context, language);
      await Promise.all([page.goto(path, { waitUntil: "networkidle" }), usual.goto(path)]);
      expect.soft(await problemsOf(page), `${path} in ${language}`).toEqual([]);
      // The home's question is its largest type: whole words at 200% too.
      if (path === "/") {
        const lines = await page.locator("#home-heading").evaluate((heading) => {
          const text = heading.firstChild as Text;
          const range = document.createRange();
          return [...text.data.matchAll(/\S+/g)]
            .filter((word) => {
              range.setStart(text, word.index);
              range.setEnd(text, word.index + word[0].length);
              return range.getClientRects().length > 1;
            })
            .map(([word]) => word);
        });
        expect.soft(lines, `the question in ${language}`).toEqual([]);
      }
      const length = await lengthOf(page);
      if (length > longest.length) longest = { language, length };
      expect.soft(await brokenWords(usual), `${path} in ${language}, at 100% text`).toEqual([]);
    }
    // Its first screen in Indonesian and in its longest language, to be looked at.
    const slug = path === "/" ? "home" : path.slice(1).replace(/\W+/g, "-");
    for (const language of new Set(["id", longest.language])) {
      await speak(context, language);
      await page.goto(path, { waitUntil: "networkidle" });
      await page.screenshot({ path: info.outputPath(`${slug}-${language}-200.png`) });
    }
  });
