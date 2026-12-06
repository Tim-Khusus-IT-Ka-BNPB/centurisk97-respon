import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { envelope } from "../../../../src/api/envelope";
import { fieldErrors } from "../../../../src/api/routes/shared";
import { FILTERS, ITEM, list, queue, REPORT, renderDesk, SENT, SUMMARY } from "../../../testing/desk";
import { never } from "../../../testing/render";

vi.mock("../DeskMapCanvas", () => ({ SMALL: {}, DeskMapCanvas: () => null }));

import { DeskQueueView } from "./DeskQueue";
import { DeskReportView } from "./DeskReport";

const PATH = { path: "/desk/LA-241126-01" };
const AREAS = [
  { area: "11", name: "Aceh", level: "province" as const },
  { area: "11.08", name: "Aceh Utara", level: "regency" as const },
  { area: "11.71", name: "Kota Banda Aceh", level: "regency" as const },
  { area: "12", name: "Sumatera Utara", level: "province" as const },
  { area: "12.01", name: "Nias", level: "regency" as const },
];
const panel = () => within(screen.getByRole("region", { name: "BPBD penanggung jawab" }));

describe("which BPBD has a report", () => {
  test("the BPBD by its name, and that the report is in its list", async () => {
    await renderDesk(<DeskReportView report={REPORT} summary={SUMMARY} />, PATH);
    expect(panel().getByText("BPBD Aceh Utara")).toBeTruthy();
    expect(panel().getByText("Laporan ini ada di antrean BPBD Aceh Utara.")).toBeTruthy();
    // An account that may not give it on sees no form for it.
    expect(panel().queryByText("Serahkan ke BPBD lain")).toBeNull();
  });

  test("Pusdalops gives it to another BPBD: every province before its regencies, the one it has picked", async () => {
    await renderDesk(<DeskReportView report={REPORT} summary={SUMMARY} areas={AREAS} />, PATH);
    fireEvent.click(panel().getByText("Serahkan ke BPBD lain"));
    const select = panel().getByLabelText("BPBD tujuan") as HTMLSelectElement;
    expect(select.value).toBe("11.08");
    const groups = [...select.querySelectorAll("optgroup")].map((group) => [
      group.label,
      [...group.querySelectorAll("option")].map((option) => `${option.value} ${option.textContent}`),
    ]);
    expect(groups).toEqual([
      ["Aceh", ["11 BPBD Provinsi Aceh", "11.08 Aceh Utara", "11.71 Kota Banda Aceh"]],
      ["Sumatera Utara", ["12 BPBD Provinsi Sumatera Utara", "12.01 Nias"]],
    ]);
    const form = select.form as HTMLFormElement;
    expect(Object.fromEntries(new FormData(form))).toEqual({
      action: "assign",
      revision: String(REPORT.revision),
      area: "11.08",
    });
  });

  test("a refused area opens the form with the fix; a closed report is not given on", async () => {
    const refused = envelope("request.invalidFields", {
      fields: fieldErrors([{ fieldId: "area", rule: "area.unknown", params: {} }]),
    });
    const view = await renderDesk(
      <DeskReportView report={REPORT} summary={SUMMARY} areas={AREAS} refusal={refused} />,
      PATH,
    );
    expect(panel().getByText(/Wilayah itu tidak ada dalam daftar/)).toBeTruthy();
    expect((panel().getByLabelText("BPBD tujuan") as HTMLSelectElement).getAttribute("aria-invalid")).toBe("true");
    view.unmount();
    await renderDesk(<DeskReportView report={{ ...REPORT, status: "closed" }} summary={SUMMARY} areas={AREAS} />, PATH);
    expect(panel().queryByText("Serahkan ke BPBD lain")).toBeNull();
  });

  test("a give on its way says so, and the history names the BPBD it went to", async () => {
    const given = {
      ...REPORT,
      history: [
        ...REPORT.history,
        {
          status: "new" as const,
          at: SENT,
          actor: "Pusdalops BNPB, Petugas Uji",
          note: null,
          forwardedTo: null,
          event: "assigned" as const,
          detail: { area: "Jawa Barat" },
        },
      ],
    };
    await renderDesk(<DeskReportView report={given} summary={SUMMARY} areas={AREAS} />, { ...PATH, action: never });
    expect(screen.getByText("Diserahkan ke BPBD Jawa Barat")).toBeTruthy();
    fireEvent.click(panel().getByText("Serahkan ke BPBD lain"));
    fireEvent.click(panel().getByRole("button", { name: "Serahkan" }));
    expect(await panel().findByRole("button", { name: "Menyimpan..." })).toBeTruthy();
  });

  test("a province's BPBD is named as one, on the page and in what was saved", async () => {
    const province = { ...REPORT, assignment: { area: "12", name: "Sumatera Utara" } };
    await renderDesk(<DeskReportView report={province} summary={SUMMARY} />, {
      ...PATH,
      entry: `${PATH.path}?saved=assignment`,
    });
    expect(panel().getByText("BPBD Provinsi Sumatera Utara")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain(
      "Laporan ini sekarang di tangan BPBD Provinsi Sumatera Utara.",
    );
  });
});

describe("the queue shows each report's BPBD", () => {
  test("in the table and the cards", async () => {
    const items = [ITEM, { ...ITEM, ticketNumber: "LA-241126-02" }];
    await renderDesk(
      <DeskQueueView shown={list(queue({ items, total: 2 }))} filters={FILTERS} summary={SUMMARY} envelope={null} />,
      { path: "/desk" },
    );
    expect(screen.getAllByText("BPBD Aceh Utara")).toHaveLength(4);
  });
});
