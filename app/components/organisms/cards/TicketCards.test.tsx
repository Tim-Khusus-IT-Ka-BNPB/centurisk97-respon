import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Card } from "../../../../src/contract/card";
import type { DraftBody } from "../../../../src/contract/draft";
import type { ErrorEnvelope } from "../../../../src/contract/errors";
import { SAMPLE_DRAFTS } from "../../../../src/testing/samples";
import { TextContext } from "../../../lib/text";
import { draftView, never, renderDraft, text } from "../../../testing/render";
import { CardView } from "../CardView";
import { DraftContext, useDraftView } from "./CardShell";

type Sent = Extract<Card, { kind: "sent" }>;
const sent = SAMPLE_DRAFTS.sent.card as Sent;
const withCard = (card: Partial<Sent>): DraftBody => ({ ...SAMPLE_DRAFTS.sent, card: { ...sent, ...card } });
const draw = (draft: DraftBody, options: Parameters<typeof renderDraft>[2] = {}) =>
  renderDraft(<CardView card={draft.card} />, draft, options);

afterEach(() => vi.unstubAllGlobals());

const ServedCard = () => <CardView card={useDraftView().draft.card} />;

// What the server's markup autofocuses on the draft's page: the browser honours it at load, with or without script.
function autofocused(draft: DraftBody, entry = "/report/d"): (string | null)[] {
  const Stub = createRoutesStub([{ path: "/report/d", Component: ServedCard }]);
  const page = document.createElement("div");
  page.innerHTML = renderToString(
    <TextContext.Provider value={text}>
      <DraftContext.Provider value={draftView(draft)}>
        <Stub initialEntries={[entry]} />
      </DraftContext.Provider>
    </TextContext.Provider>,
  );
  return [...page.querySelectorAll("[autofocus]")].map((node) => node.textContent);
}

describe("ticket card", () => {
  test("once rated: the number, the QR of the tracking link, the first stage done, tracking and the BPBD to call", async () => {
    draw(withCard({ rating: 4 }));
    // Drawn by a way back, the card takes the focus and leaves the page where it was left.
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    const heading = await screen.findByRole("heading", { name: "Terima kasih, laporan Anda sudah kami terima" });
    expect(document.activeElement).toBe(heading);
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
    focus.mockRestore();
    // The rating given is told as kept.
    expect(screen.getByText("Nilai 4 dari 5")).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByTestId("ticket-number").textContent).toBe("LA-231126-01");
    expect(screen.getByRole("img", { name: "Kode QR lacak laporan LA-231126-01" })).toBeTruthy();
    const strip = screen.getByRole("list", { name: "Tahap penanganan" });
    expect(
      within(strip)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Diterima",
      "Dilihat, Menunggu",
      "Ditelaah, Menunggu",
      "Ditindaklanjuti, Menunggu",
      "Selesai, Menunggu",
    ]);
    expect(screen.getByRole("link", { name: "Buka laporan dan dokumennya" }).getAttribute("href")).toBe(
      "/reports/LA-231126-01",
    );
    expect(screen.getByRole("link", { name: "Lacak laporan" }).getAttribute("href")).toBe(
      "/track#t=0123456789abcdef0123456789abcdef",
    );
    // Its first version as a file, one tap each, as upstream's ticket offers.
    expect(screen.getByRole("link", { name: "Unduh PDF" }).getAttribute("href")).toBe("/reports/LA-231126-01/v1.pdf");
    expect(screen.getByRole("link", { name: "Unduh Word" }).getAttribute("href")).toBe("/reports/LA-231126-01/v1.docx");
    // The link itself, whole and to keep, under the number.
    const kept = within(screen.getByRole("region", { name: "Tautan lacak" }));
    expect(kept.getByText(/hanya tautan ini yang bisa membuka laporan Anda/)).toBeTruthy();
    expect(kept.getByTestId("tracking-link").textContent).toBe(
      "http://localhost:5173/track#t=0123456789abcdef0123456789abcdef",
    );
    expect(kept.getByRole("button", { name: "Salin tautan lacak LA-231126-01" })).toBeTruthy();
    const bpbd = within(screen.getByRole("region", { name: "Hubungi BPBD setempat" }));
    expect(bpbd.getByText("BPBD Aceh Utara")).toBeTruthy();
    expect(bpbd.getByText("0800-1111-2222")).toBeTruthy();
    expect(bpbd.getByRole("link", { name: "Telepon 0800-1111-2222" }).getAttribute("href")).toBe("tel:080011112222");
    expect(screen.getByRole("link", { name: "Buat laporan baru" }).getAttribute("href")).toBe("/report");
    expect(document.querySelector('[data-card-kind="sent"]')?.getAttribute("data-card-id")).toBe("c-3");
    // Staff see the report and its number on the desk, so contact is promised (K18); nothing
    // that is not built yet is.
    expect(screen.getByText("Petugas kami akan menghubungi Anda bila perlu keterangan tambahan.")).toBeTruthy();
    expect(screen.queryByText(/kabar|balasan|diteruskan/i)).toBeNull();
  });

  test("a file's button says it is on its way, and one that did not come is told under the two", async () => {
    let fail: () => void = () => {};
    vi.stubGlobal("fetch", () => new Promise((_, reject) => (fail = () => reject(new TypeError("offline")))));
    draw(withCard({ rating: 4 }));
    const pdf = await screen.findByRole("link", { name: "Unduh PDF" });
    fireEvent.click(pdf);
    expect(screen.getByRole("link", { name: "Memuat..." })).toBe(pdf);
    fail();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Dokumen belum bisa diunduh. Tunggu beberapa menit, lalu unduh lagi.",
    );
    expect(screen.getByRole("link", { name: "Unduh PDF" })).toBe(pdf);
  });

  test("a province's BPBD, or BNPB's 117 when the area has no number", async () => {
    const tracking = sent.tracking;
    const { unmount } = draw(
      withCard({
        rating: 4,
        tracking: { ...tracking, contact: { level: "province", name: "Aceh", phone: "0800-1100-0001" } },
      }),
    );
    expect(await screen.findByText("BPBD Provinsi Aceh")).toBeTruthy();
    unmount();
    draw(withCard({ rating: 4, tracking: { ...tracking, contact: { level: "national" } } }));
    expect(await screen.findByText("Call center BNPB 117")).toBeTruthy();
    expect(screen.getByText("Nomor BPBD daerah Anda belum tercatat.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Telepon 117" }).getAttribute("href")).toBe("tel:117");
    // Its name carries the number, so the number is not said twice.
    expect(screen.queryByText("117", { exact: true, selector: "#bpbd-contact ~ p" })).toBeNull();
  });

  test("a BPBD that takes WhatsApp has a chat beside the call, or alone where its number is for messages only", async () => {
    const contact = {
      level: "regency" as const,
      name: "Aceh Utara",
      phone: "0800-1108-0001",
      whatsapp: "0800-1108-0009",
    };
    const drawn = (one: typeof contact & { messagesOnly?: true }) =>
      draw(withCard({ rating: 4, tracking: { ...sent.tracking, contact: one } }));
    const { unmount } = drawn(contact);
    const chat = await screen.findByRole("link", { name: "WhatsApp 0800-1108-0009" });
    expect(["href", "target", "rel"].map((name) => chat.getAttribute(name))).toEqual([
      "https://wa.me/6280011080009",
      "_blank",
      "noopener noreferrer",
    ]);
    expect(screen.getByRole("link", { name: "Telepon 0800-1108-0001" }).getAttribute("href")).toBe("tel:080011080001");
    expect(screen.getByText("0800-1108-0001")).toBeTruthy();
    unmount();
    drawn({ ...contact, phone: contact.whatsapp, messagesOnly: true });
    expect(await screen.findByRole("link", { name: "WhatsApp 0800-1108-0009" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Telepon 0800-1108-0009" })).toBeNull();
    expect(screen.queryByText("0800-1108-0009")).toBeNull();
  });

  test("Salin copies the number and says so", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    draw(withCard({ rating: 4 }));
    fireEvent.click(await screen.findByRole("button", { name: "Salin nomor tiket LA-231126-01" }));
    await screen.findByText("Tersalin");
    expect(writeText).toHaveBeenCalledWith("LA-231126-01");
  });

  test("Salin tautan copies the whole tracking link and says so", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    draw(withCard({ rating: 4 }));
    fireEvent.click(await screen.findByRole("button", { name: "Salin tautan lacak LA-231126-01" }));
    await screen.findByText("Tautan tersalin");
    expect(writeText).toHaveBeenCalledWith("http://localhost:5173/track#t=0123456789abcdef0123456789abcdef");
    expect(screen.getByText("Salin")).toBeTruthy();
  });

  test.each([
    ["refuses the clipboard", { writeText: async () => Promise.reject(new Error("no")) }],
    ["has no clipboard", undefined],
  ])(
    "a browser that %s has the words marked, and Salin says copied only when its older way did",
    async (_, clipboard) => {
      vi.stubGlobal("navigator", { ...navigator, clipboard });
      const older = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
      Object.assign(document, { execCommand: older });
      draw(withCard({ rating: 4 }));
      const copy = await screen.findByRole("button", { name: "Salin nomor tiket LA-231126-01" });
      fireEvent.click(copy);
      await waitFor(() => expect(older).toHaveBeenCalledWith("copy"));
      expect(getSelection()?.toString()).toBe("LA-231126-01");
      expect(copy.textContent).toBe("Salin");
      fireEvent.click(copy);
      await waitFor(() => expect(copy.textContent).toBe("Tersalin"));
      // Said to a screen reader as well: its name is no longer that of a thing to press.
      expect(copy.getAttribute("aria-label")).toBe("Tersalin");
      Reflect.deleteProperty(document, "execCommand");
    },
  );

  test("drawn with the page, the thanks, the rating question or the ticket has the server's autofocus", () => {
    expect(autofocused(SAMPLE_DRAFTS.sent)).toEqual([expect.stringContaining("Terima kasih, Uji!")]);
    expect(autofocused(SAMPLE_DRAFTS.sent, "/report/d?rate")).toEqual(["Bagaimana pengalaman melapor Anda?"]);
    expect(autofocused(withCard({ rating: 4 }))).toEqual(["Terima kasih, laporan Anda sudah kami terima"]);
  });

  test("a report set aside shows why in place of its stages", async () => {
    const rejected = { at: { utc: "2026-11-23T04:00:00.000Z", zone: "WIB" as const }, reason: "Laporan ganda" };
    draw(withCard({ tracking: { ...sent.tracking, rejected } }));
    expect(await screen.findByText("Alasan petugas: Laporan ganda")).toBeTruthy();
    expect(screen.queryByText("Ditelaah")).toBeNull();
  });

  test("Sigap has his thumb up, and is on his radio once the report says people are hurt", async () => {
    const poses = async (draft: DraftBody) => {
      const view = draw(draft);
      await screen.findByRole("alertdialog");
      const all = [...view.container.querySelectorAll('img[src^="/sigap/"]')].map((one) => one.getAttribute("src"));
      view.unmount();
      return all;
    };
    expect(await poses(withCard({ grave: false }))).toEqual(["/sigap/jempol.webp", "/sigap/tablet.webp"]);
    expect(await poses(withCard({ grave: true }))).toEqual(["/sigap/ht.webp", "/sigap/ht.webp"]);
  });

  test("unrated: thanks by name with the number, a tap anywhere asks for the rating", async () => {
    draw(SAMPLE_DRAFTS.sent);
    const dialog = await screen.findByRole("alertdialog", { name: "Terima kasih, Uji!" });
    expect(within(dialog).getByText("LA-231126-01")).toBeTruthy();
    const next = within(dialog).getByRole("link", { name: /Ketuk di mana saja untuk lanjut/ });
    expect(next.getAttribute("href")).toBe("/report/d?rate");
    // The keyboard starts on that way on, and what lies behind is out of its reach until the thanks are done.
    await waitFor(() => expect(document.activeElement).toBe(next));
    const behind = [screen.getByTestId("ticket-number"), screen.getByText("Nomor darurat nasional")];
    expect(behind.map((one) => one.closest("[inert]") !== null)).toEqual([true, true]);
    fireEvent.click(next);
    const question = await screen.findByRole("heading", { name: "Bagaimana pengalaman melapor Anda?" });
    await waitFor(() => expect(document.activeElement).toBe(question));
  });

  test("the thanks lie over the page by the browser's own way, and Escape skips them", async () => {
    const shown = vi.fn(function (this: HTMLDialogElement) {
      // As a browser does: one drawn open already is refused.
      if (this.hasAttribute("open")) throw new DOMException("open", "InvalidStateError");
      this.setAttribute("open", "");
    });
    Object.assign(HTMLDialogElement.prototype, { showModal: shown });
    try {
      draw(SAMPLE_DRAFTS.sent);
      const dialog = await screen.findByRole("alertdialog");
      expect(shown).toHaveBeenCalledOnce();
      const pressed = new Event("cancel", { cancelable: true });
      fireEvent(dialog, pressed);
      expect(pressed.defaultPrevented).toBe(true);
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    } finally {
      Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    }
  });

  test("a rating posts the number and the choice, and a refused one says the allowed values", async () => {
    const posts: Record<string, FormDataEntryValue>[] = [];
    const action = async ({ request }: { request: Request }) => {
      posts.push(Object.fromEntries(await request.formData()));
      return never();
    };
    const { unmount } = draw(SAMPLE_DRAFTS.sent, { entry: "/report/d?rate", action });
    const choices = await screen.findAllByRole("button", { name: /^Nilai \d dari 5$/ });
    expect(choices).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "Nilai 4 dari 5" }));
    await waitFor(() => expect(posts[0]).toMatchObject({ action: "rate", ticketNumber: "LA-231126-01", rating: "4" }));
    // A second tap while it is on its way sends nothing more.
    fireEvent.click(screen.getByRole("button", { name: "Nilai 4 dari 5" }));
    expect(posts).toHaveLength(1);
    unmount();
    const refused = {
      error: { code: "request.invalidFields", copyKey: "error.request.invalidFields", params: {} },
      fields: [{ fieldId: "rating", copyKey: "fieldError.rating.range", params: {} }],
      retryAt: null,
      draft: null,
    } as ErrorEnvelope;
    draw(SAMPLE_DRAFTS.sent, { entry: "/report/d?rate", envelope: refused });
    expect(await screen.findByText(/Nilai harus angka bulat 1 sampai 5/)).toBeTruthy();
  });

  test("a rating refused for too many, lost on the way or failed says so over the page, and Lewati leads to the ticket", async () => {
    const limited = {
      error: { code: "limit.rating.hour", copyKey: "limit.rating.hour", params: { limit: 5 } },
      fields: [],
      retryAt: { utc: "2099-01-01T00:00:00.000Z", zone: "WIB" },
      draft: null,
    } as ErrorEnvelope;
    const overlay = () => screen.findByRole("alertdialog", { name: "Bagaimana pengalaman melapor Anda?" });
    const busy = draw(SAMPLE_DRAFTS.sent, { entry: "/report/d?rate", envelope: limited });
    expect(within(await overlay()).getByRole("alert").textContent).toMatch(/2099|1 Januari/);
    busy.unmount();
    const posted = { rating: ["4"] };
    const lost = draw(SAMPLE_DRAFTS.sent, { entry: "/report/d?rate", networkLost: true, posted, action: never });
    expect(within(await overlay()).getByRole("alert").textContent).toBe(
      "Nilai belum terkirim. Coba sekali lagi, atau lewati.",
    );
    const looks = () =>
      screen.getAllByRole("button", { name: /^Nilai/ }).map((one) => one.className.includes("text-hero"));
    expect(looks()).toEqual([false, false, false, true, false]);
    fireEvent.click(screen.getByRole("button", { name: /^Nilai 3/ }));
    await waitFor(() => expect(looks()).toEqual([false, false, true, false, false]));
    lost.unmount();
    const failed = {
      ...limited,
      error: { code: "request.unavailable", copyKey: "error.request.unavailable", params: {} },
      retryAt: null,
    };
    draw(SAMPLE_DRAFTS.sent, { entry: "/report/d?rate", envelope: failed as ErrorEnvelope });
    const dialog = within(await overlay());
    expect(dialog.getByRole("alert").textContent).toBe("Nilai belum terkirim. Coba sekali lagi, atau lewati.");
    const skip = dialog.getByRole("link", { name: "Lewati" });
    expect(skip.className).toContain("min-h-target-min min-w-target-min");
    fireEvent.click(skip);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    // Drawn behind the thanks, the card is read from its heading once they are gone.
    const heading = screen.getByRole("heading", { name: "Terima kasih, laporan Anda sudah kami terima" });
    expect(document.activeElement).toBe(heading);
    const number = screen.getByTestId("ticket-number");
    expect(number.textContent).toBe("LA-231126-01");
    // Whole at any size of letters: it breaks before it is cut.
    expect(number.className).toContain("wrap-anywhere");
  });
});

describe("after sending", () => {
  test("the national numbers follow the ticket under their own band, 112 first, each one a call", async () => {
    draw(withCard({ rating: 4 }));
    await screen.findByRole("region", { name: "Nomor penting" });
    const section = screen.getByRole("region", { name: "Nomor darurat nasional" });
    const calls = within(section)
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(calls).toEqual(["tel:112", "tel:117", "tel:115", "tel:119", "tel:110", "tel:113"]);
    expect(within(section).getByText("Basarnas, pencarian dan pertolongan")).toBeTruthy();
  });

  test("then the places nearest the report, a column per kind, each with its distance, a call and the way there", async () => {
    draw(withCard({ rating: 4 }));
    const section = await screen.findByRole("region", { name: "Nomor terdekat dari lokasi laporan" });
    expect(
      within(section)
        .getAllByRole("heading", { level: 4 })
        .map((heading) => heading.textContent),
    ).toEqual(["Rumah sakit terdekat", "Kantor polisi terdekat"]);
    const hospitals = within(screen.getByRole("region", { name: "Rumah sakit terdekat" }));
    expect(hospitals.getByText("RSUD Uji")).toBeTruthy();
    expect(hospitals.getByText("2,4 km")).toBeTruthy();
    expect(hospitals.getByRole("link", { name: "Telepon RSUD Uji, 080011080001" }).getAttribute("href")).toBe(
      "tel:080011080001",
    );
    const route = hospitals.getByRole("link", { name: "Rute ke RSUD Uji, buka di peta" });
    expect(route.getAttribute("href")).toBe("https://www.google.com/maps/dir/?api=1&destination=5.17,97.05");
    expect(route.getAttribute("rel")).toBe("noopener noreferrer");
    const police = within(screen.getByRole("region", { name: "Kantor polisi terdekat" }));
    expect(police.getByRole("link", { name: "Telepon Polsek Uji, 110" }).getAttribute("href")).toBe("tel:110");
    expect(within(section).getByText(/OpenStreetMap dan Overture Maps/)).toBeTruthy();
  });

  test("none near, none shown", async () => {
    draw(withCard({ rating: 4, nearest: [] }));
    await screen.findByRole("region", { name: "Nomor penting" });
    expect(screen.queryByRole("region", { name: "Nomor terdekat dari lokasi laporan" })).toBeNull();
  });
});
