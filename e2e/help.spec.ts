import { expect, test } from "@playwright/test";
import { noSidewaysScroll, ownAddress } from "./support.ts";

test.beforeEach(async ({ context }) => ownAddress(context));

test("help searches with no script as a shareable address, and opens one question by its link", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  await ownAddress(context);
  const page = await context.newPage();
  await page.goto("/help");
  await page.getByRole("searchbox", { name: "Cari pertanyaan" }).fill("foto");
  await page.getByRole("search").getByRole("button", { name: "Cari" }).click();
  await expect(page).toHaveURL(/\/help\?q=foto$/);
  await expect(page.getByRole("heading", { level: 2, name: /hasil untuk "foto"/ })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await page.goto("/help?open=q-after-track#q-after-track");
  await expect(page.locator("#q-after-track")).toHaveAttribute("open", "");
  await expect(page.getByText("Nomor tiket saja tidak bisa membuka laporan")).toBeInViewport();
  await context.close();
});

test("help narrows as the visitor types, never sending the term, and marks the topic in view", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  await page.goto("/help", { waitUntil: "networkidle" });
  await page.getByRole("searchbox", { name: "Cari pertanyaan" }).pressSequentially("tiket");
  await expect(page).toHaveURL(/\/help\?q=tiket$/);
  // Searched in the browser: the term reaches no server, not even this site's.
  expect(asked.filter((url) => url.includes("tiket"))).toEqual([]);
  await expect(page.getByRole("heading", { level: 2, name: /hasil untuk "tiket"/ })).toBeVisible();
  await page.getByRole("link", { name: "Tampilkan semua pertanyaan" }).click();
  await page.locator('a[href="#help-terms"]').first().click();
  await expect(page.getByRole("navigation", { name: "Topik bantuan" }).locator('[aria-current="true"]')).toHaveText(
    "Istilah",
  );
  await noSidewaysScroll(page);
});

test("old help and about addresses land on the sections that took them over", async ({ page }) => {
  await page.goto("/help#help-education");
  await expect(page.getByRole("heading", { level: 2, name: "Edukasi siaga" })).toBeInViewport();
  await page.goto("/about#about-emergency");
  await expect(page.getByRole("heading", { level: 2, name: "Hubungi BNPB" })).toBeInViewport();
});
