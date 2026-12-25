import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useActionData } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { makeText } from "../../../src/copy/text";
import { SAMPLE_ME } from "../../../src/testing/samples";
import { keepReport } from "../../lib/offline";
import { TextContext } from "../../lib/text";
import { PAGE_TEXTS, pickTexts } from "../../lib/texts.server";
import { renderPage } from "../../testing/render";
import { ReportsScreen } from "./ReportsScreen";

// Whether the page is the worker's kept copy is app/lib/kept.ts's to say (tested there).
let kept = false;
vi.mock("../../lib/kept", () => ({ useKept: () => kept }));

const profile = SAMPLE_ME.knownReporters[0] as (typeof SAMPLE_ME.knownReporters)[number];
const draft = { ...(profile.openDraft as NonNullable<typeof profile.openDraft>), hazardType: "flood" as const };
const SAVED = { utc: "2026-12-05T03:00:00.000Z", zone: "WIB" as const };
const MISSING = [
  { id: "m1", name: "Uji Hilang", status: "open" as const, villageName: "Uji", createdAt: "2026-11-26T03:00:00.000Z" },
  { id: "m2", name: null, status: "closed" as const, villageName: "Dua", createdAt: "2026-11-20T03:00:00.000Z" },
];

type Props = Parameters<typeof ReportsScreen>[0];
const draw = (props: Partial<Props> = {}) =>
  renderPage(<ReportsScreen me={SAMPLE_ME} missing={[]} savedAt={SAVED} pasted={null} {...props} />, {
    path: "/reports",
  });

afterEach(() => vi.restoreAllMocks());

// The page as its route draws it: the action's answer is the pasted text.
function Wired() {
  const answered = useActionData() as { pasted: string } | undefined;
  return <ReportsScreen me={SAMPLE_ME} missing={[]} savedAt={SAVED} pasted={answered ?? null} />;
}

describe("Laporan saya", () => {
  test("lists both kinds newest first: a disaster report opens its page, a missing person is no link", async () => {
    const reports = [
      ...SAMPLE_ME.reports,
      {
        ...(SAMPLE_ME.reports[0] as (typeof SAMPLE_ME.reports)[number]),
        ticketNumber: "LA-231126-02",
        status: "closed" as const,
        unread: 0,
      },
    ];
    draw({ me: { ...SAMPLE_ME, reports }, missing: MISSING });
    await screen.findByText("Uji Hilang");
    const list = document.querySelector("ol") as HTMLElement;
    const rows = within(list).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent?.includes("Uji Hilang") ?? false)[0]).toBe(true);
    const first = within(list).getByRole("link", { name: /LA-231126-01/ });
    expect(first.getAttribute("href")).toBe("/reports/LA-231126-01");
    expect(first.textContent).toContain("Bencana");
    expect(first.textContent).toContain("Banjir");
    expect(first.textContent).toContain("Laporan diterima");
    expect(first.textContent).toContain("2 kabar baru");
    expect(within(list).getByRole("link", { name: /LA-231126-02/ }).textContent).toContain("Selesai ditangani");
    // A missing person report has no page of its own: a row, marked as one, with its place and status.
    const sought = rows.find((row) => row.textContent?.includes("Uji Hilang")) as HTMLElement;
    expect(within(sought).queryByRole("link")).toBeNull();
    expect(sought.textContent).toContain("Orang hilang");
    expect(sought.textContent).toContain("Dicari");
    expect(sought.textContent).toContain("26 November 2026, 10.00 WIB");
    expect(screen.getByText("Nama sudah dihapus")).toBeTruthy();
    expect(screen.queryByText("Perangkat ini belum punya laporan")).toBeNull();
  });

  test("a report set aside as no disaster report says so in place of its stage", async () => {
    draw({ me: { ...SAMPLE_ME, reports: SAMPLE_ME.reports.map((report) => ({ ...report, waiting: true })) } });
    expect(await screen.findByText("Belum terbaca sebagai laporan")).toBeTruthy();
  });

  test("the offer to resume and the numbers kept moved here, each removal asked on the report page", async () => {
    draw({
      me: {
        ...SAMPLE_ME,
        knownReporters: [
          { ...profile, openDraft: draft },
          { ...profile, profileId: "p-2", openDraft: null },
        ],
      },
    });
    // One offer, for the one number with a draft left.
    expect(await screen.findAllByRole("heading", { name: "Ada laporan yang belum selesai" })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Buat laporan baru" }).getAttribute("href")).toBe(
      `/report?discard=${profile.profileId}`,
    );
    const known = within(screen.getByRole("region", { name: "Nomor yang pernah dipakai di perangkat ini." }));
    const remove = known.getAllByRole("button", { name: "Hapus dari perangkat ini" })[0] as HTMLElement;
    expect(remove.closest("form")?.getAttribute("action")).toBe("/report");
    expect(remove.getAttribute("value")).toBe("removeProfileAsk");
  });

  test("on a phone two people use, each report left open names whose it is; on one person's it does not", async () => {
    const other = { ...profile, profileId: "p-2", name: "Uji Dua", maskedNumber: "0800****0002" };
    const openDraft = { ...draft, draftId: "d-2" };
    const knownReporters = [
      { ...profile, openDraft: draft },
      { ...other, openDraft },
    ];
    const view = draw({ me: { ...SAMPLE_ME, knownReporters } });
    for (const { name, maskedNumber, openDraft: left } of knownReporters) {
      const card = within(await screen.findByRole("region", { name: new RegExp(`belum selesai ${name}`) }));
      expect(card.getByText(maskedNumber)).toBeTruthy();
      expect(card.getByRole("link", { name: "Lanjutkan laporan" }).getAttribute("href")).toBe(
        `/report/${left.draftId}`,
      );
    }
    view.unmount();
    draw({ me: { ...SAMPLE_ME, knownReporters: [{ ...profile, openDraft: draft }] } });
    const only = within(await screen.findByRole("region", { name: "Ada laporan yang belum selesai" }));
    expect(only.queryByText(profile.name)).toBeNull();
  });

  test("news not sent yet is offered as news", async () => {
    const open = { ...draft, followUpOf: "LA-231126-01" };
    draw({ me: { ...SAMPLE_ME, knownReporters: [{ ...profile, openDraft: open }] } });
    expect(await screen.findByRole("heading", { name: "Kabar belum dikirim" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lanjutkan kabar" }).getAttribute("href")).toBe(`/report/${open.draftId}`);
  });

  test("a device that sent nothing is told so, offered the report, and how another device's opens", async () => {
    draw({ me: { ...SAMPLE_ME, reports: [], knownReporters: [] }, missing: [] });
    expect(await screen.findByRole("heading", { name: "Perangkat ini belum punya laporan" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lapor bencana" }).getAttribute("href")).toBe("/report");
    expect(screen.queryByRole("region", { name: "Nomor yang pernah dipakai di perangkat ini." })).toBeNull();
  });

  test("a service that did not answer is said to have failed, and the link field still works", async () => {
    for (const [me, missing] of [
      [null, []],
      [SAMPLE_ME, null],
    ] as const) {
      const view = draw({ me, missing });
      expect(await screen.findByText("Daftar laporan belum bisa dimuat")).toBeTruthy();
      expect(screen.getByRole("link", { name: "Muat ulang daftar" }).getAttribute("href")).toBe("/reports");
      expect(screen.queryByText("Perangkat ini belum punya laporan")).toBeNull();
      expect(screen.getByRole("textbox", { name: "Tautan lacak laporan" })).toBeTruthy();
      view.unmount();
    }
  });

  test("a pasted text that is no tracking link is named, with the fix, focus on the field", async () => {
    draw({ pasted: { pasted: "LA-231126-01" } });
    const field = await screen.findByRole("textbox", { name: "Tautan lacak laporan" });
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect((field as HTMLInputElement).value).toBe("LA-231126-01");
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute("aria-describedby")).toContain("link-error");
    expect(screen.getByText(/Nomor tiket saja tidak bisa membuka laporan/)).toBeTruthy();
  });

  test("with script, each refused try brings the focus back to the field", async () => {
    renderPage(<Wired />, { path: "/reports", action: () => ({ pasted: "LA-231126-01" }) });
    const button = await screen.findByRole("button", { name: "Buka laporan" });
    button.focus();
    fireEvent.click(button);
    const field = await screen.findByRole("textbox", { name: "Tautan lacak laporan" });
    await waitFor(() => expect(document.activeElement).toBe(field));
    button.focus();
    fireEvent.click(button);
    await waitFor(() => expect(document.activeElement).toBe(field));
  });

  test("an emergency report this phone could not send is over them all, with only the words the page is given", async () => {
    keepReport({ clientId: "kept-reports", lat: 5.1, lon: 97, accuracyM: 12, takenAtMs: Date.now() });
    renderPage(
      <TextContext.Provider value={makeText(pickTexts(PAGE_TEXTS.reports))}>
        <ReportsScreen me={SAMPLE_ME} missing={[]} savedAt={SAVED} pasted={null} />
      </TextContext.Provider>,
      { path: "/reports" },
    );
    const card = await screen.findByRole("region", { name: "Laporan darurat belum terkirim" });
    const list = document.querySelector("ol") as HTMLElement;
    expect(card.compareDocumentPosition(list)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.click(within(card).getByRole("button", { name: "Hapus laporan ini" }));
    fireEvent.click(within(card).getByRole("button", { name: "Ya, hapus" }));
    expect(await screen.findByText("Laporan dihapus dari ponsel ini.")).toBeTruthy();
  });

  test("a copy the service worker answered from its kept copy says when it was kept", async () => {
    kept = true;
    draw();
    expect(
      await screen.findByText(
        "Disimpan di perangkat ini pada 5 Desember 2026, 10.00 WIB. Isinya mungkin sudah berubah.",
      ),
    ).toBeTruthy();
    kept = false;
  });
});
