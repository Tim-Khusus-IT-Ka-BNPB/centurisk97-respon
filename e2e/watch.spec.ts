import { expect } from "@playwright/test";
import { noSidewaysScroll, ownAddress, test } from "./support.ts";

test.beforeEach(async ({ context }) => ownAddress(context));

// Situasi terkini's Peringatan view opens and closes with no script too.
test("a resident opens the regencies at Siaga, then their province, and reads one's three days", async ({ page }) => {
  await page.goto("/feed");
  await page.getByRole("navigation", { name: "Tampilan" }).getByRole("link", { name: "Peringatan" }).click();
  await expect(page).toHaveURL(/\/feed\?mode=peringatan$/);
  const forecast = page.getByRole("region", { name: "Status prakiraan 3 hari" });
  const province = forecast.locator("details details").filter({ hasText: /^Aceh/ }).first();
  await expect(province).toBeHidden();
  await forecast.getByText("daerah Siaga").click();
  await province.locator("summary").click();
  await noSidewaysScroll(page);
  await province.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/info\?regency=11\.\d\d$/);
  await expect(page.getByRole("heading", { name: /^Tiga hari ke depan di/ })).toBeVisible();
});

// The hazards wait behind their own name, and a picked one is told there.
test("a resident picks a hazard from its disclosure, and the time stays as it was", async ({ page }) => {
  await page.goto("/feed?period=7");
  const hazards = page.getByRole("navigation", { name: "Jenis bencana" });
  await expect(hazards).toBeHidden();
  await page.locator("summary", { hasText: "Semua jenis" }).click();
  await hazards.getByRole("link", { name: "Tanah longsor" }).click();
  await expect(page).toHaveURL(/\/feed\?hazard=landslide&period=7$/);
  await expect(page.locator("summary", { hasText: "Tanah longsor" })).toBeVisible();
  await expect(hazards).toBeHidden();
});
