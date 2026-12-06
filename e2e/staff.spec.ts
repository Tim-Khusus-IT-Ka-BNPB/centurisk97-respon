import { type Browser, expect, type Page } from "@playwright/test";
import { DESK_CODE, PROVINCE_CODE, REGENCY_CODE, REGENCY_SECOND_CODE, sendReport, signIn } from "./desk-support.ts";
import { closeOthers, noSidewaysScroll, ownAddress, syntheticNumber, test } from "./support.ts";

// The staff flows end to end: a follow-up file from opening to BNPB's acceptance, a report given to
// another BPBD, a report taken in hand, and how fast each BPBD answers.

test.beforeEach(async ({ context }, info) => {
  test.skip(info.project.name.includes("no-script"), "the desk's reports are sent through the API with script");
  await ownAddress(context);
});
test.afterEach(async ({ browser, context }) => closeOthers(browser, context));

// Another desk account in its own browser, signed in.
async function deskAs(browser: Browser, baseURL: string, code: string): Promise<Page> {
  const context = await browser.newContext({ baseURL });
  await ownAddress(context);
  const page = await context.newPage();
  await signIn(page, code);
  return page;
}

test("a BPBD keeps a follow-up file: a member joins by link and records a need, the file closes, and BNPB accepts it", async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(240_000);
  const { ticketNumber } = await sendReport(browser, baseURL as string);
  await signIn(page, REGENCY_CODE);
  await page.goto(`/desk/${ticketNumber}`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Buka data lanjutan" }).click();
  await expect(page).toHaveURL(/\/cases\/[0-9a-f]{16}$/, { timeout: 15_000 });
  const filePath = new URL(page.url()).pathname;

  // The keeper adds a member, whose link is shown once.
  const team = page.getByRole("region", { name: "Tim" });
  await team.getByLabel("Nama anggota").fill("Uji Anggota");
  await team.getByLabel("Nomor HP anggota").fill(syntheticNumber());
  await team.getByRole("button", { name: "Tambah anggota" }).click();
  const link = (await page.getByText(/\/cases\/join\/[0-9a-f]{32}$/).textContent()) as string;
  await expect(team.getByRole("listitem").filter({ hasText: "Uji Anggota" })).toContainText("Tautan belum dipakai");

  // The member joins from their own phone and records what is needed.
  const member = await browser.newContext({ baseURL });
  await ownAddress(member);
  const phone = await member.newPage();
  await phone.goto(new URL(link).pathname);
  await phone.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(phone).toHaveURL(new RegExp(`${filePath}$`));
  await expect(phone.getByText("Anda anggota tim berkas ini.")).toBeVisible();
  await phone.getByRole("navigation", { name: "Jenis data" }).getByRole("link", { name: "Kebutuhan" }).click();
  const need = phone.getByRole("region", { name: "Tambah Kebutuhan" });
  await need.getByLabel("Desa/kelurahan").fill("Uji Satu");
  await need.getByLabel("Kebutuhan", { exact: true }).selectOption({ label: "Air bersih" });
  await need.getByLabel("Jumlah", { exact: true }).fill("200");
  await need.getByLabel("Satuan").fill("liter");
  await need.getByLabel("Mendesak").selectOption({ label: "Ya" });
  await need.getByRole("button", { name: "Simpan" }).click();
  await expect(phone.getByText("Data tersimpan.")).toBeVisible();
  await noSidewaysScroll(phone);
  await phone.screenshot({ path: info.outputPath("member-need.png"), fullPage: true });

  // The keeper closes it; it waits for BNPB.
  await page.goto(filePath);
  await page.getByRole("button", { name: "Tutup berkas" }).click();
  await expect(page.getByText("Berkas ditutup dan menunggu diterima BNPB.")).toBeVisible();

  // BNPB finds it among the closings waiting, and accepts it; the report closes.
  const desk = await deskAs(browser, baseURL as string, DESK_CODE);
  await desk.goto("/desk/cases?status=proposed");
  await expect(desk.getByRole("heading", { level: 1, name: "Berkas data lanjutan" })).toBeVisible();
  const row = desk.getByRole("listitem").filter({ hasText: ticketNumber });
  await expect(row.getByText("Menunggu diterima BNPB")).toBeVisible();
  await noSidewaysScroll(desk);
  await desk.screenshot({ path: info.outputPath("cases-waiting.png"), fullPage: true });
  await row.getByRole("link", { name: "Buka berkas" }).click();
  await desk.getByRole("button", { name: "Terima penutupan" }).click();
  await expect(desk.getByText("Penutupan diterima. Tiket laporan ditutup.")).toBeVisible();
  await desk.goto("/desk/cases?status=proposed");
  await expect(desk.getByRole("listitem").filter({ hasText: ticketNumber })).toHaveCount(0);
});

test("Pusdalops gives a report to a province's BPBD: the regency's desk no longer opens it, the province's does", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const { ticketNumber } = await sendReport(browser, baseURL as string);
  await signIn(page, DESK_CODE);
  await page.goto(`/desk/${ticketNumber}`, { waitUntil: "networkidle" });
  await page.getByText("Serahkan ke BPBD lain").click();
  await page.getByLabel("BPBD tujuan").selectOption({ label: "BPBD Provinsi Sumatera Utara" });
  await page.getByRole("button", { name: "Serahkan", exact: true }).click();
  await expect(page.getByText(/Laporan ini ada di antrean BPBD Provinsi Sumatera Utara/)).toBeVisible();

  const regency = await deskAs(browser, baseURL as string, REGENCY_CODE);
  await regency.goto(`/desk/${ticketNumber}`);
  await expect(regency.getByText(/Laporan tidak ditemukan di meja akun ini/)).toBeVisible();
  const province = await deskAs(browser, baseURL as string, PROVINCE_CODE);
  await province.goto(`/desk/${ticketNumber}`);
  await expect(province.getByRole("heading", { level: 1, name: new RegExp(ticketNumber) })).toBeVisible();
});

test("a BPBD officer takes a report in hand; a second officer of the desk sees who, with nothing left to take", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const { ticketNumber } = await sendReport(browser, baseURL as string);
  await signIn(page, REGENCY_CODE);
  await page.goto(`/desk/${ticketNumber}`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Ambil laporan" }).click();
  await expect(page.getByText(/Ditangani: Uji Andi/).first()).toBeVisible();

  const second = await deskAs(browser, baseURL as string, REGENCY_SECOND_CODE);
  await second.goto(`/desk/${ticketNumber}`);
  await expect(second.getByText(/Ditangani: Uji Andi/).first()).toBeVisible();
  await expect(second.getByRole("button", { name: "Ambil laporan" })).toHaveCount(0);

  // BNPB reads how fast each BPBD answers this month; this regency's reports are counted there.
  const desk = await deskAs(browser, baseURL as string, DESK_CODE);
  await desk.goto("/desk/response");
  await expect(desk.getByRole("heading", { level: 1, name: "Respons BPBD" })).toBeVisible();
  await expect(desk.getByText("Aceh Utara").first()).toBeVisible();
  await noSidewaysScroll(desk);
});
