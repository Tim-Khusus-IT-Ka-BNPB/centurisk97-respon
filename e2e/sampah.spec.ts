import { expect } from "@playwright/test";
import pg from "pg";
import { sendReport, signIn } from "./desk-support.ts";
import { closeOthers, noSidewaysScroll, ownAddress, test } from "./support.ts";

test.beforeEach(async ({ context }) => ownAddress(context));
test.afterEach(async ({ browser, context }) => closeOthers(browser, context));

const WORDS = "tes aja dulu ya";

// The test server has no data-processor, so nothing reads a report's words there. What the backing job keeps of
// a report the SI read twice as no report is put in its place: both readings, the level, and the folder.
async function setAside(ticketNumber: string): Promise<void> {
  const reading = JSON.stringify({
    guideline: 3,
    reading: "notAReport",
    junk: "test",
    grounds: [],
    addressesReader: false,
    corrections: [],
    eventAge: "notSaid",
    cannotJudge: null,
    quotes: [{ about: "junk", text: WORDS }],
    dropped: [],
  });
  const reasons = JSON.stringify({
    supports: [],
    against: ["notAReport"],
    missing: ["noOtherPhones", "noFreshPhoto", "noData"],
  });
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  try {
    await db.query("begin");
    // The walk told of someone trapped, which no report in the folder does.
    await db.query("update report set alarm = null where ticket_number = $1", [ticketNumber]);
    await db.query(
      `update ticket set doubted = true, revision = revision + 1, level = 'sampah', level_reasons = $2,
        triage_tier = 'sedang', triage_reasons = '["searched"]' where ticket_number = $1`,
      [ticketNumber, reasons],
    );
    for (let asked = 0; asked < 2; asked += 1)
      await db.query(
        `insert into report_reading (report_id, asked_at, model, reading)
          select report_id, now(), 'test', $2 from ticket where ticket_number = $1`,
        [ticketNumber, reading],
      );
    await db.query(
      `insert into report_doubt (ticket_number, state, kind, hazard_group, first_ai, second_ai, ai_model, checked_at,
          entered_at)
        values ($1, 'in', 'misuse', 'B', $2, $2, 'test', now(), now())`,
      [ticketNumber, reading],
    );
    await db.query(
      `insert into ticket_history (ticket_number, from_status, to_status, actor, at, event)
        select ticket_number, status, status, 'system', now(), 'doubted' from ticket where ticket_number = $1`,
      [ticketNumber],
    );
    await db.query("commit");
  } finally {
    await db.end();
  }
}

test("a report read as no report sits in Sampah: its sender is told, and an officer makes it a report again with one tap", async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(240_000);
  // From a regency no other test reports from: two more phones there confirm it, and it leaves the folder by itself.
  const regency = `32.0${1 + info.config.projects.findIndex(({ name }) => name === info.project.name)}`;
  const { ticketNumber, token } = await sendReport(browser, baseURL as string, false, regency);
  await setAside(ticketNumber);

  // Its sender reads that it was not read as a disaster report. The tracking page reads the link's key with script.
  const tracking = info.project.name.includes("no-script")
    ? null
    : await (await browser.newContext({ baseURL: baseURL as string })).newPage();
  if (tracking !== null) {
    await ownAddress(tracking.context());
    await tracking.goto(`/track#t=${token}`);
    await expect(tracking.getByText("Belum terbaca sebagai laporan bencana")).toBeVisible();
  }

  await signIn(page);
  // The folder is a list of its own, named for what it holds.
  await page.goto("/desk?view=list&has=doubted");
  await expect(page.getByRole("heading", { level: 1, name: "Sampah" })).toBeVisible();
  await expect(page.getByText(ticketNumber).locator("visible=true").first()).toBeVisible();
  await noSidewaysScroll(page);

  await page.goto(`/desk/${ticketNumber}`);
  const folder = page.getByRole("region", { name: "Laporan ini di Sampah" });
  await expect(folder.getByText(/dua kali dibaca SI sebagai bukan laporan bencana/)).toBeVisible();
  // Why, in its sender's own words.
  const level = page.getByRole("region", { name: "Tingkat konfirmasi" });
  await expect(level.getByText("Dibaca sebagai uji coba.")).toBeVisible();
  await expect(level.getByText(WORDS)).toBeVisible();
  await noSidewaysScroll(page);
  await page.screenshot({ path: info.outputPath("sampah.png"), fullPage: true });

  await folder.getByRole("button", { name: "Jadikan laporan" }).click();
  await expect(page.getByRole("status")).toContainText("Laporan ini sekarang masuk daftar sebagai Laporan diterima.");
  await expect(page.getByRole("region", { name: "Laporan ini di Sampah" })).toHaveCount(0);
  await expect(page.locator("header").getByText("Dicek petugas").first()).toBeVisible();
  // Nothing is asked of it again: it is a report like any other, with its work open.
  await expect(page.getByRole("region", { name: "Tindak lanjut" })).toBeVisible();
  if (tracking !== null) {
    await tracking.reload();
    await expect(tracking.getByText("Laporan diterima").first()).toBeVisible();
    await expect(tracking.getByText("Belum terbaca sebagai laporan bencana")).toHaveCount(0);
  }
});
