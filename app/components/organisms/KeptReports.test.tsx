import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { envelope } from "../../../src/api/envelope";
import { makeText } from "../../../src/copy/text";
import { dropReport, keepReport, keptReports, type OfflineReport, postKept, sendKept } from "../../lib/offline";
import { TextContext } from "../../lib/text";
import { PAGE_TEXTS, pickTexts } from "../../lib/texts.server";
import { renderPage, text } from "../../testing/render";
import { KeptReports } from "./KeptReports";

const SENT = { ticketNumber: "LA-241126-01", trackingToken: "t", contact: { level: "national" as const } };
let count = 0;
const keep = (more: Partial<OfflineReport> = {}): string => {
  count += 1;
  const clientId = `kept-${count}`;
  keepReport({ clientId, lat: 5.1, lon: 97, accuracyM: 12, takenAtMs: Date.now() - 60_000, ...more });
  return clientId;
};
const answer = (response: () => Response | Promise<Response>) => vi.stubGlobal("fetch", vi.fn(response));
const sent = () => Response.json(SENT, { status: 201 });
const loader = vi.fn(() => null);
const draw = () => renderPage(<KeptReports />, { path: "/", loader });
const cards = () => screen.queryAllByRole("region", { name: "Laporan darurat belum terkirim" });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => vi.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(-420));
afterEach(() => {
  for (const one of keptReports()) dropReport(one.clientId);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  loader.mockClear();
});

const Drawn = () => (
  <TextContext.Provider value={text}>
    <KeptReports />
  </TextContext.Provider>
);

describe("emergency reports that wait on this phone", () => {
  test("none is drawn by the server, nor by a phone that keeps none the desk does not have", async () => {
    keep();
    const Stub = createRoutesStub([{ path: "/", Component: Drawn }]);
    expect(renderToString(<Stub initialEntries={["/"]} />)).not.toContain("Laporan darurat");
    for (const one of keptReports()) dropReport(one.clientId);
    keep({ arrived: true });
    const { container } = draw();
    await waitFor(() => expect(loader).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  test("each says when it was saved, by the phone's clock in its own zone", async () => {
    for (const [offset, told] of [
      [-420, "14.05 WIB"],
      [-480, "15.05 WITA"],
      [-540, "16.05 WIT"],
      [0, "14.05 WIB"],
    ] as const) {
      vi.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(offset);
      const id = keep({ takenAtMs: Date.UTC(2026, 10, 24, 7, 5) });
      const view = draw();
      expect(await screen.findByText(`Disimpan di ponsel ini pada 24 November 2026, ${told}.`)).toBeTruthy();
      view.unmount();
      dropReport(id);
    }
  });

  test("one made while the phone's clock was wrong tells no time", async () => {
    keep({ clockBehind: true });
    draw();
    expect(await screen.findByText("Laporan darurat belum terkirim")).toBeTruthy();
    expect(screen.queryByText(/^Disimpan di ponsel ini pada/)).toBeNull();
  });

  test("Kirim sekarang sends it, says its number in its place and reads the page again", async () => {
    keep();
    draw();
    await screen.findByText("Laporan darurat belum terkirim");
    const drawn = loader.mock.calls.length;
    answer(sent);
    press("Kirim sekarang");
    expect(screen.getByRole("button", { name: "Mengirim titik lokasi..." })).toBeTruthy();
    const told = await screen.findByText("Terkirim ke meja BNPB dengan nomor LA-241126-01.");
    expect(cards()).toEqual([]);
    // The button pressed went with its card: the line has the focus.
    await waitFor(() => expect(told.closest("[tabindex]")).toBe(document.activeElement));
    await waitFor(() => expect(loader.mock.calls.length).toBe(drawn + 1));
  });

  test("a send that does not get through says why under the button, anew at each try, and the report stays", async () => {
    keep();
    draw();
    await screen.findByText("Laporan darurat belum terkirim");
    const drawn = loader.mock.calls.length;
    answer(() => Promise.reject(new TypeError("offline")));
    press("Kirim sekarang");
    const first = await screen.findByRole("alert");
    expect(first.textContent).toMatch(/^Laporan belum terkirim karena jaringan atau layanan sedang padat/);
    const retryAt = { utc: new Date(Date.now() + 60_000).toISOString(), zone: "WIB" as const };
    answer(() => Response.json(envelope("limit.oneTap.device", { retryAt }), { status: 429 }));
    press("Kirim sekarang");
    expect(first.parentElement?.className).toBe("invisible");
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toMatch(/^Darurat sekali ketuk sudah terkirim dari ponsel ini/),
    );
    expect(screen.getByRole("alert")).not.toBe(first);
    expect(cards()).toHaveLength(1);
    expect(loader.mock.calls.length).toBe(drawn);
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    answer(() => Promise.reject(new TypeError("offline")));
    press("Kirim sekarang");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/^Tidak ada sinyal\. Laporan tersimpan/));
  });

  test("one the phone would not store says so, once, in place of when it was saved", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("refused");
    });
    keep();
    renderPage(
      <TextContext.Provider value={makeText(pickTexts(PAGE_TEXTS.home))}>
        <KeptReports />
      </TextContext.Provider>,
      { path: "/", loader },
    );
    const words = /^Laporan belum terkirim dan tidak bisa disimpan di ponsel ini/;
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.queryByText(/^Disimpan di ponsel ini/)).toBeNull();
    answer(() => Promise.reject(new TypeError("offline")));
    press("Kirim sekarang");
    expect((await screen.findByRole("alert")).textContent).toMatch(words);
    expect(screen.getAllByText(words)).toHaveLength(1);
  });

  test("one kept for over 14 days says it does not go by itself, until its reporter sends it", async () => {
    keep({ takenAtMs: Date.now() - 15 * 86_400_000 });
    const old = /^Laporan ini disimpan lebih dari 14 hari lalu, jadi tidak dikirim otomatis/;
    const view = draw();
    expect(await screen.findByText(old)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hapus laporan ini" })).toBeTruthy();
    answer(() => Promise.reject(new TypeError("offline")));
    press("Kirim sekarang");
    expect((await screen.findByRole("alert")).textContent).toMatch(/dikirim ulang otomatis selama halaman ini terbuka/);
    expect(screen.queryByText(old)).toBeNull();
    // The same on the next page it is shown on.
    view.unmount();
    draw();
    expect(await screen.findByText("Laporan darurat belum terkirim")).toBeTruthy();
    expect(screen.queryByText(old)).toBeNull();
  });

  test("one the desk turns down stays with why until it is taken off, and is not sent again", async () => {
    keep();
    const view = draw();
    await screen.findByText("Laporan darurat belum terkirim");
    const drawn = loader.mock.calls.length;
    const fields = [{ fieldId: "place", copyKey: "fieldError.emergency.outside", params: {} }];
    answer(() => Response.json(envelope("request.invalidFields", { fields }), { status: 422 }));
    press("Kirim sekarang");
    const why = await screen.findByText(/^Titik ini di luar Indonesia/);
    await waitFor(() => expect(why.closest("[tabindex]")).toBe(document.activeElement));
    expect(loader.mock.calls.length).toBe(drawn);
    // The same on whatever page is opened next, wherever it was turned down.
    view.unmount();
    draw();
    const card = within(await screen.findByRole("region", { name: "Laporan darurat belum terkirim" }));
    expect(card.getByText(/^Disimpan di ponsel ini pada/)).toBeTruthy();
    expect(card.getByText(/^Titik ini di luar Indonesia/)).toBeTruthy();
    expect(card.queryByRole("button", { name: "Kirim sekarang" })).toBeNull();
    press("Hapus laporan ini");
    press("Ya, hapus");
    expect(await screen.findByText("Laporan dihapus dari ponsel ini.")).toBeTruthy();
    expect(keptReports()).toEqual([]);
  });

  test("one turned down on a phone that stores nothing says only why", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("refused");
    });
    keep({ refused: envelope("request.refused") });
    draw();
    const card = await screen.findByRole("region", { name: "Laporan darurat belum terkirim" });
    expect(within(card).getByRole("alert").textContent).toBe(text("error.request.refused"));
    expect(card.textContent).not.toMatch(/disimpan di ponsel ini/i);
  });

  test("one the desk had already, under who this phone was before, is off the phone and told as sent", async () => {
    keep();
    draw();
    await screen.findByText("Laporan darurat belum terkirim");
    answer(() => Response.json(envelope("report.notFound"), { status: 409 }));
    press("Kirim sekarang");
    const told = await screen.findByText(/^Laporan ini sudah terkirim ke petugas/);
    expect(cards()).toEqual([]);
    expect(keptReports()).toEqual([]);
    expect(screen.queryByText(/^(?:Laporan tidak ditemukan|Terkirim ke meja BNPB)/)).toBeNull();
    await waitFor(() => expect(told.closest("[tabindex]")).toBe(document.activeElement));
  });

  test("photos the desk did not take are told with its number", async () => {
    keep({ photos: [{ jpeg: "AQ==", fix: null }] });
    renderPage(
      <TextContext.Provider value={makeText(pickTexts(PAGE_TEXTS.reports))}>
        <KeptReports />
      </TextContext.Provider>,
      { path: "/", loader },
    );
    await screen.findByText("Laporan darurat belum terkirim");
    let photos = 0;
    answer(() => (photos++ === 0 ? sent() : Response.json(envelope("request.invalidFields"), { status: 422 })));
    press("Kirim sekarang");
    const lost = await screen.findByText(/^1 foto tidak diterima/);
    expect(lost.parentElement?.textContent).toMatch(/^Terkirim ke meja BNPB dengan nomor LA-241126-01\./);
    await waitFor(() => expect(document.activeElement?.contains(lost)).toBe(true));
  });

  test("one whose number is not on this phone says so before any press, and once after one", async () => {
    keep({ sender: "sender-1" });
    draw();
    await screen.findByText("Laporan darurat belum terkirim");
    const words = text("emergency.kept.noSender");
    expect(screen.queryByText(words)).toBeNull();
    answer(() => Response.json(envelope("emergency.noSender"), { status: 404 }));
    await act(async () => void (await sendKept(postKept, vi.fn())));
    expect(screen.getByText(words)).toBeTruthy();
    expect(screen.getByText(/^Disimpan di ponsel ini pada/)).toBeTruthy();
    press("Kirim sekarang");
    expect((await screen.findByRole("alert")).textContent).toBe(words);
    expect(screen.getAllByText(words)).toHaveLength(1);
    expect(keptReports()).toHaveLength(1);
  });

  test("one that is gone though no word of it came leaves the page at a press, with nothing told as sent", async () => {
    keep();
    draw();
    await screen.findByText("Laporan darurat belum terkirim");
    const drawn = loader.mock.calls.length;
    const gone = vi.spyOn(Storage.prototype, "getItem").mockReturnValue(null);
    answer(() => Promise.reject(new Error("nothing to send")));
    press("Kirim sekarang");
    await waitFor(() => expect(screen.queryByText("Laporan darurat belum terkirim")).toBeNull());
    expect(document.getElementById("kept-told")).toBeNull();
    expect(loader.mock.calls.length).toBe(drawn);
    gone.mockRestore();
  });

  test("one that goes by itself is told in its place, and moves nobody", async () => {
    keep();
    draw();
    await screen.findByText("Laporan darurat belum terkirim");
    answer(sent);
    await act(async () => void (await sendKept(postKept, vi.fn())));
    expect(screen.getByRole("status").textContent).toBe("Terkirim ke meja BNPB dengan nomor LA-241126-01.");
    expect(cards()).toEqual([]);
    expect(document.activeElement).toBe(document.body);
  });

  test("Hapus laporan ini asks once more in its place; Tidak keeps it, Ya, hapus takes it off and says so", async () => {
    keep();
    const other = keep();
    draw();
    await waitFor(() => expect(cards()).toHaveLength(2));
    const card = within(cards()[0] as HTMLElement);
    fireEvent.click(card.getByRole("button", { name: "Hapus laporan ini" }));
    const question = card.getByText("Hapus laporan yang belum terkirim ini dari ponsel?");
    expect(document.activeElement).toBe(question);
    expect(card.getByRole("group").getAttribute("aria-labelledby")).toBe(question.id);
    press("Tidak");
    expect(document.activeElement).toBe(card.getByRole("button", { name: "Hapus laporan ini" }));
    expect(keptReports()).toHaveLength(2);
    fireEvent.click(card.getByRole("button", { name: "Hapus laporan ini" }));
    press("Ya, hapus");
    const told = await screen.findByText("Laporan dihapus dari ponsel ini.");
    expect(told.closest('[role="status"]')).toBeTruthy();
    expect(keptReports().map((one) => one.clientId)).toEqual([other]);
    expect(cards()).toHaveLength(1);
    await waitFor(() => expect(told.closest("[tabindex]")).toBe(document.activeElement));
  });

  test("one on its way is not taken off before the desk's answer, which is what is told", async () => {
    keep();
    draw();
    await screen.findByText("Laporan darurat belum terkirim");
    const drawn = loader.mock.calls.length;
    let arrive: (response: Response) => void = () => undefined;
    answer(() => new Promise<Response>((resolve) => (arrive = resolve)));
    press("Kirim sekarang");
    press("Hapus laporan ini");
    press("Ya, hapus");
    expect(screen.getByRole("button", { name: "Tunggu sebentar..." })).toBeTruthy();
    expect(cards()).toHaveLength(1);
    await act(async () => arrive(sent()));
    expect(await screen.findByText("Terkirim ke meja BNPB dengan nomor LA-241126-01.")).toBeTruthy();
    expect(await screen.findByText(text("emergency.kept.alreadySent"))).toBeTruthy();
    // The press of the first button ends here too.
    await waitFor(() => expect(loader.mock.calls.length).toBe(drawn + 1));
    expect(screen.queryByText("Laporan dihapus dari ponsel ini.")).toBeNull();
  });
});
