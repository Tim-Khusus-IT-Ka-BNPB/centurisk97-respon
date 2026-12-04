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
const DECIDE_BY = { utc: "2026-11-27T02:30:00.000Z", zone: "WIB" } as const;
const ITEM_DOUBT = { enteredAt: SENT, decideBy: DECIDE_BY, late: false, fresh: [] };

const FOLDER: NonNullable<DeskSummary["folder"]> = {
  waiting: 3,
  fresh: 0,
  late: 0,
  oldest: null,
  week: null,
  stopped: null,
};
const withFolder = (over: Partial<typeof FOLDER> = {}): DeskSummary => ({ ...SUMMARY, folder: { ...FOLDER, ...over } });

const CASE: NonNullable<DeskReport["doubtCase"]> = {
  state: "in",
  kind: "suspect",
  group: "B",
  concerns: ["unlikely", "inconsistentHazard"],
  enteredAt: SENT,
  decideBy: DECIDE_BY,
  late: false,
  fresh: [],
  decided: null,
};
const DOUBTED: DeskReport = {
  ...REPORT,
  status: "new",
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
  test("shows how many wait and how many have something new; the other queues are left by going there", async () => {
    const view = await drawQueue(withFolder({ fresh: 1 }));
    const folder = menu().getByRole("link", { name: "Diragukan, 3 laporan, 1 baru" });
    expect(folder.getAttribute("href")).toBe("/desk?view=list&has=doubted");
    expect(folder.getAttribute("aria-current")).toBeNull();
    // Last of the queues, with the dot of the closed ones.
    expect(menu().getAllByRole("link").at(-1)).toBe(folder);
    expect(folder.querySelector(".desk-dot-done")).toBeTruthy();
    view.unmount();
    const opened = await drawQueue(withFolder(), "doubted");
    expect(menu().getByRole("link", { name: "Diragukan, 3 laporan" }).getAttribute("aria-current")).toBe("page");
    const all = menu().getByRole("link", { name: /^Semua laporan/ });
    expect(all.getAttribute("aria-current")).toBeNull();
    expect(all.getAttribute("href")).toBe("/desk?view=list");
    expect(
      menu()
        .getByRole("link", { name: /^Diterima, / })
        .getAttribute("href"),
    ).toBe("/desk?view=list&status=new");
    opened.unmount();
  });

  test("is not there when there is nothing to show of it", async () => {
    const view = await drawQueue(SUMMARY);
    expect(menu().queryByRole("link", { name: /Diragukan/ })).toBeNull();
    view.unmount();
    await drawQueue({ ...SUMMARY, folder: null });
    expect(screen.queryByRole("link", { name: /Diragukan/ })).toBeNull();
  });

  test("is not there with no summary", async () => {
    await renderDesk(<DeskQueueView shown={list(queue())} filters={FILTERS} summary={null} envelope={null} />, {
      path: "/desk",
    });
    expect(menu().queryByRole("link", { name: /Diragukan/ })).toBeNull();
  });
});

describe("the folder's list", () => {
  test("says what it is, and each report says where it stands instead of Diterima", async () => {
    const items = [
      { ...ITEM, doubt: { ...ITEM_DOUBT, late: true, fresh: ["photo" as const] } },
      { ...ITEM, ticketNumber: "LA-241126-02", doubt: ITEM_DOUBT },
    ];
    await drawQueue(withFolder(), "doubted", items);
    expect(screen.getByRole("heading", { level: 1, name: "Diragukan" })).toBeTruthy();
    expect(screen.getByText(/SI \(Super Intelligence\) meragukan laporan di sini dua kali/)).toBeTruthy();
    // The table and the cards, each with its chips.
    expect(screen.getAllByText("Diragukan").filter((one) => one.closest("nav") === null)).toHaveLength(5);
    expect(screen.getAllByText("Data baru")).toHaveLength(2);
    expect(screen.getAllByText("Lewat 3 hari")).toHaveLength(2);
    expect(screen.queryByText("Uji coba: laporan di sini ditandai saja", { exact: false })).toBeNull();
    // It is a list: no map or gallery of it, and no chips of what the reports hold.
    expect(screen.queryByRole("navigation", { name: "Isi laporan" })).toBeNull();
    expect(screen.getByRole("navigation", { name: "Jenis bencana" })).toBeTruthy();
  });

  test("a list with the folder closed shows neither its words nor its chips", async () => {
    await drawQueue(withFolder());
    expect(screen.queryByText(/SI \(Super Intelligence\) meragukan laporan di sini dua kali/)).toBeNull();
    expect(screen.getByRole("navigation", { name: "Isi laporan" })).toBeTruthy();
    expect(screen.getAllByText("Diterima").length).toBeGreaterThan(1);
  });

  test("empty, it says so, and the way back to everything", async () => {
    await drawQueue(withFolder({ waiting: 0 }), "doubted", []);
    expect(screen.getByText("Tidak ada laporan di Diragukan.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Tampilkan semua" })).toBeTruthy();
  });

  test("tells Pusdalops its week, and says when the rule stopped itself", async () => {
    await drawQueue(
      withFolder({ week: { entered: 9, inADay: 7, real: 1 }, stopped: { at: SENT, released: 3, real: 40 } }),
      "doubted",
    );
    expect(
      screen.getByText("7 hari terakhir: 9 laporan masuk, 7 diputuskan dalam sehari, 1 ternyata benar."),
    ).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("3 dari 40 laporan benar pernah masuk ke sini");
  });
});

describe("the reminder of the longest wait", () => {
  const oldest = { ticketNumber: "LA-241126-09", days: 1, decideBy: DECIDE_BY, late: false };

  test("names the report and the day to decide it by, on every desk page, with a way to it", async () => {
    await drawQueue(withFolder({ oldest }));
    const reminder = within(screen.getByRole("region", { name: "Diragukan" }));
    expect(
      reminder.getByText("LA-241126-09 sudah 1 hari di Diragukan. Putuskan paling lambat 27 November 2026."),
    ).toBeTruthy();
    expect(reminder.getByRole("link", { name: "Buka LA-241126-09" }).getAttribute("href")).toBe("/desk/LA-241126-09");
  });

  test("says how many are late once the time is over", async () => {
    await drawQueue(withFolder({ late: 2, oldest: { ...oldest, days: 4, late: true } }));
    expect(
      screen.getByText(
        "2 laporan di Diragukan lewat 3 hari tanpa keputusan. Yang paling lama LA-241126-09, sudah 4 hari.",
      ),
    ).toBeTruthy();
  });

  test("is not there while nothing waited a day", async () => {
    await drawQueue(withFolder());
    expect(screen.queryByRole("region", { name: "Diragukan" })).toBeNull();
  });
});

describe("a report in the folder", () => {
  const panel = () => within(screen.getByRole("region", { name: "Putuskan laporan ini" }));

  test("says why, since when and by when, with the two buttons, and nothing else to do", async () => {
    await renderDesk(<DeskReportView report={DOUBTED} summary={withFolder()} />, PATH);
    expect(panel().getByText(/SI meragukannya dua kali, dan belum ada data, pelapor lain/)).toBeTruthy();
    expect(panel().getByText("SI menilai laporan ini kemungkinan bukan laporan sungguhan.")).toBeTruthy();
    expect(panel().getByText("SI: jenis bencana yang dipilih tidak cocok dengan ceritanya.")).toBeTruthy();
    expect(panel().getByText("Masuk 24 November 2026, 09.30 WIB.")).toBeTruthy();
    expect(panel().getByText("Putuskan paling lambat 27 November 2026, 09.30 WIB.")).toBeTruthy();
    expect(panel().queryByText("Data baru")).toBeNull();
    expect(screen.queryByRole("region", { name: "Tindak lanjut" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Ambil laporan" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tandai dilihat" })).toBeNull();
    expect(screen.getByText(/Milik BPBD Aceh Utara, tetapi belum masuk daftar kerjanya/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Putuskan laporan ini" }).getAttribute("href")).toBe("#desk-actions");
    // The header says Diragukan, never Diterima.
    expect(screen.getAllByText("Diragukan").length).toBeGreaterThan(0);
    expect(screen.queryAllByText("Diterima").filter((one) => one.closest("nav") === null)).toHaveLength(0);
  });

  test("a plain test, joke or abuse says so; what came to it is listed, and a late one says its time is over", async () => {
    const report: DeskReport = {
      ...DOUBTED,
      doubt: { ...ITEM_DOUBT, late: true, fresh: ["photo", "otherPhone"] },
      doubtCase: { ...CASE, kind: "misuse", late: true, fresh: ["photo", "otherPhone"] },
    };
    await renderDesk(<DeskReportView report={report} summary={withFolder()} />, PATH);
    expect(panel().getByText(/SI dua kali menilainya uji coba, candaan, atau hinaan/)).toBeTruthy();
    expect(panel().getByText("Batas keputusan 27 November 2026, 09.30 WIB, sudah lewat.")).toBeTruthy();
    expect(
      panel()
        .getAllByRole("listitem")
        .map((one) => one.textContent),
    ).toEqual([
      "SI menilai laporan ini kemungkinan bukan laporan sungguhan.",
      "SI: jenis bencana yang dipilih tidak cocok dengan ceritanya.",
      "Pelapor menambah foto baru di tempat kejadian.",
      "Ponsel lain melaporkan bencana yang sama di kecamatan ini.",
    ]);
  });

  test("is decided with how the officer knows and a note, at the revision they read", async () => {
    const action = vi.fn(never);
    await renderDesk(<DeskReportView report={DOUBTED} summary={withFolder()} />, { ...PATH, action });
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
    fireEvent.change(panel().getByLabelText("Alasan atau catatan"), { target: { value: "Sudah ditelepon" } });
    const real = panel().getByRole("button", { name: "Jadikan laporan" }) as HTMLButtonElement;
    const notTrue = panel().getByRole("button", { name: "Tandai tidak benar" }) as HTMLButtonElement;
    expect([real.name, real.value, notTrue.value]).toEqual(["decision", "real", "notTrue"]);
    expect(Object.fromEntries(new FormData(real.form as HTMLFormElement))).toEqual({
      action: "doubt",
      revision: String(REPORT.revision),
      reason: "reporterCall",
      note: "Sudah ditelepon",
    });
    fireEvent.click(real);
    await waitFor(() => expect(panel().getByRole("button", { name: "Menyimpan..." })).toBeTruthy());
    expect(panel().getByRole("button", { name: "Tandai tidak benar" })).toBeTruthy();
  });

  test("marking it not true says it is being saved on its own button", async () => {
    await renderDesk(<DeskReportView report={DOUBTED} summary={withFolder()} />, { ...PATH, action: never });
    fireEvent.click(panel().getByRole("button", { name: "Tandai tidak benar" }));
    await waitFor(() => expect(panel().getByRole("button", { name: "Menyimpan..." })).toBeTruthy());
    expect(panel().getByRole("button", { name: "Jadikan laporan" })).toBeTruthy();
  });

  test("a refused decision keeps what was typed and says what to fix", async () => {
    const refusal = envelope("request.invalidFields", {
      fields: fieldErrors([
        { fieldId: "reason", rule: "doubt.reason", params: {} },
        { fieldId: "note", rule: "staffText.tooShort", params: { label: "desk.move.note.reason", min: 5 } },
      ]),
    });
    await renderDesk(
      <DeskReportView
        report={DOUBTED}
        summary={withFolder()}
        refusal={refusal}
        typed={{ values: { reason: "news", note: "x" }, actions: [] }}
      />,
      PATH,
    );
    const reason = panel().getByLabelText("Dari mana Anda tahu?") as HTMLSelectElement;
    expect(reason.value).toBe("news");
    expect(reason.getAttribute("aria-invalid")).toBe("true");
    expect((panel().getByLabelText("Alasan atau catatan") as HTMLTextAreaElement).value).toBe("x");
    expect(panel().getByText("Pilih dari mana Anda tahu.")).toBeTruthy();
    expect(panel().getByText(/terlalu pendek\. Tulis paling sedikit 5 huruf/)).toBeTruthy();
  });

  test("a decision just kept says what the report is now", async () => {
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
  test("says an officer checked it, in the list and on its page, in place of how sure the machine was", async () => {
    const view = await drawQueue(SUMMARY, "", [
      { ...ITEM, confirmed: true, triage: { ...ITEM.triage, tier: "rendah" } },
    ]);
    expect(screen.getAllByText("Dicek petugas")).toHaveLength(2);
    expect(screen.queryByText("Keyakinan rendah")).toBeNull();
    view.unmount();
    const report: DeskReport = { ...REPORT, confirmed: true, triage: { ...REPORT.triage, tier: "rendah" } };
    await renderDesk(<DeskReportView report={report} summary={SUMMARY} />, PATH);
    expect(screen.getAllByText("Dicek petugas")).toHaveLength(1);
    // The panel still tells what it was worth when it was sent.
    expect(screen.getAllByText("Keyakinan rendah")).toHaveLength(1);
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

  test("says who made it a real report, how they knew and what they noted", async () => {
    const report: DeskReport = { ...REPORT, doubtCase: { ...CASE, state: "released", decided: decided() } };
    await renderDesk(<DeskReportView report={report} summary={SUMMARY} />, PATH);
    expect(past().getByText("Pernah di Diragukan, lalu dijadikan laporan")).toBeTruthy();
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
    expect(past().getByText(/Keluar karena pelapor menyebut nyawa terancam/)).toBeTruthy();
    expect(past().queryByText(/^Dari:/)).toBeNull();
    view.unmount();
    const invalid: DeskReport = { ...REPORT, doubtCase: { ...CASE, state: "invalid", decided: decided() } };
    const second = await renderDesk(<DeskReportView report={invalid} summary={SUMMARY} />, PATH);
    expect(past().getByText("Pernah di Diragukan, lalu ditandai tidak benar")).toBeTruthy();
    second.unmount();
    const none = await renderDesk(<DeskReportView report={{ ...REPORT, doubtCase: null }} summary={SUMMARY} />, PATH);
    expect(screen.queryByText(/Pernah di Diragukan/)).toBeNull();
    none.unmount();
    await renderDesk(
      <DeskReportView report={{ ...REPORT, doubtCase: { ...CASE, state: "released" } }} summary={SUMMARY} />,
      PATH,
    );
    expect(screen.queryByText(/Pernah di Diragukan/)).toBeNull();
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
    expect(told.getByText("Masuk Diragukan")).toBeTruthy();
    expect(told.getByText("Keluar dari Diragukan")).toBeTruthy();
    expect(told.getByText("Dari: Berita")).toBeTruthy();
  });
});
