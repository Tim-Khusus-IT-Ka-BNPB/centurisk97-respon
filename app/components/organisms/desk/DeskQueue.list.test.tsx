import { screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { FILTERS, ITEM, list, queue, renderDesk, SUMMARY } from "../../../testing/desk";

vi.mock("../DeskMapCanvas", () => ({
  DeskMapCanvas: ({ label }: { label: string }) => <section aria-label={label} />,
}));

import { DeskQueueView } from "./DeskQueue";

const table = () => within(screen.getByRole("table"));

describe("the list", () => {
  test("a table row: ticket and status, the event and place, each figure, times, reporter and how complete", async () => {
    await renderDesk(<DeskQueueView shown={list(queue())} summary={SUMMARY} filters={FILTERS} envelope={null} />, {
      path: "/desk",
    });
    expect(
      table()
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Tiket", "Kejadian", "Dampak", "Dilaporkan", "Pelapor", "Isian"]);
    const [first, second] = table().getAllByRole("row").slice(1) as HTMLElement[];
    const row = within(first as HTMLElement);
    expect(row.getByRole("link", { name: "LA-241126-01" }).getAttribute("href")).toBe("/desk/LA-241126-01");
    expect(row.getByText("Diterima")).toBeTruthy();
    expect(row.getByText("Banjir")).toBeTruthy();
    expect(row.getByText("Tidak tahu")).toBeTruthy();
    expect(row.getByText("Sukamaju, Aceh Utara")).toBeTruthy();
    // What is above zero, in words; "at least three" houses reads "3+".
    const impact = (row.getAllByRole("cell")[2] as HTMLElement).textContent;
    expect(impact).toBe("2 meninggal3+ rumah rusak");
    expect(row.getByText("24 Nov 2026, 09.30 WIB")).toBeTruthy();
    expect(row.getByText("Kejadian: 24 Nov 2026")).toBeTruthy();
    expect(row.getByText("Nomor belum diverifikasi")).toBeTruthy();
    expect(row.getByText("62% lengkap")).toBeTruthy();
    expect(row.getByText("2 foto")).toBeTruthy();
    const other = within(second as HTMLElement);
    expect(other.getByText("Kejadian: Sudah lebih dari 30 hari")).toBeTruthy();
    expect(other.getByText("Petugas BPBD (belum dikonfirmasi)")).toBeTruthy();
    expect(other.queryByText("Nomor belum diverifikasi")).toBeNull();
  });

  test("with nothing above zero, an explicit none and a figure not known yet are told apart", async () => {
    const none = { dead: 0, missing: 0, injured: 0, displaced: 0, houses: { count: 0, partial: false } };
    const unknown = { dead: null, missing: null, injured: null, displaced: null, houses: null };
    const items = [none, unknown, { ...none, missing: null }].map((impact, index) => ({
      ...ITEM,
      ticketNumber: `LA-241126-0${index + 1}`,
      impact,
    }));
    await renderDesk(
      <DeskQueueView shown={list(queue({ items }))} summary={SUMMARY} filters={FILTERS} envelope={null} />,
      { path: "/desk" },
    );
    const told = table()
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getAllByRole("cell")[2]?.textContent);
    expect(told).toEqual(["Tidak ada dampak", "Dampak belum didata", "Tidak ada dampak, sebagian belum didata"]);
  });

  test("houses under water are an impact where the hazard asks for them; elsewhere nothing changes", async () => {
    const none = { dead: 0, missing: 0, injured: 0, displaced: 0, houses: { count: 0, partial: false } };
    const impacts = [{ ...none, flooded: 60 }, { ...none, flooded: 0 }, { ...none, flooded: null }, none];
    const items = impacts.map((impact, index) => ({ ...ITEM, ticketNumber: `LA-241126-0${index + 1}`, impact }));
    await renderDesk(
      <DeskQueueView shown={list(queue({ items }))} summary={SUMMARY} filters={FILTERS} envelope={null} />,
      { path: "/desk" },
    );
    const told = table()
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getAllByRole("cell")[2]?.textContent);
    expect(told).toEqual([
      "60 rumah terendam",
      "Tidak ada dampak",
      "Tidak ada dampak, sebagian belum didata",
      "Tidak ada dampak",
    ]);
  });

  test("an emergency is marked, with what was told of victims; one tap told no hazard", async () => {
    const triage = { ...ITEM.triage, tier: "darurat" as const };
    const told = { ...ITEM, triage, emergency: { kind: "chat" as const, victims: "yes" as const } };
    const tapped = {
      ...ITEM,
      triage,
      ticketNumber: "LA-241126-02",
      hazardType: "other" as const,
      emergency: { kind: "oneTap" as const, victims: "unknown" as const },
    };
    await renderDesk(
      <DeskQueueView
        shown={list(queue({ items: [told, tapped] }))}
        summary={SUMMARY}
        filters={FILTERS}
        envelope={null}
      />,
      { path: "/desk" },
    );
    const [first, second] = table().getAllByRole("row").slice(1) as HTMLElement[];
    expect(within(first as HTMLElement).getByText("Darurat")).toBeTruthy();
    expect(within(first as HTMLElement).getByText("ada korban")).toBeTruthy();
    expect(within(second as HTMLElement).getByText("Jenis belum diketahui")).toBeTruthy();
    expect(screen.getAllByText("Darurat")).toHaveLength(4);
  });

  test("a report in an officer's hand names them, in the table and on the card", async () => {
    await renderDesk(
      <DeskQueueView
        shown={list(queue({ items: [{ ...ITEM, taker: "Uji Andi, Pusdalops BPBD Kabupaten Uji Satu" }], total: 1 }))}
        summary={{ ...SUMMARY, mayReadResponse: false }}
        filters={FILTERS}
        envelope={null}
      />,
      { path: "/desk" },
    );
    expect(screen.getAllByText("Ditangani: Uji Andi, Pusdalops BPBD Kabupaten Uji Satu")).toHaveLength(2);
    // Only an account that may read them is led to the response figures.
    expect(screen.queryByRole("link", { name: "Respons BPBD" })).toBeNull();
  });

  test("a reporter's name this account must ask for is left out of both", async () => {
    const asked = { ...ITEM, reporter: { name: null, role: "citizen" as const } };
    await renderDesk(
      <DeskQueueView
        shown={list(queue({ items: [asked], total: 1 }))}
        summary={SUMMARY}
        filters={FILTERS}
        envelope={null}
      />,
      { path: "/desk" },
    );
    expect(screen.queryByText("Uji Satu")).toBeNull();
    expect(screen.getAllByText("Warga")).toHaveLength(2);
  });

  test("a known hour of the event shows with its zone; a phone gets the same reports as cards", async () => {
    const timed = {
      ...ITEM,
      eventTime: { kind: "dateTime" as const, localDate: "2026-11-24", localTime: "08:15", zone: "WIB" as const },
    };
    await renderDesk(
      <DeskQueueView
        shown={list(queue({ items: [timed], total: 1 }))}
        summary={SUMMARY}
        filters={FILTERS}
        envelope={null}
      />,
      { path: "/desk" },
    );
    expect(table().getByText("Kejadian: 24 Nov 2026, 08.15 WIB")).toBeTruthy();
    const cards = screen
      .getAllByRole("listitem")
      .filter((item) => item.closest("ul")?.className.includes("min-[88rem]:hidden"));
    expect(cards).toHaveLength(1);
    const card = within(cards[0] as HTMLElement);
    expect(card.getByRole("link").getAttribute("href")).toBe("/desk/LA-241126-01");
    expect(card.getByText("3+").parentElement?.textContent).toBe("3+ rumah rusak");
    expect(card.getByText("Nomor belum diverifikasi")).toBeTruthy();
  });

  test("an empty queue says so; pages link to their neighbours with the filters kept", async () => {
    const view = await renderDesk(
      <DeskQueueView
        shown={list(queue({ items: [], total: 0 }))}
        summary={SUMMARY}
        filters={FILTERS}
        envelope={null}
      />,
      { path: "/desk" },
    );
    expect(screen.getByText("Belum ada laporan masuk. Laporan baru tampil di sini.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Tampilkan semua" })).toBeNull();
    view.unmount();
    await renderDesk(
      <DeskQueueView
        shown={list(queue({ page: 2, pageCount: 3, total: 120 }))}
        summary={SUMMARY}
        filters={{ ...FILTERS, status: "seen", page: 2 }}
        envelope={null}
      />,
      { path: "/desk" },
    );
    expect(screen.getByRole("link", { name: "Halaman sebelumnya" }).getAttribute("href")).toBe(
      "/desk?view=list&status=seen",
    );
    expect(screen.getByRole("link", { name: "Halaman berikutnya" }).getAttribute("href")).toBe(
      "/desk?view=list&status=seen&page=3",
    );
  });

  test("the first and last pages link one way only", async () => {
    const view = await renderDesk(
      <DeskQueueView
        shown={list(queue({ page: 1, pageCount: 2 }))}
        summary={SUMMARY}
        filters={FILTERS}
        envelope={null}
      />,
      { path: "/desk" },
    );
    expect(screen.queryByRole("link", { name: "Halaman sebelumnya" })).toBeNull();
    view.unmount();
    await renderDesk(
      <DeskQueueView
        shown={list(queue({ page: 2, pageCount: 2 }))}
        summary={SUMMARY}
        filters={{ ...FILTERS, page: 2 }}
        envelope={null}
      />,
      { path: "/desk" },
    );
    expect(screen.queryByRole("link", { name: "Halaman berikutnya" })).toBeNull();
  });
});
