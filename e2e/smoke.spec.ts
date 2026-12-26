import { expect } from "@playwright/test";
import { noSidewaysScroll, ownAddress, speak, test } from "./support.ts";

test.beforeEach(async ({ context }) => ownAddress(context));

test("the home offers one way to report and BNPB's contacts", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ada bencana di sekitar Anda?");
  await expect(page.getByRole("link", { name: "Lapor bencana" }).first()).toHaveAttribute("href", "/report");
  // BNPB's contacts live once, in the footer's site map.
  await expect(page.getByRole("heading", { name: "Kontak BNPB" })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Peta situs" }).getByText("persuratan@bnpb.go.id")).toBeVisible();
  await noSidewaysScroll(page);
});

// What the home is for is on its first screen, on small phones, upright and on their side, a low laptop window and a
// tablet on its side: the whole question, and the report button clear of a phone's bar. On the small phones also where
// the question is longest.
test("the home's question and its report button are wholly on the first screen", async ({ page, context }) => {
  const small = [
    [320, 568],
    [360, 640],
    [375, 553],
    [390, 664],
    [568, 320],
    [667, 375],
  ] as const;
  const others = [
    [390, 844],
    [1366, 650],
    [1280, 720],
    [1024, 768],
    [1440, 900],
  ] as const;
  for (const language of ["id", "jv", "ban", "en"]) {
    await speak(context, language);
    await page.goto("/");
    for (const [width, height] of language === "id" ? [...small, ...others] : small) {
      await page.setViewportSize({ width, height });
      const at = `${language}, ${width} by ${height}`;
      // Everything is measured in the new size. With no script a page has no frames to wait for.
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
      const bar = await page.locator("[data-site-bar]").boundingBox();
      const report = page.locator('a[aria-labelledby="door-report"]');
      // On a phone the calls too, whatever the language.
      const call = page.locator('section[aria-labelledby="home-heading"] a[href="tel:112"]');
      for (const part of [page.getByRole("heading", { level: 1 }), report, ...(width < 1024 ? [call] : [])]) {
        const box = await part.boundingBox();
        expect((box?.y ?? Infinity) + (box?.height ?? 0), at).toBeLessThanOrEqual(bar?.y ?? height);
      }
    }
  }
});

// Sigap leans over the report button, between words that grow with their language and the window. No line of the opening
// runs under him, on a small phone, a small tablet and a low laptop alike.
test("no words of the home's opening stand where Sigap does", async ({ page, context }) => {
  let drawn = 0;
  for (const language of ["id", "ban", "jv"]) {
    await speak(context, language);
    await page.goto("/");
    for (const [width, height] of [
      [240, 493],
      [320, 500],
      [360, 512],
      [390, 844],
      [640, 529],
      [768, 1024],
      [1024, 768],
      [1440, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
      const under = await page.evaluate(() => {
        const opening = document.querySelector('section[aria-labelledby="home-heading"]') as Element;
        const he = opening.querySelector('img[src*="/sapa."]')?.parentElement?.getBoundingClientRect();
        if (!he?.width) return null;
        const found: string[] = [];
        const walker = document.createTreeWalker(opening, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent?.trim() || !node.parentElement?.checkVisibility({ visibilityProperty: true })) continue;
          range.selectNodeContents(node);
          for (const line of range.getClientRects())
            if (line.left < he.right && line.right > he.left && line.top < he.bottom && line.bottom > he.top)
              found.push(node.textContent);
        }
        return found;
      });
      if (under === null) continue;
      drawn += 1;
      expect(under, `${language}, ${width} by ${height}`).toEqual([]);
    }
  }
  expect(drawn).toBeGreaterThan(9);
});

test("help, about and privacy open from the home with their content", async ({ page }, testInfo) => {
  await page.goto("/");
  // Bantuan sits in the site map at every width.
  await page.getByRole("navigation", { name: "Peta situs" }).getByRole("link", { name: "Bantuan" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bantuan");
  for (const group of ["Sebelum melapor", "Saat melapor", "Sesudah melapor", "Data dan privasi", "Istilah"])
    await expect(page.getByRole("heading", { level: 2, name: group, exact: true })).toBeVisible();
  await noSidewaysScroll(page);
  await page.goto("/about");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tentang Respon Bencana BNPB");
  await noSidewaysScroll(page);
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kebijakan privasi");
  const summary = page.getByRole("region", { name: "Ringkasnya" });
  const firstPromise = summary.getByRole("listitem").first();
  if (testInfo.project.name === "webkit") {
    // At 390 by 844, before any scroll, the summary's title and its first promise are wholly on the
    // first screen, clear of the phone bar.
    const bar = await page.locator("[data-site-bar]").boundingBox();
    const promise = firstPromise.getByRole("paragraph");
    for (const part of [summary.getByRole("heading", { level: 2, name: "Ringkasnya" }), promise]) {
      const box = await part.boundingBox();
      expect(box, `${part} is drawn`).not.toBeNull();
      expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.y ?? 0) + (box?.height ?? Number.POSITIVE_INFINITY)).toBeLessThanOrEqual(bar?.y ?? 0);
    }
  }
  await firstPromise.getByRole("link", { name: "7. Siapa yang dapat melihat" }).click();
  await expect(page).toHaveURL(/#privacy-access-2$/);
  await expect(page.getByRole("heading", { level: 2, name: "7. Siapa yang dapat melihat" })).toBeInViewport();
  await noSidewaysScroll(page);
});

test("a draft address nobody owns asks to sign in first and shows no message box", async ({ page }) => {
  const response = await page.goto("/report/0b4c5d6e-7f80-4912-a3b4-c5d6e7f80912");
  expect(response?.status()).toBe(401);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Laporan tidak ditemukan");
  await expect(page.getByLabel("Pesan")).toHaveCount(0);
});

test("the api answers health", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(await response.text()).toBe("ok");
});

test("the site root is the service's home", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/:\d+\/$/);
  // The hero's own door: the menus carry a link of the same name.
  const hero = page.getByRole("region", { name: "Ada bencana di sekitar Anda?" });
  await expect(hero.getByRole("link", { name: "Lapor bencana" })).toBeVisible();
});
