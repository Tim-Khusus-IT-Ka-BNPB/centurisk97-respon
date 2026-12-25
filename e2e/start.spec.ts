import { expect } from "@playwright/test";
import { noSidewaysScroll, ownAddress, syntheticNumber, test } from "./support.ts";

test.beforeEach(async ({ context }) => ownAddress(context));

test("a missing position for an officer is named under the field, tied to it, with focus on it", async ({ page }) => {
  await page.goto("/report");
  await page.getByLabel("Petugas BPBD").check();
  await page.getByLabel("Nama").fill("Uji Satu");
  await page.getByLabel("Nomor HP").fill(syntheticNumber());
  await page.getByLabel("BPBD", { exact: true }).fill("Kabupaten Contoh");
  await page.getByText("Baca kebijakan privasi lengkap").click();
  await page.getByRole("button", { name: "Setuju", exact: true }).click();
  const position = page.getByLabel("Jabatan");
  await expect(position).toBeFocused();
  await expect(position).toHaveAttribute("aria-invalid", "true");
  await expect(position).toHaveAttribute("aria-describedby", /officerPosition-error/);
  await expect(page.locator("#officerPosition-error")).toHaveText(
    "Jabatan belum diisi. Isi Jabatan untuk melanjutkan.",
  );
  await expect(page.getByLabel("BPBD", { exact: true })).toHaveValue("Kabupaten Contoh");
  await expect(page.getByLabel("Nama")).toHaveValue("Uji Satu");
  await noSidewaysScroll(page);
});

test("the number is read back as stored, and Ganti returns to the form with every value", async ({ page }) => {
  await page.goto("/report");
  await page.getByLabel("Warga").check();
  await page.getByLabel("Nama").fill("Uji Satu");
  await page.getByLabel("Nomor HP").fill("6280000000001");
  await page.getByRole("button", { name: "Setuju", exact: true }).click();
  await expect(page.getByText("Nomor ini yang akan dicatat. Benar?")).toBeVisible();
  await expect(page.getByText("+62 800 0000 0001", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Ganti", exact: true }).click();
  await expect(page.getByLabel("Nomor HP")).toHaveValue("6280000000001");
  await expect(page.getByLabel("Nomor HP")).toBeFocused();
  await expect(page.getByLabel("Warga")).toBeChecked();
});

test("with the signal gone the form stays as typed and says so where it was pressed, and Kirim lagi sends it", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name.includes("no-script"), "Without script the browser shows its own page");
  await page.goto("/report");
  await page.getByLabel("Nama").fill("Uji Satu");
  await page.getByLabel("Nomor HP").fill("80000000001");
  await context.setOffline(true);
  await page.getByRole("button", { name: "Setuju", exact: true }).click();
  await expect(page.getByText(/isian Anda masih ada/i)).toBeInViewport();
  await expect(page.getByLabel("Nama")).toHaveValue("Uji Satu");
  await noSidewaysScroll(page);
  await context.setOffline(false);
  await page.getByRole("button", { name: "Kirim lagi" }).click();
  await expect(page.getByText("+62 800 0000 0001", { exact: true })).toBeVisible();
});

test("a new reporter starts as Warga, opens at the top, and types the number after the +62 shown", async ({ page }) => {
  await page.goto("/");
  // The home hero's door, by its own title: the footer's site map has a link of the same name.
  await page.getByRole("link", { name: "Lapor bencana" }).and(page.locator('[aria-labelledby="door-report"]')).click();
  await expect(page.getByRole("heading", { name: "Data pelapor" })).toBeVisible();
  // The page opens at its top with its name focused, before 112 and the first question; a phone that scrolled the
  // home to reach the button is taken back up (smoothly, so it is waited for).
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.getByRole("heading", { level: 1, name: "Lapor bencana" })).toBeFocused();
  await expect(page.locator("header")).toBeInViewport();
  await expect(page.getByLabel("Warga")).toBeChecked();
  await page.getByLabel("Nama").fill("Uji Satu");
  await page.getByLabel("Nomor HP").fill("800 0000 0001");
  // Enter neither refuses nor consents: that is a tap on one of the two.
  await page.getByLabel("Nomor HP").press("Enter");
  await expect(page.getByRole("heading", { name: "Tidak setuju?" })).toHaveCount(0);
  await expect(page.getByLabel("Nomor HP")).toHaveValue("800 0000 0001");
  await page.getByRole("button", { name: "Setuju", exact: true }).click();
  await expect(page.getByText("+62 800 0000 0001", { exact: true })).toBeVisible();
  await noSidewaysScroll(page);
});

test("a decline asks first, its way back keeps the values, and the decline itself shows 112", async ({ page }) => {
  await page.goto("/report");
  await page.getByLabel("Warga").check();
  await page.getByLabel("Nama").fill("Uji Dua");
  await page.getByRole("button", { name: "Tidak setuju" }).click();
  await expect(page.getByRole("heading", { name: "Tidak setuju?" })).toBeVisible();
  await page.getByRole("button", { name: "Buka formulir lagi" }).click();
  await expect(page.getByLabel("Nama")).toHaveValue("Uji Dua");
  await page.getByRole("button", { name: "Tidak setuju" }).click();
  await page.getByRole("button", { name: "Ya, tidak setuju" }).click();
  const declined = page.getByRole("region", { name: "Laporan tidak dibuat" });
  await expect(declined.getByRole("heading", { name: "Laporan tidak dibuat" })).toBeVisible();
  // On a wide screen the side column offers 112 as well; the decline's own is the one asked for.
  await expect(declined.getByRole("link", { name: "Telepon 112" })).toHaveAttribute("href", "tel:112");
  expect(page.url()).not.toContain("#");
});

// A slow phone draws the page and takes the first letters before its script runs. The script must leave the
// focus there: taken back to the heading, the rest of the name goes nowhere.
test("a name typed before the page's script runs keeps the focus and every letter", async ({ page }, info) => {
  test.skip(info.project.name.includes("no-script"), "Without script nothing runs later");
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/assets\/.+\.js$/, async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/report", { waitUntil: "commit" });
  // The page's own autofocus is on its name before the first letter.
  await expect(page.getByRole("heading", { level: 1, name: "Lapor bencana" })).toBeFocused();
  const name = page.getByLabel("Nama");
  await name.fill("Uji");
  release();
  // The privacy text's close button comes with the script, after the page's first effects.
  await expect(page.getByRole("button", { name: "Tutup kebijakan privasi", includeHidden: true })).toBeAttached();
  await page.keyboard.type(" Dua");
  await expect(name).toHaveValue("Uji Dua");
  await expect(name).toBeFocused();
});
