import { screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { CaseList } from "../../../../src/contract/cases";
import { SUMMARY } from "../../../testing/desk";
import { renderPage } from "../../../testing/render";
import { DeskCasesView } from "./DeskCases";

const opened = { utc: "2026-11-26T03:00:00.000Z", zone: "WIB" } as const;
const FILES: CaseList["files"] = [
  {
    id: "a".repeat(16),
    ticketNumber: "LA-261126-01",
    regencyCode: "11.08",
    regencyName: "Aceh Utara",
    status: "proposed",
    openedAt: opened,
  },
  {
    id: "b".repeat(16),
    ticketNumber: "LA-261126-02",
    regencyCode: "11.08",
    regencyName: "Aceh Utara",
    status: "open",
    openedAt: opened,
  },
];
const draw = (files: CaseList["files"], status: "proposed" | null = null) =>
  renderPage(<DeskCasesView files={files} status={status} summary={SUMMARY} />, { path: "/desk/cases" });

describe("the follow-up files", () => {
  test("lists each with its report, its BPBD, its state and the way into it, and counts those waiting in the menu", async () => {
    draw(FILES);
    await screen.findByRole("heading", { level: 1, name: "Berkas data lanjutan" });
    const rows = screen.getAllByRole("listitem").filter((one) => one.textContent?.includes("LA-261126"));
    expect(rows).toHaveLength(2);
    const first = within(rows[0] as HTMLElement);
    expect(first.getByRole("link", { name: "LA-261126-01" }).getAttribute("href")).toBe("/desk/LA-261126-01");
    expect(first.getByText("Menunggu diterima BNPB")).toBeTruthy();
    expect(first.getByText(/^BPBD Aceh Utara, dibuka /)).toBeTruthy();
    expect(first.getByRole("link", { name: "Buka berkas" }).getAttribute("href")).toBe(`/cases/${"a".repeat(16)}`);
    const menu = screen.getAllByRole("link", { name: /^Berkas data lanjutan/ })[0] as HTMLElement;
    expect([menu.getAttribute("href"), menu.getAttribute("aria-current")]).toEqual(["/desk/cases", "page"]);
    expect(menu.getAttribute("aria-label")).toBe("Berkas data lanjutan, 1 menunggu diterima BNPB");
  });

  test("filters by state, and says when there is none", async () => {
    const view = draw([], "proposed");
    await screen.findByRole("heading", { level: 1, name: "Berkas data lanjutan" });
    const filter = screen.getByRole("navigation", { name: "Saring menurut status berkas" });
    expect(within(filter).getByRole("link", { name: "Menunggu diterima BNPB" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(within(filter).getByRole("link", { name: "Semua berkas" }).getAttribute("href")).toBe("/desk/cases");
    expect(screen.getByText("Belum ada berkas dengan status ini.")).toBeTruthy();
    view.unmount();
    draw([]);
    expect(await screen.findByText("Belum ada berkas data lanjutan.")).toBeTruthy();
  });

  test("draws with no summary read, as when the summary failed", async () => {
    renderPage(<DeskCasesView files={FILES} status={null} summary={null} />, { path: "/desk/cases" });
    expect(await screen.findByRole("heading", { level: 1, name: "Berkas data lanjutan" })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Buka berkas" })).toHaveLength(2);
  });
});
