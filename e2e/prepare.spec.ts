import { expect } from "@playwright/test";
import { aboveBottomBar, noSidewaysScroll, ownAddress, speak, tapLands, test } from "./support.ts";

test.beforeEach(async ({ context }) => ownAddress(context));

// The seed is upstream's real file: 10 hazards and 7 getting-ready topics are shown, the numbers topic
// is not, and the page names the version of the text it shows.
test("Edukasi siaga shows its topics in two groups, jumps to each, and names its text", async ({ page, request }) => {
  await page.goto("/prepare");
  await expect(page.getByRole("heading", { level: 1, name: "Edukasi siaga" })).toBeVisible();
  const groups = page.getByRole("heading", { level: 2 });
  await expect(groups).toContainText(["Bila nyawa terancam sekarang", "Jenis bencana", "Bersiap sebelum bencana"]);
  await expect(page.getByText("10 topik")).toBeVisible();
  await expect(page.getByText("7 topik")).toBeVisible();
  await expect(page.locator("#prepare-nomor-darurat")).toHaveCount(0);
  await expect(page.getByText(/menunggu tinjauan resmi BNPB/)).toBeVisible();
  const version = ((await (await request.get("/api/education")).json()) as { version: string }).version;
  await expect(page.locator('meta[name="respon-education"]')).toHaveAttribute("content", version);
  // A plain link, with or without script: the address names the topic and the topic is in view.
  await page
    .getByRole("navigation", { name: "Topik Edukasi siaga" })
    .getByRole("link", { name: /Tas siaga/ })
    .click();
  await expect(page).toHaveURL(/#prepare-tas-siaga$/);
  await expect(page.getByRole("heading", { level: 3, name: "Tas siaga bencana" })).toBeInViewport();
  await page
    .getByRole("region", { name: "Tas siaga bencana" })
    .getByRole("link", { name: "Kembali ke daftar topik" })
    .click();
  await expect(page).toHaveURL(/#prepare-nav$/);
  await noSidewaysScroll(page);
});

// On a small phone 112 is whole above the bottom bar, in Indonesian and in the language whose first
// screen runs longest; a tap at its centre lands on it.
for (const [width, height] of [
  [320, 568],
  [360, 640],
  [390, 844],
] as const) {
  for (const language of ["id", "ban"]) {
    test(`at ${width} by ${height} in ${language} the call to 112 sits above the bottom bar`, async ({
      page,
      context,
    }) => {
      await speak(context, language);
      await page.setViewportSize({ width, height });
      await page.goto("/prepare");
      const call = page.locator('main a[href="tel:112"]');
      await aboveBottomBar(page, language, [call]);
      await tapLands(call);
      await noSidewaysScroll(page);
    });
  }
}

// In another language the topics are machine translated, said once, with each one's Indonesian
// original in a closed block marked as Indonesian.
test("in English the advice says it is machine translated and keeps the Indonesian one tap away", async ({
  page,
  context,
}) => {
  await speak(context, "en");
  await page.goto("/prepare");
  await expect(page.getByText(/diterjemahkan oleh mesin|machine/i).first()).toBeVisible();
  const quake = page.locator("#prepare-gempa");
  const original = quake.locator("details");
  await expect(original).not.toHaveAttribute("open");
  await original.locator("summary").click();
  await expect(original.locator('[lang="id"]').getByText("Gempa bumi")).toBeVisible();
});

// No speaker has checked the regional languages yet, so their pages give the advice in Indonesian.
test("in Toraja the advice is in Indonesian, and says why", async ({ page, context }) => {
  await speak(context, "sda");
  await page.goto("/prepare");
  await expect(page.locator('main h3[lang="id"]')).toHaveCount(17);
  await expect(page.locator("#prepare-cuaca-ekstrem")).toContainText("jauhi tiang listrik, papan reklame");
  await noSidewaysScroll(page);
});
