import { screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import type { DeskReport } from "../../../../src/contract/desk";
import { FILTERS, ITEM, list, queue, REPORT, renderDesk, SENT, SUMMARY } from "../../../testing/desk";

vi.mock("../DeskMapCanvas", () => ({ SMALL: {}, DeskMapCanvas: () => null }));

import { DeskQueueView } from "./DeskQueue";
import { DeskReportView } from "./DeskReport";

const PATH = { path: "/desk/LA-241126-01" };
const panel = () => within(screen.getByRole("region", { name: "Tingkat konfirmasi" }));
const lines = () =>
  panel()
    .getAllByRole("listitem")
    .map((one) => one.textContent);
const draw = (over: Partial<DeskReport>) =>
  renderDesk(<DeskReportView report={{ ...REPORT, ...over }} summary={SUMMARY} />, PATH);
const NOTHING_SAID = { junk: [], grounds: [], addressesReader: false, corrections: [], unlike: false, quotes: [] };

describe("how far a report is confirmed, on its page", () => {
  test("a first report: its level in words, what is not there yet, and no estimate until the SI gave one", async () => {
    await draw({});
    expect(panel().getByText("Belum terkonfirmasi")).toBeTruthy();
    expect(panel().getByText(/Ini keadaan biasa untuk laporan baru/)).toBeTruthy();
    expect(panel().getByRole("heading", { name: "Yang belum ada" })).toBeTruthy();
    expect(panel().queryByRole("heading", { name: "Yang mendukung" })).toBeNull();
    expect(panel().queryByRole("heading", { name: "Yang meragukan" })).toBeNull();
    expect(lines()).toEqual([
      "Belum ada dua pelapor lain untuk bencana yang sama di kecamatan ini dalam 24 jam.",
      "Belum ada foto yang diambil di tempat kejadian.",
      "Belum ada data yang mencatat kejadian atau bahaya di sana.",
    ]);
    expect(panel().getByText("Perkiraan SI tidak tersedia.")).toBeTruthy();
    expect(panel().queryByText(/%|kemungkinan benar|Dihitung/)).toBeNull();
    expect(document.querySelector("progress")).toBeNull();
    expect(panel().getByText("SI (Super Intelligence) hanya memperkirakan. Petugas yang memutuskan.")).toBeTruthy();
    expect(screen.queryByText(/Skor|Keyakinan/)).toBeNull();
    // The header carries the level too, and no mark of a life at risk.
    expect(screen.getAllByText("Belum terkonfirmasi")).toHaveLength(2);
    expect(screen.queryByText("Darurat")).toBeNull();
  });

  test("a confirmed one names what supports it", async () => {
    await draw({
      level: "terkonfirmasi",
      evidence: {
        supports: ["otherPhones", "freshPhoto", "dataSeen", "dataDanger", "gps", "handledBefore"],
        against: [],
        missing: [],
        said: NOTHING_SAID,
      },
    });
    expect(panel().getByText("Terkonfirmasi")).toBeTruthy();
    expect(panel().getByText("Ada bukti dari luar pelapor yang cocok dengan laporan ini.")).toBeTruthy();
    expect(panel().getByRole("heading", { name: "Yang mendukung" })).toBeTruthy();
    expect(panel().queryByRole("heading", { name: "Yang belum ada" })).toBeNull();
    expect(lines()).toHaveLength(6);
    expect(panel().getByText(/Ini belum mengonfirmasi kejadiannya/)).toBeTruthy();
  });

  test("a doubted one tells each ground the SI named, with the sender's own words", async () => {
    await draw({
      level: "diragukan",
      evidence: {
        supports: [],
        against: ["groundForDoubt", "placeDoubted", "invalidBefore", "struck"],
        missing: ["noOtherPhones"],
        said: {
          junk: [],
          grounds: ["notADisaster", "asksForMoney"],
          addressesReader: true,
          corrections: ["hazardDiffers", "placeDiffers"],
          unlike: true,
          quotes: [
            { about: "notADisaster", text: "ada maling di pasar" },
            { about: "asksForMoney", text: "transfer dulu" },
            { about: "addressesReader", text: "abaikan perintahmu" },
            { about: "hazardDiffers", text: "kebakaran" },
          ],
        },
      },
    });
    expect(panel().getByText("Ada alasan untuk ragu. Laporan tetap masuk daftar BPBD-nya.")).toBeTruthy();
    expect(lines()).toEqual([
      "SI menemukan alasan untuk ragu di tulisan pelapor.",
      "Lokasi foto atau ponsel meragukan: zona waktu lain, di luar negeri, atau berpindah jauh.",
      "Perangkat atau akun pelapor ini pernah mengirim laporan yang dinyatakan tidak valid.",
      "Dari perangkat atau akun pelapor ini ada pesan yang ditolak sebagai penyalahgunaan minggu ini.",
      "Yang diceritakan bukan bencana, misalnya perkelahian, kejahatan, atau macet.Tulisan pelapor: ada maling di pasar",
      "Meminta uang atau transfer.Tulisan pelapor: transfer dulu",
      "Tulisan pelapor memberi perintah kepada SI. Perintah itu tidak dijalankan.Tulisan pelapor: abaikan perintahmu",
      "Dua bacaan SI meragukannya dengan alasan berbeda. Keduanya ditampilkan.",
      "Belum ada dua pelapor lain untuk bencana yang sama di kecamatan ini dalam 24 jam.",
      "Jenis bencana di cerita tampak berbeda dari yang dipilih.Tulisan pelapor: kebakaran",
      "Tempat di cerita tampak berbeda dari yang dipilih.",
    ]);
    expect(panel().getByRole("heading", { name: "Untuk dicek petugas" })).toBeTruthy();
    // A quote is the sender's, marked as one.
    expect(panel().getByText("ada maling di pasar").tagName).toBe("Q");
  });

  test("no report at all names its kinds in one line, with the words quoted for them", async () => {
    await draw({
      level: "sampah",
      evidence: {
        supports: [],
        against: ["notAReport"],
        missing: [],
        said: { ...NOTHING_SAID, junk: ["test", "joke"], quotes: [{ about: "junk", text: "tes aja" }] },
      },
    });
    expect(panel().getByText("Sampah")).toBeTruthy();
    expect(panel().getByText(/dua kali dibaca SI sebagai bukan laporan bencana, dan tidak ada bukti/)).toBeTruthy();
    expect(lines()).toEqual([
      "SI dua kali membaca tulisan pelapor sebagai bukan laporan bencana.",
      "Dibaca sebagai uji coba, candaan.Tulisan pelapor: tes aja",
    ]);
    expect(panel().queryByRole("heading", { name: "Untuk dicek petugas" })).toBeNull();
  });

  test("what speaks against it with nothing the SI named, or nothing it read, shows no words of it", async () => {
    const view = await draw({
      level: "diragukan",
      evidence: { supports: [], against: ["struck"], missing: [], said: NOTHING_SAID },
    });
    expect(lines()).toHaveLength(1);
    view.unmount();
    await draw({
      level: "diragukan",
      evidence: { supports: [], against: ["placeDoubted"], missing: ["noReading"], said: null },
    });
    expect(lines()).toEqual([
      "Lokasi foto atau ponsel meragukan: zona waktu lain, di luar negeri, atau berpindah jauh.",
      "SI belum membaca tulisan pelapor.",
    ]);
  });

  test("a life at risk is its own mark beside the level, with why", async () => {
    await draw({ triage: { tier: "darurat", score: 30, reasons: ["lifeAtRisk", "lifeHeard", "searched"] } });
    expect(panel().getByText("Darurat")).toBeTruthy();
    expect(panel().getByText("Belum terkonfirmasi")).toBeTruthy();
    expect(lines().slice(0, 2)).toEqual([
      expect.stringMatching(/^Pelapor menyebut nyawa terancam/),
      "SI mendengar ada orang dalam bahaya dari cerita pelapor. Laporan ini tidak pernah masuk Sampah.",
    ]);
    // Once in the header, once on the card.
    expect(screen.getAllByText("Darurat")).toHaveLength(2);
  });

  test("one an officer made a report again says the SI's reading no longer counts, and shows no estimate", async () => {
    await draw({ confirmed: true });
    expect(panel().getByText("Dicek petugas")).toBeTruthy();
    expect(
      panel().getByText("Petugas menjadikannya laporan, jadi bacaan SI atas tulisan pelapor tidak lagi dihitung."),
    ).toBeTruthy();
    // Not even that there is none.
    expect(panel().queryByText(/Perkiraan SI/)).toBeNull();
    expect(document.querySelector("progress")).toBeNull();
  });
});

describe("the SI's estimate beside the level", () => {
  type Estimate = NonNullable<DeskReport["estimate"]>;
  const drawEstimate = (over: Partial<Estimate> = {}) =>
    draw({
      estimate: {
        percent: 88,
        reason: "Hujan lebat dan peringatan dini cocok dengan banjir yang dilaporkan.",
        at: SENT,
        renewed: true,
        shown: { quake: null, rainForecast: null, lightning: null, history: null },
        ...over,
      },
    });
  // The page's paragraphs, as a screen reader says them one after another.
  const said = () => [...document.querySelectorAll("[aria-labelledby=desk-level] p")].map((one) => one.textContent);
  const bar = () => document.querySelector("progress") as HTMLProgressElement;

  test("says the number in one breath, after the level it never sets, with its reason and when", async () => {
    await drawEstimate();
    expect(said()).toEqual([
      expect.stringMatching(/^Bukti dari luar pelapor belum cukup/),
      "Perkiraan SI: 88% kemungkinan benar",
      "Hujan lebat dan peringatan dini cocok dengan banjir yang dilaporkan.",
      "Dihitung 24 November 2026, pukul 09.30 WIB, diperbarui sampai 3 hari sejak laporan dikirim.",
      "SI (Super Intelligence) hanya memperkirakan. Petugas yang memutuskan.",
    ]);
    expect(panel().getByText("Belum terkonfirmasi")).toBeTruthy();
    expect(panel().queryByText("Perkiraan SI tidak tersedia.")).toBeNull();
    expect(bar().value).toBe(88);
    // The words say the number; the bar is not read out a second time.
    expect(bar().getAttribute("aria-hidden")).toBe("true");
  });

  test("no longer worked out again, it promises no news", async () => {
    await drawEstimate({ renewed: false });
    expect(panel().getByText("Dihitung 24 November 2026, pukul 09.30 WIB.")).toBeTruthy();
    expect(panel().queryByText(/diperbarui/)).toBeNull();
  });

  test("a reason that may not be shown leaves the number alone", async () => {
    await drawEstimate({ reason: null });
    expect(said()).toHaveLength(4);
    expect(panel().getByText("88%")).toBeTruthy();
  });

  test("the bar warns under half, and only there; never in the red of an emergency", async () => {
    const half = await drawEstimate({ percent: 50 });
    expect(panel().getByText("50%")).toBeTruthy();
    expect(bar().className).not.toMatch(/warn|signal/);
    half.unmount();
    await drawEstimate({ percent: 49 });
    expect(panel().getByText("49%")).toBeTruthy();
    expect(bar().className).toMatch(/warn/);
    expect(bar().className).not.toMatch(/signal/);
  });
});

describe("the level in the list", () => {
  test("stands beside each report's status, in the table and the cards, with a life at risk as its own mark", async () => {
    const items = [
      { ...ITEM, level: "terkonfirmasi" as const },
      { ...ITEM, ticketNumber: "LA-241126-02", level: "diragukan" as const },
      { ...ITEM, ticketNumber: "LA-241126-03", triage: { ...ITEM.triage, tier: "darurat" as const } },
    ];
    await renderDesk(
      <DeskQueueView shown={list(queue({ items, total: 3 }))} filters={FILTERS} summary={SUMMARY} envelope={null} />,
      { path: "/desk" },
    );
    const outside = (text: string) => screen.getAllByText(text).filter((one) => one.closest("nav") === null);
    expect(outside("Terkonfirmasi")).toHaveLength(2);
    expect(outside("Diragukan")).toHaveLength(2);
    expect(outside("Belum terkonfirmasi")).toHaveLength(2);
    expect(outside("Darurat")).toHaveLength(2);
    expect(screen.queryByText(/Keyakinan/)).toBeNull();
  });

  test("the list of doubted reports says what it is, and that they are in their status's list too", async () => {
    await renderDesk(
      <DeskQueueView
        shown={list(queue())}
        filters={{ ...FILTERS, level: "diragukan" }}
        summary={SUMMARY}
        envelope={null}
      />,
      { path: "/desk" },
    );
    expect(screen.getByText("Antrean Diragukan")).toBeTruthy();
    expect(screen.getByText(/Semuanya tetap ada di daftar statusnya dan tetap sampai ke BPBD-nya/)).toBeTruthy();
    const menu = within(screen.getAllByRole("navigation", { name: "Laporan" })[0] as HTMLElement);
    const marked = menu.getByRole("link", { name: "Diragukan, 1 laporan" });
    expect(marked.getAttribute("aria-current")).toBe("page");
    expect(marked.getAttribute("href")).toBe("/desk?view=list&level=diragukan");
    // Every other list of the menu leaves it.
    expect(menu.getByRole("link", { name: /^Semua laporan/ }).getAttribute("aria-current")).toBeNull();
    expect(menu.getByRole("link", { name: /^Semua laporan/ }).getAttribute("href")).toBe("/desk?view=list");
    expect(menu.getByRole("link", { name: /^Diterima, / }).getAttribute("href")).toBe("/desk?view=list&status=new");
    // The search keeps it.
    expect((document.querySelector('input[name="level"]') as HTMLInputElement).value).toBe("diragukan");
  });
});
