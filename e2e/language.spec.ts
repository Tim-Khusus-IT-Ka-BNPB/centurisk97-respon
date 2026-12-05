import { expect, test } from "@playwright/test";
import { noSidewaysScroll, ownAddress } from "./support.ts";

test.beforeEach(async ({ context }) => ownAddress(context));

test("a language picked from the header is the whole public site's, the desk stays Indonesian", async ({
  page,
}, info) => {
  const script = !info.project.name.includes("no-script");
  await page.goto("/missing");
  await expect(page.locator("html")).toHaveAttribute("lang", "id");
  // From 1024px the header holds the language; below, the bottom bar's Lainnya sheet does.
  const header = page.locator("header").getByRole("link", { name: "Bahasa: Bahasa Indonesia. Ganti bahasa" });
  const wide = await header.isVisible();
  if (wide) await header.click();
  else {
    const bar = page.getByRole("navigation", { name: "Menu bawah" });
    await bar.locator("summary", { hasText: "Lainnya" }).click();
    await bar.getByRole("link", { name: "Bahasa: Bahasa Indonesia. Ganti bahasa" }).click();
  }
  // The header's opens a dialog with a script; the sheet's, and any with no script, a page of its own.
  if (script && wide) await expect(page.getByRole("dialog", { name: "Pilih bahasa Anda" })).toBeVisible();
  else await expect(page).toHaveURL(/\/language\?back=/);
  await expect(page.getByRole("group", { name: "Sumatra" })).toBeVisible();
  // A whole page load from the sheet: measured once it has settled (WebKit can lay the header out once
  // before its container sizes are known).
  await page.waitForLoadState("load");
  await page.evaluate(() => document.fonts.ready);
  await noSidewaysScroll(page);
  // One tap keeps the language and, with a script, closes the dialog over the page drawn again.
  await page.getByRole("button", { name: "English", exact: true }).click();

  await expect(page).toHaveURL(/\/missing$/);
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1, name: "Report a missing person" })).toBeVisible();
  // Kept into the report, and on every other public page.
  await page.goto("/report");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.goto("/desk");
  await expect(page.locator("html")).toHaveAttribute("lang", "id");
  await expect(page.getByRole("heading", { name: "Masuk meja laporan" })).toBeVisible();
});
