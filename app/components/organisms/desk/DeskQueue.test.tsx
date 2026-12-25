import { screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { envelope } from "../../../../src/api/envelope";
import { FILTERS, list, queue, renderDesk, SUMMARY } from "../../../testing/desk";
import { ALL_TEXTS } from "../../../testing/render";
import { WithTexts } from "../Page";

vi.mock("../DeskMapCanvas", () => ({
  DeskMapCanvas: ({ label }: { label: string }) => <section aria-label={label} />,
}));

import { DeskQueueView } from "./DeskQueue";

const table = () => within(screen.getByRole("table"));

test("a report a week in one status is marked late in the table and the cards", async () => {
  const [item] = queue().items as [ReturnType<typeof queue>["items"][number]];
  await renderDesk(
    <DeskQueueView
      shown={list(queue({ items: [{ ...item, overdue: true }], total: 1 }))}
      summary={SUMMARY}
      filters={FILTERS}
      envelope={null}
    />,
    { path: "/desk" },
  );
  expect(within(screen.getByRole("table")).getByText("Lewat seminggu")).toBeTruthy();
  expect(screen.getAllByText("Lewat seminggu")).toHaveLength(2);
});

test("a report in a cluster is marked in the table and the cards, never as verified", async () => {
  const [item] = queue().items as [ReturnType<typeof queue>["items"][number]];
  const cluster = { tickets: [item.ticketNumber, "LA-241126-09"], reporters: 2, strong: false, sameVillage: true };
  await renderDesk(
    <DeskQueueView
      shown={list(queue({ items: [{ ...item, cluster }], total: 1 }))}
      summary={SUMMARY}
      filters={FILTERS}
      envelope={null}
    />,
    { path: "/desk" },
  );
  expect(within(screen.getByRole("table")).getByText("Gugus, 2 laporan")).toBeTruthy();
  expect(screen.getAllByText("Gugus, 2 laporan")).toHaveLength(2);
  // A local hazard joined within one village says so.
  expect(screen.getAllByText(/satu desa/).length).toBeGreaterThan(0);
});

test("one row per event: the event's other reports on the page fold under its first, each still its own link", async () => {
  const [item] = queue().items as [ReturnType<typeof queue>["items"][number]];
  const cluster = { tickets: [item.ticketNumber, "LA-241126-09"], reporters: 2, strong: false, sameVillage: false };
  const other = { ...item, ticketNumber: "LA-241126-09", cluster };
  const alone = { ...item, ticketNumber: "LA-241126-07", cluster: null };
  await renderDesk(
    <DeskQueueView
      shown={list(queue({ items: [{ ...item, cluster }, alone, other], total: 3 }))}
      summary={SUMMARY}
      filters={FILTERS}
      envelope={null}
    />,
    { path: "/desk" },
  );
  const rows = table().getAllByRole("row").slice(1);
  expect(rows).toHaveLength(3);
  expect(within(rows[1] as HTMLElement).getByText("1 laporan lain dari kejadian ini di halaman ini")).toBeTruthy();
  expect(
    within(rows[1] as HTMLElement)
      .getByRole("link", { name: /LA-241126-09/ })
      .getAttribute("href"),
  ).toBe("/desk/LA-241126-09");
  expect(within(rows[2] as HTMLElement).getByRole("link", { name: "LA-241126-07" })).toBeTruthy();
  expect(screen.getAllByText("1 laporan lain dari kejadian ini di halaman ini")).toHaveLength(2);
  // A folded report still says where it stands and how far it is confirmed.
  const folded = within(rows[1] as HTMLElement).getByRole("link", { name: /LA-241126-09/ });
  expect(folded.textContent).toContain("Diterima");
  expect(folded.textContent).toContain("Belum terkonfirmasi");
});

test("a report kept on a phone is marked from offline, and more than 2 hours late as late; a life at risk stays marked", async () => {
  const [item] = queue().items as [ReturnType<typeof queue>["items"][number]];
  // An emergency tells of a life at risk, which is the report's own mark.
  const urgent = {
    emergency: { kind: "oneTap" as const, victims: "yes" as const },
    triage: { ...item.triage, tier: "darurat" as const },
  };
  const saved = { utc: "2026-11-24T01:00:00.000Z", zone: "WIB" as const };
  const fresh = { ...item, ...urgent, offline: { savedAt: saved, late: false } };
  const late = { ...item, ticketNumber: "LA-241126-08", ...urgent, offline: { savedAt: null, late: true } };
  await renderDesk(
    <DeskQueueView
      shown={list(queue({ items: [fresh, late], total: 2 }))}
      summary={SUMMARY}
      filters={FILTERS}
      envelope={null}
    />,
    { path: "/desk" },
  );
  const [first, second] = table().getAllByRole("row").slice(1) as HTMLElement[];
  expect(within(first as HTMLElement).getByText("Dari luring")).toBeTruthy();
  expect(within(first as HTMLElement).getByText(/Disimpan di HP 24 November 2026, pukul 08\.00 WIB/)).toBeTruthy();
  expect(within(first as HTMLElement).getByText("Darurat")).toBeTruthy();
  expect(within(second as HTMLElement).getByText("Dikirim terlambat")).toBeTruthy();
  expect(within(second as HTMLElement).getByText(/Jam HP pelapor tidak bisa dipercaya/)).toBeTruthy();
  expect(within(second as HTMLElement).getByText("Darurat")).toBeTruthy();
});

test("a report with news no officer has acted on is marked in the table and the cards", async () => {
  const [item] = queue().items as [ReturnType<typeof queue>["items"][number]];
  await renderDesk(
    <DeskQueueView
      shown={list(queue({ items: [{ ...item, news: true }], total: 1 }))}
      summary={SUMMARY}
      filters={FILTERS}
      envelope={null}
    />,
    { path: "/desk" },
  );
  expect(within(screen.getByRole("table")).getByText("Kabar baru")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Kabar baru, 2 laporan" }).getAttribute("href")).toBe(
    "/desk?view=list&has=news",
  );
});

describe("the side menu", () => {
  test("names the account, links each view and status queue with its count, and marks the one in use", async () => {
    await renderDesk(
      <DeskQueueView
        shown={list(queue())}
        summary={SUMMARY}
        filters={{ ...FILTERS, status: "under_review" }}
        envelope={null}
      />,
      { path: "/desk" },
    );
    const menus = screen.getAllByRole("navigation", { name: "Laporan" });
    // One menu beside the work, one behind the phone's menu button.
    expect(menus).toHaveLength(2);
    const queues = within(menus[0] as HTMLElement);
    expect(queues.getByRole("link", { name: "Semua laporan, 9 laporan" }).getAttribute("href")).toBe("/desk?view=list");
    const current = queues.getByRole("link", { name: "Ditelaah, 2 laporan" });
    expect(current.getAttribute("aria-current")).toBe("page");
    expect(current.getAttribute("href")).toBe("/desk?view=list&status=under_review");
    expect(queues.getByRole("link", { name: "Diteruskan, 0 laporan" })).toBeTruthy();
    expect(queues.getByRole("link", { name: /^Tidak ditindaklanjuti, \d+ laporan$/ })).toBeTruthy();
    const views = within(screen.getByRole("navigation", { name: "Tampilan laporan" }));
    expect(views.getByRole("link", { name: "Daftar" }).getAttribute("aria-current")).toBe("true");
    expect(views.getByRole("link", { name: "Peta" }).getAttribute("href")).toBe("/desk?status=under_review");
    expect(screen.getAllByText("Pusdalops BNPB, Petugas Uji")).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Keluar" })).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: "Form lapor warga" })[0]?.getAttribute("href")).toBe("/");
    expect(screen.getAllByRole("link", { name: "Poster QR desa" })[0]?.getAttribute("href")).toBe("/poster");
    // The missing persons still looked for are counted as the queues are.
    const missing = screen.getAllByRole("link", { name: "Orang dicari, 3 laporan" })[0];
    expect([missing?.getAttribute("href"), missing?.textContent]).toEqual(["/desk/missing", "Orang dicari3"]);
    // BNPB sees how many devices and numbers are kept from the chat.
    const blocks = screen.getAllByRole("link", { name: "Obrolan diblokir, 2 diblokir" })[0];
    expect(blocks?.getAttribute("href")).toBe("/desk/blocks");
    expect(screen.getByText("Antrean Ditelaah")).toBeTruthy();
  });

  test("with no counts the menu still leads everywhere", async () => {
    await renderDesk(<DeskQueueView shown={list(queue())} summary={null} filters={FILTERS} envelope={null} />, {
      path: "/desk",
    });
    const queues = within(screen.getAllByRole("navigation", { name: "Laporan" })[0] as HTMLElement);
    expect(queues.getByRole("link", { name: "Semua laporan" }).getAttribute("aria-current")).toBe("page");
    expect(queues.getByRole("link", { name: "Diterima" })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Orang dicari" })[0]?.getAttribute("href")).toBe("/desk/missing");
    // An account that may not keep the blocks has no link to them.
    expect(screen.queryByRole("link", { name: /Obrolan diblokir/ })).toBeNull();
    // The hazard chips list every type when their counts are unknown.
    const chips = within(screen.getByRole("navigation", { name: "Jenis bencana" }));
    expect(chips.getAllByRole("link")).toHaveLength(11);
    // The account's name comes from the view when the counts are missing.
    expect(screen.getAllByText("Pusdalops BNPB, Petugas Uji")).toHaveLength(2);
    // A group this account has nothing in is left out.
    expect(screen.queryByRole("navigation", { name: "Kelola" })).toBeNull();
  });
});

describe("the filter bar", () => {
  test("hazard chips carry their counts and toggle; the period links; the search keeps the other filters", async () => {
    await renderDesk(
      <DeskQueueView
        shown={list(queue())}
        summary={SUMMARY}
        filters={{ ...FILTERS, hazardType: "landslide", period: "week" }}
        envelope={null}
      />,
      { path: "/desk" },
    );
    const chips = within(screen.getByRole("navigation", { name: "Jenis bencana" }));
    expect(chips.getByRole("link", { name: "Semua jenis, 9 laporan" }).getAttribute("href")).toBe(
      "/desk?view=list&period=week",
    );
    expect(chips.getByRole("link", { name: "Banjir, 7 laporan" }).getAttribute("href")).toBe(
      "/desk?view=list&hazardType=flood&period=week",
    );
    const picked = chips.getByRole("link", { name: "Tanah longsor, 2 laporan" });
    expect(picked.getAttribute("aria-current")).toBe("true");
    expect(picked.getAttribute("href")).toBe("/desk?view=list&period=week");
    // Types with no reports are left out.
    expect(chips.queryByRole("link", { name: /Gempa/ })).toBeNull();
    const period = within(screen.getByRole("navigation", { name: "Periode" }));
    expect(period.getByRole("link", { name: "7 hari" }).getAttribute("aria-current")).toBe("true");
    expect(period.getByRole("link", { name: "Semua" }).getAttribute("href")).toBe(
      "/desk?view=list&hazardType=landslide",
    );
    const hidden = [...document.querySelectorAll('form[role="search"] input[type="hidden"]')].map((input) => [
      input.getAttribute("name"),
      input.getAttribute("value"),
    ]);
    expect(hidden).toEqual([
      ["view", "list"],
      ["hazardType", "landslide"],
      ["period", "week"],
    ]);
    expect(screen.getByRole("link", { name: "Hapus saringan" }).getAttribute("href")).toBe("/desk?view=list");
  });

  test("what the reports hold: chips with counts that toggle", async () => {
    await renderDesk(
      <DeskQueueView
        shown={list(queue())}
        summary={SUMMARY}
        filters={{ ...FILTERS, has: "victims" }}
        envelope={null}
      />,
      { path: "/desk" },
    );
    const holds = within(screen.getByRole("navigation", { name: "Isi laporan" }));
    const victims = holds.getByRole("link", { name: "Ada korban, 3 laporan" });
    expect(victims.getAttribute("aria-current")).toBe("true");
    expect(victims.getAttribute("href")).toBe("/desk?view=list");
    expect(holds.getByRole("link", { name: "Ada foto, 0 laporan" }).getAttribute("href")).toBe(
      "/desk?view=list&has=photos",
    );
    const kept = [...document.querySelectorAll('form[role="search"] input[name="has"]')];
    expect(kept.map((input) => input.getAttribute("value"))).toEqual(["victims"]);
    expect(screen.getByRole("link", { name: "Hapus saringan" })).toBeTruthy();
  });

  test("what rings is opened from the alarm bar: its chip and its name are there while it is picked", async () => {
    const holds = () => within(screen.getByRole("navigation", { name: "Isi laporan" }));
    const summary = { ...SUMMARY, byHas: { ...SUMMARY.byHas, ringing: 94 } };
    const draw = (has: string) =>
      renderDesk(
        <DeskQueueView shown={list(queue())} summary={summary} filters={{ ...FILTERS, has }} envelope={null} />,
        { path: "/desk" },
      );
    const plain = await draw("");
    expect(holds().queryByRole("link", { name: /belum dibuka/ })).toBeNull();
    expect(screen.queryByText(/Antrean/)).toBeNull();
    plain.unmount();
    await draw("ringing");
    const picked = holds().getByRole("link", { name: "Mendesak, belum dibuka, 94 laporan" });
    expect(picked.getAttribute("aria-current")).toBe("true");
    expect(picked.getAttribute("href")).toBe("/desk?view=list");
    expect(screen.getByText(/Antrean Mendesak, belum dibuka/)).toBeTruthy();
  });

  test("a server of an earlier version, which has no word for what rings, leaves the list standing", async () => {
    const { "desk.has.ringing": _none, ...texts } = ALL_TEXTS;
    await renderDesk(
      <WithTexts texts={texts}>
        <DeskQueueView shown={null} summary={null} filters={{ ...FILTERS, has: "ringing" }} envelope={null} />
      </WithTexts>,
      { path: "/desk" },
    );
    const holds = within(screen.getByRole("navigation", { name: "Isi laporan" }));
    expect(holds.getAllByRole("link")).toHaveLength(5);
    expect(screen.queryByText(/ringing/)).toBeNull();
  });

  test("a hazard picked with no reports left still shows, at 0; no filters, no clear link", async () => {
    await renderDesk(
      <DeskQueueView
        shown={list(queue())}
        summary={{ ...SUMMARY, byHazard: { other: 1 } }}
        filters={{ ...FILTERS, hazardType: "drought" }}
        envelope={null}
      />,
      { path: "/desk" },
    );
    expect(screen.getByRole("link", { name: "Kekeringan, 0 laporan" })).toBeTruthy();
    // One tap tells no hazard.
    expect(screen.getByRole("link", { name: "Jenis belum diketahui, 1 laporan" })).toBeTruthy();
  });

  test("a refused search keeps its text, names the fix and draws no list", async () => {
    const refused = {
      ...envelope("request.invalidFields"),
      fields: [{ fieldId: "ticket", copyKey: "fieldError.ticketNumber.format", params: {} }],
    };
    await renderDesk(
      <DeskQueueView shown={null} summary={null} filters={{ ...FILTERS, ticket: "0800" }} envelope={refused} />,
      { path: "/desk" },
    );
    expect(
      screen.getByText("Nomor tiket ditulis seperti LA-241126-01. Periksa lagi nomornya, lalu cari."),
    ).toBeTruthy();
    const field = screen.getByLabelText("Nomor tiket") as HTMLInputElement;
    expect(field.value).toBe("0800");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(field);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByRole("link", { name: "Hapus saringan" })).toBeTruthy();
  });

  test("no filter in use leaves no clear link", async () => {
    await renderDesk(<DeskQueueView shown={list(queue())} summary={SUMMARY} filters={FILTERS} envelope={null} />, {
      path: "/desk",
    });
    expect(screen.queryByRole("link", { name: "Hapus saringan" })).toBeNull();
    expect(screen.getByText("2 laporan")).toBeTruthy();
  });
});
