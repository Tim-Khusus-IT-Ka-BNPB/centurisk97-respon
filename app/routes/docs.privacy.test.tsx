import { screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { localDateText } from "../../src/copy/time";
import { PRIVACY } from "../../src/domain/privacy";
import { renderPage } from "../testing/render";
import { type Args, routeElement, visit } from "../testing/routes";
import PrivacyRoute, * as privacy from "./privacy";

const hrefs = (links: readonly HTMLElement[]) => links.map((link) => link.getAttribute("href"));
const words = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, " ").trim();

// The summary repeats section names and sentences of the text, so every query is made in its region,
// in the nav or in the text's own part.
async function drawPrivacy(cookie?: string) {
  const loaderData = privacy.loader({ request: visit("/privacy", cookie) } as Args);
  renderPage(routeElement(PrivacyRoute, { loaderData }), { path: "/privacy" });
  const nav = await screen.findByRole("navigation", { name: loaderData.texts["nav.onThisPage"] });
  const summary = screen.getByRole("region", { name: loaderData.texts["privacy.summary.title"] });
  return { loaderData, nav, summary };
}

describe("the privacy page", () => {
  test("version 10 with what changed, the summary first, then the text and its index", async () => {
    const { loaderData, nav, summary } = await drawPrivacy();
    expect(screen.getByRole("heading", { level: 2, name: "11. Hak Anda" })).toBeTruthy();
    expect(screen.getByText("26 Desember 2026")).toBeTruthy();
    // The version line reads the constant's number and date: the catalogue or the constant bumped alone fails.
    expect(screen.getByText(`Versi ${PRIVACY.version}, berlaku ${localDateText(PRIVACY.effectiveDate)}`)).toBeTruthy();
    expect(screen.queryByText(/draf uji coba/i)).toBeNull();
    // The change note names this version and what it says anew (its words are Maya's).
    expect(loaderData.texts["privacy.changed.body"]).toMatch(
      new RegExp(`^Versi ${PRIVACY.version} .*menambah satu pemakaian data: jaringan internet`),
    );
    // What the SI estimates, who reads it, and what is sent for it.
    expect(
      screen.getByText(
        /^Memeriksa laporan\. .*berapa persen kemungkinan laporan itu benar\. Perkiraan itu hanya dibaca petugas/,
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(/laporan lain, foto di tempat kejadian, .*apakah posisi HP Anda cocok dengan desa/),
    ).toBeTruthy();
    // Every kind of personal data the service takes is named, with who reads it and how long it is kept.
    for (const kind of [/^Laporan orang hilang: /, /^Kabar warga: /]) expect(screen.getAllByText(kind)).toHaveLength(3);
    expect(screen.getAllByText(/^Pesan yang ditolak asisten SI/)).toHaveLength(2);
    expect(
      screen.getByText(/^Jaringan internet yang dipakai untuk mengirim laporan: hanya sebagai kode acak/),
    ).toBeTruthy();
    expect(screen.getByText(/^Data lanjutan yang dicatat petugas BPBD/)).toBeTruthy();
    expect(screen.getByText(/^Data pribadi di data lanjutan BPBD: 5 tahun/)).toBeTruthy();
    expect(screen.getByText(/^Laporan terkirim: 2 tahun sesudah selesai ditangani/)).toBeTruthy();
    // What the machine does of words that are no report, and how long one nobody made a report again is kept.
    expect(screen.getByText(/Petugas yang memutuskan, bukan SI\./)).toBeTruthy();
    expect(screen.getByText(/disisihkan dan tidak masuk daftar kerja petugas/)).toBeTruthy();
    expect(screen.getByText(/tidak dijadikan laporan oleh petugas: 90 hari\./)).toBeTruthy();
    expect(screen.getByText(/Laporan galat aplikasi HP: 90 hari/)).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Tentang" })[0]?.getAttribute("href")).toBe("/about");
    expect(screen.queryByText(/Yang berlaku secara hukum/)).toBeNull();
    // Five promises, each with the one link to the section that governs it.
    const promises = within(summary).getAllByRole("listitem");
    expect(promises.map((item) => hrefs(within(item).getAllByRole("link")))).toEqual([
      ["#privacy-access-2"],
      ["#privacy-access-2"],
      ["#privacy-use-2"],
      ["#privacy-collected-2"],
      ["#privacy-breach-2"],
    ]);
    expect(within(summary).getAllByRole("link", { name: "7. Siapa yang dapat melihat" })).toHaveLength(2);
    expect(within(summary).getByText("Ini ringkasan saja. Yang berlaku adalah teks lengkap di bawahnya.")).toBeTruthy();
    // Then what the reader can do, each with a real control.
    expect(within(summary).getByRole("heading", { level: 3, name: "Yang bisa Anda lakukan" })).toBeTruthy();
    expect(hrefs(within(summary).getAllByRole("link")).slice(5)).toEqual([
      "#privacy-rights-2",
      "tel:117",
      "mailto:persuratan@bnpb.go.id",
      "/reports",
    ]);
    expect(within(summary).getByRole("link", { name: "Telepon 117" })).toBeTruthy();
    expect(within(summary).getByRole("link", { name: "Laporan saya" })).toBeTruthy();
    // The index starts at the summary, unnumbered, above section 1.
    const index = within(nav).getAllByRole("link");
    expect([words(index[0]), index[0]?.getAttribute("href")]).toEqual(["Ringkasnya", "#privacy-summary"]);
    expect(words(index[1])).toBe("1. Siapa kami");
    expect(within(nav).getByRole("link", { name: "11. Hak Anda" }).getAttribute("href")).toBe("#privacy-rights-2");
    // What changed sits after the summary and before section 1.
    const changed = screen.getByText("Yang berubah").parentElement as HTMLElement;
    expect(changed.textContent).toBe(`Yang berubah ${loaderData.texts["privacy.changed.body"]}`);
    expect(summary.compareDocumentPosition(changed)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(changed.compareDocumentPosition(screen.getByRole("heading", { name: "1. Siapa kami" }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  test("every jump on the page names an element there, and each summary link lands on its heading", async () => {
    const { nav, summary } = await drawPrivacy();
    const jumps = [...document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')];
    for (const jump of jumps)
      expect(document.getElementById((jump.getAttribute("href") as string).slice(1)), jump.href).not.toBeNull();
    expect(within(nav).getAllByRole("link")).toHaveLength(16);
    const summaryJumps = within(summary)
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href")?.startsWith("#"));
    expect(summaryJumps).toHaveLength(6);
    for (const link of summaryJumps) {
      const heading = document.getElementById((link.getAttribute("href") as string).slice(1));
      expect([heading?.tagName, words(heading)]).toEqual(["H2", words(link)]);
    }
    // The summary's own address is its section, which the nav marks and a jump scrolls clear of the chips.
    expect(document.getElementById("privacy-summary")).toBe(summary);
    expect(summary.className).toContain("scroll-mt-20");
  });

  test("in English the summary carries its translated title and the translation note still shows", async () => {
    const { loaderData, summary } = await drawPrivacy("bahasa=en");
    expect(loaderData.texts["privacy.summary.title"]).toBe("In short");
    expect(within(summary).getByRole("heading", { level: 2, name: "In short" })).toBeTruthy();
    expect(screen.getByText(loaderData.texts["privacy.translationNote"] as string)).toBeTruthy();
  });
});
