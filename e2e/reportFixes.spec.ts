import { expect, test } from "@playwright/test";
import { liveCard, ownAddress, startReport, syntheticNumber } from "./support.ts";

test.beforeEach(async ({ context }) => ownAddress(context));

// On a report step the header's call icon opens the numbers over the page: two taps to 112 whole above
// the fold at 320 by 568, nothing fetched, and closing it leaves the step and the words typed as they were.
test("112 is two taps away on a report step, and the draft stays as it was", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await startReport(page, "Uji Satu", syntheticNumber());
  const box = page.getByRole("textbox", { name: "Pesan" });
  await box.fill("air setinggi lutut");
  const before = page.url();
  const icon = page.locator("header summary");
  // The numbers are already in the page: nothing is fetched to show them.
  await expect(page.locator("header a[href^='tel:']")).toHaveCount(6);
  await icon.click();
  const call = page.locator("header a[href='tel:112']");
  await expect(call).toBeVisible();
  const box112 = await call.boundingBox();
  expect(box112, "112 is drawn").not.toBeNull();
  expect((box112?.y ?? 568) + (box112?.height ?? 0)).toBeLessThanOrEqual(568);
  // The language and the call stay apart from the name; the theme waits for more room.
  await expect(page.locator("header").getByRole("button", { name: /tema/ })).toBeHidden();
  await icon.click();
  await expect(call).toBeHidden();
  expect(page.url()).toBe(before);
  await expect(box).toHaveValue("air setinggi lutut");
  await expect(liveCard(page)).toHaveAttribute("data-card-kind", "placeSearch");
});

// A place search that cannot reach the service keeps the conversation and the words typed.
test("with no signal a place search keeps the conversation and offers to search again", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name.includes("no-script"), "the page keeps its conversation with script");
  await startReport(page, "Uji Satu", syntheticNumber());
  await context.setOffline(true);
  await page.evaluate(() => Object.defineProperty(navigator, "onLine", { get: () => true }));
  await page.getByLabel("Cari tempat").fill("sukamaju");
  await page.getByRole("button", { name: "Cari tempat" }).click();
  await expect(page.getByText(/Pencarian tempat belum terkirim/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByLabel("Cari tempat")).toHaveValue("sukamaju");
  await expect(page.getByRole("link", { name: "Cari lagi" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Halaman belum bisa dibuka" })).toHaveCount(0);
  await context.setOffline(false);
});

// On a desktop Enter sends the message; Shift and Enter adds a line.
test("Enter sends with a mouse, Shift and Enter adds a line", async ({ page }, info) => {
  test.skip(!info.project.name.includes("desktop"), "a mouse is a desktop's");
  await startReport(page, "Uji Satu", syntheticNumber());
  const box = page.getByRole("textbox", { name: "Pesan" });
  await box.fill("baris satu");
  await box.press("Shift+Enter");
  await box.pressSequentially("baris dua");
  await expect(box).toHaveValue("baris satu\nbaris dua");
  await box.press("Enter");
  await expect(page.getByRole("log").getByText(/baris satu/)).toBeVisible({ timeout: 20_000 });
});

// The home's example card grows as its lines rise: at no moment does it hold an empty band waiting for them.
test("the example card never holds an empty band while its lines rise", async ({ page }) => {
  await page.goto("/");
  const card = page.locator("figure[aria-labelledby='demo-label']");
  await expect(card.locator("li").first()).toBeVisible();
  let widest = 0;
  for (let i = 0; i < 30; i++) {
    const band = await card.evaluate((figure) => {
      const lines = [...figure.querySelectorAll("li")].map((li) => li.getBoundingClientRect().bottom);
      const pager = figure.lastElementChild?.getBoundingClientRect().top ?? 0;
      return pager - Math.max(...lines);
    });
    widest = Math.max(widest, band);
    await page.waitForTimeout(100);
  }
  expect(widest).toBeLessThanOrEqual(48);
});
