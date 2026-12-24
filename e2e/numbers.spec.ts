import { expect } from "@playwright/test";
import { aboveBottomBar, noSidewaysScroll, speak, tapLands, test, wordsOf } from "./support.ts";

test("Nomor penting opens from the home's door and the header, each number a call", async ({ page }) => {
  await page.goto("/");
  // The home's own door; the header's icon is checked below.
  await page.getByRole("main").getByRole("link", { name: "Nomor penting", exact: true }).click();
  await expect(page).toHaveURL(/\/numbers$/);
  await expect(page.getByRole("heading", { level: 1, name: "Nomor penting" })).toBeVisible();
  for (const number of ["112", "115", "119"])
    await expect(page.locator(`a[href="tel:${number}"]`).first()).toBeVisible();
  // A short number is no small target.
  for (const call of await page.locator('main a[href^="tel:"]').all()) {
    const box = await call.boundingBox();
    expect(Math.min(box?.width ?? 0, box?.height ?? 0), `${await call.textContent()}`).toBeGreaterThanOrEqual(44);
  }
  await noSidewaysScroll(page);
  // The header's call icon, at every width.
  await page.goto("/help");
  await page.locator("header").getByRole("link", { name: "Nomor penting" }).first().click();
  await expect(page).toHaveURL(/\/numbers$/);
});

// From the header's call icon, the 112 row is whole above the bottom bar on the first screen, and a tap
// on it calls: in Indonesian and in the language whose band runs longest.
for (const [width, height] of [
  [320, 568],
  [360, 640],
  [390, 844],
] as const) {
  for (const language of ["id", "mak"]) {
    test(`at ${width} by ${height} in ${language} 112 sits above the bottom bar`, async ({ page, context }) => {
      await speak(context, language);
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await page
        .locator("header")
        .getByRole("link", { name: `112 ${wordsOf(language)["nav.numbers"]}`, exact: true })
        .click();
      await expect(page).toHaveURL(/\/numbers$/);
      const call = page.locator('main a[href="tel:112"]').first();
      await aboveBottomBar(page, language, [call]);
      await tapLands(call);
    });
  }
}
