import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { envelope } from "../../../../src/api/envelope";
import { fieldErrors } from "../../../../src/api/routes/shared";
import type { DeskReport, DeskSummary } from "../../../../src/contract/desk";
import { FILTERS, ITEM, list, queue, REPORT, renderDesk, SENT, SUMMARY } from "../../../testing/desk";
import { never } from "../../../testing/render";

vi.mock("../DeskMapCanvas", () => ({ SMALL: {}, DeskMapCanvas: () => null }));

import { DeskQueueView } from "./DeskQueue";
import { DeskReportView } from "./DeskReport";

const PATH = { path: "/desk/LA-241126-01" };
const ITEM_DOUBT = { enteredAt: SENT, fresh: [] };

const FOLDER: NonNullable<DeskSummary["folder"]> = { waiting: 3, fresh: 0, week: null, stopped: null };
const withFolder = (over: Partial<typeof FOLDER> = {}): DeskSummary => ({ ...SUMMARY, folder: { ...FOLDER, ...over } });

const CASE: NonNullable<DeskReport["doubtCase"]> = {
  state: "in",
  kind: "misuse",
  group: "B",
  concerns: [],
  enteredAt: SENT,
  fresh: [],
  decided: null,
};
const ASIDE: DeskReport = {
  ...REPORT,
  status: "new",
  level: "sampah",
  mayTake: false,
  nextStatuses: [],
  doubt: ITEM_DOUBT,
  doubtCase: CASE,
};

const menu = () => within(screen.getAllByRole("navigation", { name: "Laporan" })[0] as HTMLElement);
const drawQueue = (summary: DeskSummary, has = "", items = [ITEM]) =>
  renderDesk(
    <DeskQueueView
      shown={list(queue({ items, total: items.length }))}
      filters={{ ...FILTERS, has }}
      summary={summary}
      envelope={null}
    />,
    { path: "/desk" },
  );

describe("the folder in the side menu", () => {
  test("is the last of the lists, with how many sit there and how many have something new", async () => {
    const view = await drawQueue(withFolder({ fresh: 1 }));
    const folder = menu().getByRole("link", { name: "Sampah, 3 laporan, 1 baru" });
    expect(folder.getAttribute("href")).toBe("/desk?view=list&has=doubted");
    expect(folder.getAttribute("aria-current")).toBeNull();
    expect(menu().getAllByRole("link").at(-1)).toBe(folder);
    // The doubted reports are a list of their own, right under all of them.
    const links = menu().getAllByRole("link");
    expect(links[1]?.getAttribute("aria-label")).toBe("Diragukan, 1 laporan");
    expect(links[1]?.getAttribute("aria-current")).toBeNull();
    view.unmount();
    const opened = await drawQueue(withFolder(), "doubted");
    expect(menu().getByRole("link", { name: "Sampah, 3 laporan" }).getAttribute("aria-current")).toBe("page");
    const all = menu().getByRole("link", { name: /^Semua laporan/ });
    expect(all.getAttribute("aria-current")).toBeNull();
    expect(all.getAttribute("href")).toBe("/desk?view=list");
    expect(
      menu()
        .getByRole("link", { name: /^Diterima, / })
        .getAttribute("href"),
    ).toBe("/desk?view=list&status=new");
    expect(menu().getByRole("link", { name: "Diragukan, 1 laporan" }).getAttribute("href")).toBe(
      "/desk?view=list&level=diragukan",
    );
    opened.unmount();
  });

  test("is not there when there is nothing to show of it, and no page reminds of it", async () => {
    const view = await drawQueue(SUMMARY);
    expect(menu().queryByRole("link", { name: /Sampah/ })).toBeNull();
    view.unmount();
    await drawQueue({ ...SUMMARY, folder: null });
    expect(screen.queryByRole("link", { name: /Sampah/ })).toBeNull();
    expect(screen.queryByRole("region", { name: /Sampah|Diragukan/ })).toBeNull();
  });

  test("with no summary only the list of doubted reports is there, without its count", async () => {
    await renderDesk(<DeskQueueView shown={list(queue())} filters={FILTERS} summary={null} envelope={null} />, {
      path: "/desk",
    });
    expect(menu().queryByRole("link", { name: /Sampah/ })).toBeNull();
    expect(menu().getByRole("link", { name: "Diragukan" })).toBeTruthy();
  });
});

describe("the folder's list", () => {
  test("says what it is, and each report says it is there instead of its status and level", async () => {
    const items = [
      { ...ITEM, level: "sampah" as const, doubt: { ...ITEM_DOUBT, fresh: ["data" as const] } },
      { ...ITEM, ticketNumber: "LA-241126-02", level: "sampah" as const, doubt: ITEM_DOUBT },
    ];
    await drawQueue(withFolder(), "doubted", items);
    expect(screen.getByRole("heading", { level: 1, name: "Sampah" })).toBeTruthy();
    expect(screen.getByText(/dua kali dibaca SI \(Super Intelligence\) sebagai bukan laporan bencana/)).toBeTruthy();
    // The heading, and the table and the cards with their chips.
    expect(screen.getAllByText("Sampah").filter((one) => one.closest("nav") === null)).toHaveLength(5);
    expect(screen.getAllByText("Data baru")).toHaveLength(2);
    expect(screen.queryAllByText("Diterima").filter((one) => one.closest("nav") === null)).toHaveLength(0);
    expect(screen.queryByText("Belum terkonfirmasi")).toBeNull();
    // It is a list: no map or gallery of it, and no chips of what the reports hold.
    expect(screen.queryByRole("navigation", { name: "Isi laporan" })).toBeNull();
    expect(screen.getByRole("navigation", { name: "Jenis bencana" })).toBeTruthy();
  });

  test("a list with the folder closed shows neither its words nor its chips", async () => {
    await drawQueue(withFolder());
    expect(screen.queryByText(/dua kali dibaca SI \(Super Intelligence\)/)).toBeNull();
    expect(screen.getByRole("navigation", { name: "Isi laporan" })).toBeTruthy();
    expect(screen.getAllByText("Diterima").length).toBeGreaterThan(1);
  });

  test("empty, it says so, and the way back to everything", async () => {
    await drawQueue(withFolder({ waiting: 0 }), "doubted", []);
    expect(screen.getByText("Tidak ada laporan di Sampah.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Tampilkan semua" })).toBeTruthy();
  });

  test("tells Pusdalops its week, and says when the rule stopped itself", async () => {
    await drawQueue(
      withFolder({ week: { entered: 9, real: 1 }, stopped: { at: SENT, released: 3, real: 40 } }),
      "doubted",
    );
    expect(screen.getByText("7 hari terakhir: 9 laporan masuk Sampah, 1 ternyata laporan sungguhan.")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("3 dari 40 laporan sungguhan pernah masuk ke sini");
  });
});

describe("a report in the folder", () => {
  const panel = () => within(screen.getByRole("region", { name: "Laporan ini di Sampah" }));
  const notTrue = () => fireEvent.click(panel().getByText("Tandai tidak benar", { selector: "summary" }));

  test("says why and since when, with one tap to make it a report again, and nothing else to do", async () => {
    await renderDesk(<DeskReportView report={ASIDE} summary={withFolder()} />, PATH);
    expect(panel().getByText(/dua kali dibaca SI sebagai bukan laporan bencana, dan tidak ada data/)).toBeTruthy();
    expect(panel().getByText("Masuk Sampah 24 November 2026, 09.30 WIB.")).toBeTruthy();
    expect(panel().getByText(/tanpa perlu alasan/)).toBeTruthy();
    expect(panel().queryByText("Data baru")).toBeNull();
    expect(panel().queryAllByRole("listitem")).toHaveLength(0);
    expect(panel().queryByText(/Putuskan paling lambat|sudah lewat/)).toBeNull();
    expect(screen.queryByRole("region", { name: "Tindak lanjut" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Ambil laporan" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tandai dilihat" })).toBeNull();
    expect(screen.getByText(/Milik BPBD Aceh Utara, tetapi tidak masuk daftar kerjanya selama di Sampah/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Laporan ini di Sampah" }).getAttribute("href")).toBe("#desk-actions");
    // The header says Sampah, never Diterima.
    expect(screen.getAllByText("Sampah").length).toBeGreaterThan(0);
    expect(screen.queryAllByText("Diterima").filter((one) => one.closest("nav") === null)).toHaveLength(0);
  });

  test("one the rule before levels set aside says so in that rule's words; what came to it is listed", async () => {
    const report: DeskReport = {
      ...ASIDE,
      doubt: { ...ITEM_DOUBT, fresh: ["photo", "otherPhone", "data"] },
      doubtCase: {
        ...CASE,
        kind: "suspect",
        concerns: ["unlikely", "inconsistentHazard"],
        fresh: ["photo", "otherPhone", "data"],
      },
    };
    await renderDesk(<DeskReportView report={report} summary={withFolder()} />, PATH);
    expect(panel().getByText(/Aturan sebelumnya menyisihkan laporan ini/)).toBeTruthy();
    expect(
      panel()
        .getAllByRole("listitem")
        .map((one) => one.textContent),
    ).toEqual([
      "SI menilai laporan ini kemungkinan bukan laporan sungguhan.",
      "SI: jenis bencana yang dipilih tidak cocok dengan ceritanya.",
      "Pelapor menambah foto baru di tempat kejadian.",
      "Ponsel lain melaporkan bencana yang sama di kecamatan ini.",
      "Data kini mencatat bahaya di sekitar tempat itu. Ini belum mengonfirmasi kejadiannya.",
    ]);
  });

  test("is made a report again with one tap, at the revision the officer read, with no reason asked", async () => {
    const action = vi.fn(never);
    await renderDesk(<DeskReportView report={ASIDE} summary={withFolder()} />, { ...PATH, action });
    const real = panel().getByRole("button", { name: "Jadikan laporan" }) as HTMLButtonElement;
    expect([real.name, real.value]).toEqual(["decision", "real"]);
    expect(Object.fromEntries(new FormData(real.form as HTMLFormElement))).toEqual({
      action: "doubt",
      revision: String(REPORT.revision),
    });
    fireEvent.click(real);
    await waitFor(() => expect(panel().getByRole("button", { name: "Menyimpan..." })).toBeTruthy());
  });

  test("marking it not true asks how the officer knows and a word for its reporter", async () => {
    await renderDesk(<DeskReportView report={ASIDE} summary={withFolder()} />, { ...PATH, action: never });
    notTrue();
    const reason = panel().getByLabelText("Dari mana Anda tahu?") as HTMLSelectElement;
    expect([...reason.options].map((one) => one.value)).toEqual([
      "",
      "reporterCall",
      "bpbdCall",
      "news",
      "photo",
      "newData",
      "other",
    ]);
    fireEvent.change(reason, { target: { value: "reporterCall" } });
    fireEvent.change(panel().getByLabelText("Alasan untuk pelapor"), { target: { value: "Tidak ada kejadian" } });
    const submit = panel().getByRole("button", { name: "Tandai tidak benar" }) as HTMLButtonElement;
    expect([submit.name, submit.value]).toEqual(["decision", "notTrue"]);
    expect(Object.fromEntries(new FormData(submit.form as HTMLFormElement))).toEqual({
      action: "doubt",
      revision: String(REPORT.revision),
      reason: "reporterCall",
      note: "Tidak ada kejadian",
    });
    fireEvent.click(submit);
    await waitFor(() => expect(panel().getByRole("button", { name: "Menyimpan..." })).toBeTruthy());
    expect(panel().getByRole("button", { name: "Jadikan laporan" })).toBeTruthy();
  });

  test("a refused marking opens again on what to fix, and keeps what was typed", async () => {
    const refusal = envelope("request.invalidFields", {
      fields: fieldErrors([
        { fieldId: "reason", rule: "doubt.reason", params: {} },
        { fieldId: "note", rule: "staffText.tooShort", params: { label: "desk.move.note.reason", min: 5 } },
      ]),
    });
    await renderDesk(
      <DeskReportView
        report={ASIDE}
        summary={withFolder()}
        refusal={refusal}
        typed={{ values: { reason: "news", note: "x" }, actions: [] }}
      />,
      PATH,
    );
    expect(panel().getByText("Tandai tidak benar", { selector: "summary" }).closest("details")?.open).toBe(true);
    const reason = panel().getByLabelText("Dari mana Anda tahu?") as HTMLSelectElement;
    expect(reason.value).toBe("news");
    expect(reason.getAttribute("aria-invalid")).toBe("true");
    expect((panel().getByLabelText("Alasan untuk pelapor") as HTMLTextAreaElement).value).toBe("x");
    expect(panel().getByText("Pilih dari mana Anda tahu.")).toBeTruthy();
    expect(panel().getByText(/terlalu pendek\. Tulis paling sedikit 5 huruf/)).toBeTruthy();
  });

  test("what was just kept says what the report is now", async () => {
    const released = { ...REPORT, status: "new" as const, doubt: null, doubtCase: null };
    const view = await renderDesk(<DeskReportView report={released} summary={SUMMARY} />, {
      ...PATH,
      entry: `${PATH.path}?saved=doubtReal`,
    });
    expect(screen.getByRole("status").textContent).toContain(
      "Laporan ini sekarang masuk daftar sebagai Laporan diterima.",
    );
    view.unmount();
    await renderDesk(<DeskReportView report={{ ...REPORT, status: "invalid" }} summary={SUMMARY} />, {
      ...PATH,
      entry: `${PATH.path}?saved=doubtNotTrue`,
    });
    expect(screen.getByRole("status").textContent).toContain("Laporan ini ditandai tidak benar");
  });
});

describe("a report an officer took out of the folder", () => {
  test("says an officer checked it, beside its level, in the list and on its page", async () => {
    const view = await drawQueue(SUMMARY, "", [{ ...ITEM, confirmed: true }]);
    expect(screen.getAllByText("Dicek petugas")).toHaveLength(2);
    expect(screen.getAllByText("Belum terkonfirmasi")).toHaveLength(2);
    view.unmount();
    await renderDesk(<DeskReportView report={{ ...REPORT, confirmed: true }} summary={SUMMARY} />, PATH);
    // In the header and on the card of its level.
    expect(screen.getAllByText("Dicek petugas")).toHaveLength(2);
  });
});

describe("a report that was in the folder", () => {
  const past = () => within(screen.getByRole("region", { name: "BPBD penanggung jawab" }));
  const decided = (over: Partial<NonNullable<NonNullable<DeskReport["doubtCase"]>["decided"]>> = {}) => ({
    at: SENT,
    by: "BPBD Kabupaten Uji Satu",
    reason: "reporterCall" as const,
    note: "Pelapor mengirim video" as string | null,
    ...over,
  });

  test("says who made it a report again, and how they knew and what they noted when they said", async () => {
    const report: DeskReport = { ...REPORT, doubtCase: { ...CASE, state: "released", decided: decided() } };
    await renderDesk(<DeskReportView report={report} summary={SUMMARY} />, PATH);
    expect(past().getByText("Pernah di Sampah, lalu dijadikan laporan oleh petugas")).toBeTruthy();
    expect(past().getByText(/BPBD Kabupaten Uji Satu/)).toBeTruthy();
    expect(past().getByText("Dari: Telepon pelapor")).toBeTruthy();
    expect(past().getByText("Pelapor mengirim video")).toBeTruthy();
    // Its work is as any other report's.
    expect(screen.getByRole("region", { name: "Tindak lanjut" })).toBeTruthy();
  });

  test("one that left by itself or was marked not true says so, and no case says nothing", async () => {
    const left: DeskReport = {
      ...REPORT,
      doubtCase: { ...CASE, state: "left", decided: decided({ by: null, reason: null, note: null }) },
    };
    const view = await renderDesk(<DeskReportView report={left} summary={SUMMARY} />, PATH);
    expect(past().getByText(/Keluar sendiri karena ada bukti yang mendukungnya/)).toBeTruthy();
    expect(past().queryByText(/^Dari:/)).toBeNull();
    view.unmount();
    const invalid: DeskReport = { ...REPORT, doubtCase: { ...CASE, state: "invalid", decided: decided() } };
    const second = await renderDesk(<DeskReportView report={invalid} summary={SUMMARY} />, PATH);
    expect(past().getByText("Masuk Sampah, lalu ditandai tidak benar")).toBeTruthy();
    second.unmount();
    const none = await renderDesk(<DeskReportView report={{ ...REPORT, doubtCase: null }} summary={SUMMARY} />, PATH);
    expect(screen.queryByText(/(Pernah di|Masuk) Sampah/)).toBeNull();
    none.unmount();
    await renderDesk(
      <DeskReportView report={{ ...REPORT, doubtCase: { ...CASE, state: "released" } }} summary={SUMMARY} />,
      PATH,
    );
    expect(screen.queryByText(/Pernah di Sampah/)).toBeNull();
  });

  test("its history names how it went in and how it went out", async () => {
    const entry = (
      event: "doubted" | "undoubted",
      actor: string | null,
      detail: DeskReport["history"][number]["detail"] = null,
    ) => ({ status: "new" as const, at: SENT, actor, note: null, forwardedTo: null, event, detail });
    const report: DeskReport = {
      ...REPORT,
      history: [entry("doubted", null), entry("undoubted", "Pusdalops BNPB, Petugas Uji", { reason: "news" })],
    };
    await renderDesk(<DeskReportView report={report} summary={SUMMARY} />, PATH);
    const told = within(screen.getByRole("region", { name: "Riwayat tiket" }));
    expect(told.getByText("Masuk Sampah")).toBeTruthy();
    expect(told.getByText("Keluar dari Sampah")).toBeTruthy();
    expect(told.getByText("Dari: Berita")).toBeTruthy();
  });
});
