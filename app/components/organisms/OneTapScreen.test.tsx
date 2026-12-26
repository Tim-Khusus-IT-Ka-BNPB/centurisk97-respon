import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { envelope } from "../../../src/api/envelope";
import { makeText } from "../../../src/copy/text";
import type { PositionResult } from "../../lib/device";
import { TextContext } from "../../lib/text";
import { PAGE_TEXTS, pickTexts } from "../../lib/texts.server";
import { renderPage, text } from "../../testing/render";

const device = vi.hoisted(() => ({
  read: null as unknown,
  recent: true,
  prepared: null as Uint8Array | null,
  fix: null as unknown,
}));
vi.mock("../../lib/device", () => ({
  readPosition: () => device.read,
  isRecentFile: () => device.recent,
  preparePhoto: async () => device.prepared,
  photoFix: async () => device.fix,
}));

import { OneTapScreen } from "./OneTapScreen";

const START = {
  name: "Uji Satu",
  maskedNumber: "0800****0001",
  sender: "sender-1",
  contact: { level: "national" as const },
};
const SENT = {
  ticketNumber: "LA-241126-01",
  trackingToken: "0123456789abcdef0123456789abcdef",
  contact: { level: "regency" as const, name: "Aceh Utara", phone: "0800-1108-0001" },
};
const READ: PositionResult = { kind: "read", position: { lat: 5.1, lon: 97, accuracy: 12, readAt: 1 } };
// Kept a minute ago, by the phone's clock.
const SAVED_AT = Date.now() - 60_000;
const calls: { url: string; body: unknown }[] = [];
const answer = (response: () => Response) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const body = init.body instanceof FormData ? Object.fromEntries(init.body) : JSON.parse(String(init.body));
      calls.push({ url, body });
      return response();
    }),
  );
const draw = (entry = "/emergency", start: Parameters<typeof OneTapScreen>[0]["start"] = START) =>
  renderPage(<OneTapScreen start={start} />, { path: "/emergency", entry });
// What the page says of its own report; the others that wait here have their cards below.
const point = () => within(document.querySelector('[aria-labelledby="point"]') as HTMLElement);
const statuses = () =>
  [...document.querySelectorAll('[aria-labelledby="point"] [role="status"]')].map((box) => box.textContent);
const phones = () =>
  screen
    .getAllByRole("link")
    .map((link) => link.getAttribute("href"))
    .filter((href) => href?.startsWith("tel:"));

beforeEach(() => {
  calls.length = 0;
  device.read = Promise.resolve(READ);
  device.recent = true;
  device.prepared = Uint8Array.of(0xff, 0xd8, 1);
  device.fix = { lat: 5.1, lon: 97, accuracy: 9, readAt: 5 };
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("one tap", () => {
  test("shows who to call before the phone is read, then sends its point once", async () => {
    let found: (result: PositionResult) => void = () => {};
    device.read = new Promise<PositionResult>((resolve) => (found = resolve));
    answer(() => Response.json(SENT, { status: 201 }));
    draw("/emergency?ketuk=1", { ...START, contact: SENT.contact });
    expect(await screen.findByText(/Membaca lokasi ponsel/)).toBeTruthy();
    expect(phones()).toEqual(["tel:112", "tel:117", "tel:080011080001"]);
    expect(calls).toEqual([]);
    await act(async () => found(READ));
    expect(await screen.findByText("Terkirim ke meja BNPB dengan nomor LA-241126-01.")).toBeTruthy();
    expect(calls).toEqual([
      {
        url: "/api/emergencies",
        // Sent at once, it carries its id but no phone time: it is no kept report.
        body: { lat: 5.1, lon: 97, accuracyM: 12, sender: "sender-1", clientId: expect.any(String) },
      },
    ]);
    expect(screen.getByRole("link", { name: "Lihat dan lengkapi laporan" }).getAttribute("href")).toBe(
      `/reports/${SENT.ticketNumber}#own-follow-up`,
    );
  });

  test("opened with no tap sends nothing until its button is pressed; the place then names its BPBD", async () => {
    answer(() => Response.json(SENT, { status: 201 }));
    draw();
    // Nothing on the page says sent before it is, and the line that says it will be goes once it is.
    expect(await screen.findByText(/Akan dikirim atas nama Uji Satu, 0800\*\*\*\*0001/)).toBeTruthy();
    expect(screen.queryByText(/^Terkirim/)).toBeNull();
    expect(screen.getByText(/Nomor BPBD setempat muncul/)).toBeTruthy();
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Kirim titik lokasi sekarang" }));
    expect(await screen.findByRole("link", { name: /BPBD Aceh Utara/ })).toBeTruthy();
    expect(screen.queryByText(/Akan dikirim/)).toBeNull();
    expect(calls).toHaveLength(1);
  });

  test("a place with no BPBD's number recorded says so once the point is sent, and promises none any more", async () => {
    answer(() => Response.json({ ...SENT, contact: { level: "national" } }, { status: 201 }));
    draw("/emergency?ketuk=1");
    expect(await screen.findByText("Nomor BPBD daerah Anda belum tercatat.")).toBeTruthy();
    expect(screen.queryByText(/Nomor BPBD setempat muncul/)).toBeNull();
    expect(phones()).toEqual(["tel:112", "tel:117"]);
  });

  test("says it is sending while the point is on its way", async () => {
    let finish: (response: Response) => void = () => {};
    vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => (finish = resolve)));
    draw("/emergency?ketuk=1");
    expect(await screen.findByText("Mengirim titik lokasi...")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tunggu sebentar..." })).toBeTruthy();
    // A page closed now loses nothing: the next one sends it.
    expect(JSON.parse(localStorage.getItem("respon-offline-reports") as string)).toHaveLength(1);
    await act(async () => finish(Response.json(SENT, { status: 201 })));
    expect(await screen.findByText(/Terkirim ke meja BNPB/)).toBeTruthy();
    expect(localStorage.getItem("respon-offline-reports")).toBeNull();
  });

  test.each([
    ["denied", /Izin lokasi ditolak/],
    ["unavailable", /Lokasi belum terbaca/],
    ["unsupported", /Peramban ini tidak bisa membaca lokasi/],
  ] as const)("a position %s is told with the other way to report, and nothing is sent", async (kind, words) => {
    device.read = Promise.resolve({ kind });
    answer(() => Response.json(SENT));
    draw("/emergency?ketuk=1");
    expect(await screen.findByText(words)).toBeTruthy();
    expect(calls).toEqual([]);
    expect(screen.getByRole("button", { name: "Coba lagi" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lapor darurat dengan keterangan" }).getAttribute("href")).toBe(
      "/report?emergency=1",
    );
  });

  test("a tap too soon names when it opens again; a place refused names its fix", async () => {
    answer(() =>
      Response.json(
        {
          ...envelope("limit.oneTap.device", { params: { limit: 1 } }),
          retryAt: { utc: "2099-01-01T00:00:00.000Z", zone: "WIB" },
        },
        { status: 429 },
      ),
    );
    const view = draw("/emergency?ketuk=1");
    // Told once, at once: a phone that is not looked at says too that nothing went.
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /sudah terkirim dari ponsel ini. Bisa dikirim lagi mulai/,
    );
    view.unmount();
    answer(() =>
      Response.json(
        {
          ...envelope("request.invalidFields"),
          fields: [{ fieldId: "place", copyKey: "fieldError.emergency.outside", params: {} }],
        },
        { status: 422 },
      ),
    );
    draw("/emergency?ketuk=1");
    expect((await screen.findByRole("alert")).textContent).toMatch(/Titik ini di luar Indonesia/);
  });

  test("with no script it shows who to call and the other way to report", () => {
    const Stub = createRoutesStub([{ path: "/", Component: Served }]);
    const page = document.createElement("div");
    page.innerHTML = renderToString(<Stub />);
    expect(page.querySelector("button")).toBeNull();
    expect(page.textContent).toContain("Mengirim titik lokasi perlu JavaScript.");
    expect(page.querySelectorAll('a[href^="tel:"]')).toHaveLength(2);
  });
});

function Served() {
  return (
    <TextContext.Provider value={text}>
      <OneTapScreen start={START} />
    </TextContext.Provider>
  );
}

const moved = vi.fn();
Element.prototype.scrollIntoView = function (this: Element, options) {
  moved(this.id, options);
};
afterEach(() => moved.mockClear());

const WAITING = /^Laporan belum terkirim karena jaringan atau layanan sedang padat/;

describe("with no signal", () => {
  test("the point is kept on the phone with what it tells, and goes when signal returns", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    answer(() => Response.json(SENT, { status: 201 }));
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "Kirim titik lokasi sekarang" }));
    // What may be told with it pushes the pressed button down, so the focus goes to the line that says it is kept,
    // which no box tells a second time; what is told next leaves it be.
    const line = await screen.findByText(/^Tidak ada sinyal\. Laporan tersimpan di ponsel ini/);
    expect(document.activeElement).toBe(line);
    expect(statuses()).toEqual(["", ""]);
    expect(calls).toEqual([]);
    screen.getByLabelText("Kejadian apa? Boleh dilewati").focus();
    fireEvent.change(screen.getByLabelText("Kejadian apa? Boleh dilewati"), { target: { value: "flood" } });
    expect(document.activeElement).toBe(screen.getByLabelText("Kejadian apa? Boleh dilewati"));
    fireEvent.click(screen.getByLabelText("Ya, ada"));
    fireEvent.change(screen.getByLabelText("Kejadian apa? Boleh dilewati"), { target: { value: "" } });
    const kept = JSON.parse(localStorage.getItem("respon-offline-reports") as string);
    expect(kept).toEqual([expect.objectContaining({ lat: 5.1, lon: 97, accuracyM: 12, victims: "yes" })]);
    expect(kept[0].hazardType).toBeUndefined();
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    await act(async () => {
      dispatchEvent(new Event("online"));
    });
    expect(await screen.findByText("Terkirim ke meja BNPB dengan nomor LA-241126-01.")).toBeTruthy();
    expect(calls[0]?.body).toMatchObject({ clientId: kept[0].clientId, victims: "yes" });
    expect(localStorage.getItem("respon-offline-reports")).toBeNull();
  });

  test("a phone that stores nothing is told so, never that the report is saved, and it goes from the open page", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("refused");
    });
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    answer(() => {
      throw new TypeError("no signal");
    });
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "Kirim titik lokasi sekarang" }));
    const words = /^Laporan belum terkirim dan tidak bisa disimpan di ponsel ini\. Biarkan halaman ini terbuka/;
    expect(await screen.findByText(words)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Kirim sekarang" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(words);
    expect(screen.queryByText(/tersimpan di ponsel ini/)).toBeNull();
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    answer(() => Response.json(SENT, { status: 201 }));
    await act(async () => void dispatchEvent(new Event("online")));
    expect(await screen.findByText("Terkirim ke meja BNPB dengan nomor LA-241126-01.")).toBeTruthy();
  });

  test("a send the network does not carry is kept; Kirim sekarang tries again", async () => {
    answer(() => {
      throw new TypeError("offline");
    });
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "Kirim titik lokasi sekarang" }));
    expect(await screen.findByText(WAITING)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    // Every press says that it sends, however soon it fails, and then beside the button that it did not go.
    let told: HTMLElement | null = null;
    for (const _press of [1, 2]) {
      const sent = calls.length;
      const button = screen.getByRole("button", { name: "Kirim sekarang" });
      button.focus();
      fireEvent.click(button);
      expect(button.textContent).toBe("Mengirim titik lokasi...");
      // The words of the try before are off while this one goes, their room kept under the button.
      if (told) expect(told.parentElement?.className).toBe("invisible");
      fireEvent.click(button);
      // Its box holds nothing else: the words of the report are not read with it once more.
      expect(statuses()[0]).toBe("Mengirim titik lokasi...");
      await waitFor(() => expect(button.textContent).toBe("Kirim sekarang"));
      expect(calls.length).toBe(sent + 1);
      expect(statuses()).toEqual(["", ""]);
      const alert = screen.getByRole("alert");
      expect(alert.textContent).toMatch(WAITING);
      expect(alert.parentElement?.nextElementSibling).toBe(button);
      // What failed pushes the button down: it comes back into sight with the words.
      await waitFor(() => expect(moved).toHaveBeenLastCalledWith("send-point", { block: "nearest" }));
      // Said anew each time, for one who hears the page, and once on it.
      expect(alert).not.toBe(told);
      expect(screen.getAllByText(WAITING)).toHaveLength(1);
      told = alert;
    }
    answer(() => Response.json(SENT, { status: 201 }));
    fireEvent.click(screen.getByRole("button", { name: "Kirim sekarang" }));
    const done = await screen.findByText("Terkirim ke meja BNPB dengan nomor LA-241126-01.");
    // The button is gone with it: focus goes to the line that says so, which no box tells a second time.
    expect(document.activeElement).toBe(done);
    expect(done.closest('[role="status"]')).toBeNull();
    expect(statuses()).toEqual(["", ""]);
  });

  test("a kept one the phone's own limit makes wait says that limit, never a busy network", async () => {
    answer(() => {
      throw new TypeError("offline");
    });
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "Kirim titik lokasi sekarang" }));
    await screen.findByText(WAITING);
    const retryAt = { utc: new Date(Date.now() + 60_000).toISOString(), zone: "WIB" as const };
    answer(() => Response.json(envelope("limit.oneTap.device", { retryAt }), { status: 429 }));
    fireEvent.click(screen.getByRole("button", { name: "Kirim sekarang" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /^Darurat sekali ketuk sudah terkirim dari ponsel ini/,
    );
    expect(screen.queryByText(WAITING)).toBeNull();
  });

  test("the same when it goes by itself as the signal comes back", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "Kirim titik lokasi sekarang" }));
    await screen.findByText(/^Tidak ada sinyal/);
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    const retryAt = { utc: new Date(Date.now() + 60_000).toISOString(), zone: "WIB" as const };
    answer(() => Response.json(envelope("limit.oneTap.device", { retryAt }), { status: 429 }));
    await act(async () => void dispatchEvent(new Event("online")));
    const told = screen.getByText(/^Darurat sekali ketuk sudah terkirim dari ponsel ini/);
    // Its words changed where the focus is, so they are read out as they do.
    expect(document.activeElement).toBe(told);
    expect([told.getAttribute("aria-live"), statuses()]).toEqual(["polite", ["", ""]]);
    expect(screen.queryByText(WAITING)).toBeNull();
  });

  test.each([
    ["the service fails", 503, "request.unavailable"],
    ["a crowd on its network used up", 429, "limit.address.oneTap"],
  ] as const)("a send %s is kept too, never told as refused, and goes again by itself", async (_why, status, code) => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    answer(() => Response.json(envelope(code, { params: { limit: 300 } }), { status }));
    draw();
    fireEvent.click(await vi.waitFor(() => screen.getByRole("button", { name: "Kirim titik lokasi sekarang" })));
    await vi.waitFor(() => screen.getByText(WAITING));
    expect(JSON.parse(localStorage.getItem("respon-offline-reports") as string)).toHaveLength(1);
    answer(() => Response.json(SENT, { status: 201 }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
    expect(screen.getByText("Terkirim ke meja BNPB dengan nomor LA-241126-01.")).toBeTruthy();
    expect(new Set(calls.map((one) => (one.body as { clientId: string }).clientId)).size).toBe(1);
    expect(localStorage.getItem("respon-offline-reports")).toBeNull();
  });

  test("a kept report the desk turns down says why, and no longer that it waits", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "Kirim titik lokasi sekarang" }));
    await screen.findByText(/^Tidak ada sinyal/);
    // Another report kept before it is turned down first: that says nothing of this one.
    const [own] = JSON.parse(localStorage.getItem("respon-offline-reports") as string);
    localStorage.setItem("respon-offline-reports", JSON.stringify([{ ...own, clientId: "older" }, own]));
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    const outside = {
      ...envelope("request.invalidFields"),
      fields: [{ fieldId: "place", copyKey: "fieldError.emergency.outside", params: {} }],
    };
    let signal = false;
    answer(() => {
      if (calls.length > 1 && !signal) throw new TypeError("offline");
      return Response.json(outside, { status: 422 });
    });
    await act(async () => void dispatchEvent(new Event("online")));
    expect(screen.getByText(WAITING)).toBeTruthy();
    signal = true;
    await act(async () => void dispatchEvent(new Event("online")));
    expect(point().getByText(/Titik ini di luar Indonesia/)).toBeTruthy();
    expect(screen.queryByText(WAITING)).toBeNull();
    // Both stay with why: a new press leaves this one to a card of its own, as the other has.
    const cards = () => screen.getAllByRole("region", { name: "Laporan darurat belum terkirim" });
    expect(cards()).toHaveLength(1);
    fireEvent.click(point().getByRole("button", { name: "Hapus laporan ini" }));
    fireEvent.click(point().getByRole("button", { name: "Tidak" }));
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    fireEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
    await screen.findByText(/^Tidak ada sinyal/);
    expect(cards()).toHaveLength(2);
    for (const card of cards()) expect(within(card).getByText(/Titik ini di luar Indonesia/)).toBeTruthy();
  });

  test("one the desk had already is told as sent below, and the page is ready for the point now", async () => {
    const kept = { clientId: "had", lat: 5, lon: 97, accuracyM: 9, takenAtMs: SAVED_AT };
    localStorage.setItem("respon-offline-reports", JSON.stringify([kept]));
    answer(() => {
      throw new TypeError("no signal");
    });
    draw();
    const button = await screen.findByRole("button", { name: "Kirim sekarang" });
    answer(() => Response.json(envelope("report.notFound"), { status: 409 }));
    fireEvent.click(button);
    expect(await screen.findByText(/^Laporan ini sudah terkirim ke petugas/)).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Kirim titik lokasi sekarang" })).toBeTruthy();
    expect(screen.queryByText("Laporan darurat belum terkirim")).toBeNull();
    expect(localStorage.getItem("respon-offline-reports")).toBeNull();
  });

  test("one turned down is taken off the page that says why, and one from before is a card, not what the page tells", async () => {
    const refused = {
      ...envelope("request.invalidFields"),
      fields: [{ fieldId: "place", copyKey: "fieldError.emergency.outside", params: {} }],
    };
    const own = { clientId: "turned-down", lat: 5, lon: 97, accuracyM: 9, takenAtMs: SAVED_AT };
    localStorage.setItem("respon-offline-reports", JSON.stringify([own]));
    answer(() => Response.json(refused, { status: 422 }));
    const view = draw();
    await waitFor(() => expect(point().queryByText(/Titik ini di luar Indonesia/)).toBeTruthy());
    view.unmount();
    draw();
    const card = within(await screen.findByRole("region", { name: "Laporan darurat belum terkirim" }));
    expect(card.getByText(/Titik ini di luar Indonesia/)).toBeTruthy();
    expect(point().getByRole("button", { name: "Kirim titik lokasi sekarang" })).toBeTruthy();
    expect(calls).toHaveLength(1);
    fireEvent.click(card.getByRole("button", { name: "Hapus laporan ini" }));
    fireEvent.click(card.getByRole("button", { name: "Ya, hapus" }));
    expect(await screen.findByText("Laporan dihapus dari ponsel ini.")).toBeTruthy();
    expect(localStorage.getItem("respon-offline-reports")).toBeNull();
  });

  test("the point is told as sent as soon as it is in, its photos still going; one kept before never answers for a new press", async () => {
    const kept = (clientId: string, extra = {}) => ({
      clientId,
      lat: 5,
      lon: 97,
      accuracyM: 9,
      takenAtMs: SAVED_AT,
      ...extra,
    });
    localStorage.setItem(
      "respon-offline-reports",
      JSON.stringify([kept("a", { photos: [{ jpeg: "AQ==", fix: null }] })]),
    );
    let photo: (response: Response) => void = () => {};
    vi.stubGlobal("fetch", async (url: string) =>
      url.endsWith("/photos")
        ? new Promise<Response>((resolve) => {
            photo = resolve;
          })
        : Response.json(SENT, { status: 201 }),
    );
    const { unmount } = draw();
    expect(await screen.findByText("Terkirim ke meja BNPB dengan nomor LA-241126-01.")).toBeTruthy();
    expect(screen.getByText("Mengirim foto...")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => photo(Response.json({ photos: 1 }, { status: 201 })));
    expect(screen.queryByText("Mengirim foto...")).toBeNull();
    expect(screen.getByText("Terkirim ke meja BNPB dengan nomor LA-241126-01.")).toBeTruthy();
    unmount();

    // A new press is being sent when an older kept report arrives, and is then turned down.
    localStorage.setItem("respon-offline-reports", JSON.stringify([kept("older")]));
    let older: (response: Response) => void = () => {};
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) =>
      JSON.parse(String(init.body)).clientId === "older"
        ? new Promise<Response>((resolve) => {
            older = resolve;
          })
        : Response.json(envelope("request.refused"), { status: 409 }),
    );
    // The press was on the home: here the older one is what the button would send.
    draw("/emergency?ketuk=1");
    await screen.findByRole("button", { name: "Coba lagi" });
    await act(async () => older(Response.json(SENT, { status: 201 })));
    expect(point().queryByText(/^Terkirim ke meja BNPB/)).toBeNull();
    expect(screen.getByRole("button", { name: "Coba lagi" })).toBeTruthy();
    // It is told below, as the others are.
    expect(screen.getByText(/^Terkirim ke meja BNPB/)).toBeTruthy();
  });

  test("one kept before the page was left is told again on coming back, and Kirim sekarang sends it", async () => {
    const own = {
      clientId: "00000000-0000-4000-8000-000000000001",
      lat: 5,
      lon: 97,
      accuracyM: 9,
      takenAtMs: SAVED_AT,
    };
    localStorage.setItem("respon-offline-reports", JSON.stringify([own]));
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    answer(() => {
      throw new TypeError("no signal");
    });
    draw();
    // No press on this page made it: the page keeps its focus, and the box beside the button says it.
    const told = await screen.findByText(/^Tidak ada sinyal\. Laporan tersimpan di ponsel ini/);
    expect(document.activeElement).toBe(document.body);
    expect(statuses()).toEqual(["", told.textContent]);
    expect(screen.queryByRole("button", { name: "Kirim titik lokasi sekarang" })).toBeNull();
    answer(() => Response.json(SENT, { status: 201 }));
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    fireEvent.click(screen.getByRole("button", { name: "Kirim sekarang" }));
    expect(await screen.findByText("Terkirim ke meja BNPB dengan nomor LA-241126-01.")).toBeTruthy();
    expect(calls.at(-1)?.body).toMatchObject({ clientId: own.clientId });
  });

  test("one made over 2 hours ago has its card with its date below, and never takes the button of an emergency now", async () => {
    const older = { lat: 5, lon: 97, accuracyM: 9 };
    const at = (hours: number) => Date.now() - hours * 3_600_000;
    const kept = [
      { ...older, clientId: "goes", takenAtMs: at(26) },
      { ...older, clientId: "waits", takenAtMs: at(3) },
    ];
    localStorage.setItem("respon-offline-reports", JSON.stringify(kept));
    answer(() =>
      JSON.stringify(calls.at(-1)?.body).includes("waits")
        ? Response.json(envelope("limit.oneTap.device"), { status: 429 })
        : Response.json(SENT, { status: 201 }),
    );
    renderPage(
      <TextContext.Provider value={makeText(pickTexts(PAGE_TEXTS.emergency))}>
        <OneTapScreen start={START} />
      </TextContext.Provider>,
      { path: "/emergency" },
    );
    // The first goes by itself: it is told below, and the page stays ready for the point now.
    const told = await screen.findByText("Terkirim ke meja BNPB dengan nomor LA-241126-01.");
    expect(told.id).not.toBe("point-sent");
    const card = within(await screen.findByRole("region", { name: "Laporan darurat belum terkirim" }));
    expect(card.getByText(/^Disimpan di ponsel ini pada/)).toBeTruthy();
    const now = screen.getByRole("button", { name: "Kirim titik lokasi sekarang" });
    expect(now.compareDocumentPosition(told)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.click(now);
    await waitFor(() => expect(document.getElementById("point-sent")).toBeTruthy());
    expect(calls.at(-1)?.body).toMatchObject({ lat: 5.1 });
    // Its own report is told once, by the page.
    expect(screen.getAllByText("Terkirim ke meja BNPB dengan nomor LA-241126-01.")).toHaveLength(2);
    expect(screen.getAllByRole("region", { name: "Laporan darurat belum terkirim" })).toHaveLength(1);
  });

  test("one made under another number has a card of its own, and one whose number is gone waits with why", async () => {
    const at = { lat: 5, lon: 97, accuracyM: 9, takenAtMs: SAVED_AT };
    const kept = [
      { ...at, clientId: "own", sender: "sender-1" },
      { ...at, clientId: "theirs", sender: "sender-2" },
    ];
    localStorage.setItem("respon-offline-reports", JSON.stringify(kept));
    answer(() => Response.json(envelope("emergency.noSender"), { status: 404 }));
    const view = draw();
    const words = text("emergency.kept.noSender");
    expect(await screen.findByRole("region", { name: "Laporan darurat belum terkirim" })).toBeTruthy();
    await waitFor(() => expect(point().getByText(words)).toBeTruthy());
    expect(calls.map(({ body }) => body)).toEqual(kept.map((one) => expect.objectContaining(one)));
    view.unmount();
    localStorage.clear();
    // Pressed on a page opened before the number was taken off: kept, never told as refused.
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "Kirim titik lokasi sekarang" }));
    expect(await point().findByText(words)).toBeTruthy();
    expect(calls.at(-1)?.body).toMatchObject({ sender: "sender-1" });
    expect(screen.getByRole("button", { name: "Kirim sekarang" })).toBeTruthy();
  });

  test("Kirim sekarang sends the one shown, before any that waited longer", async () => {
    const one = (clientId: string) => ({ clientId, lat: 5, lon: 97, accuracyM: 9, takenAtMs: SAVED_AT });
    localStorage.setItem("respon-offline-reports", JSON.stringify([one("older"), one("shown")]));
    answer(() => {
      throw new TypeError("no signal");
    });
    draw();
    await screen.findByText(WAITING);
    await waitFor(() => expect(calls).toHaveLength(1));
    fireEvent.click(document.getElementById("send-point") as HTMLElement);
    await screen.findByRole("alert");
    expect(calls.map(({ body }) => (body as { clientId: string }).clientId)).toEqual(["older", "shown"]);
  });

  test("a kept one is taken off the phone after one more question, and its photo still being read brings nothing back", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    answer(() => {
      throw new TypeError("no signal");
    });
    let read: (bytes: Uint8Array) => void = () => undefined;
    device.prepared = new Promise<Uint8Array>((resolve) => {
      read = resolve;
    }) as never;
    draw();
    expect(screen.queryByRole("button", { name: "Hapus laporan ini" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Kirim titik lokasi sekarang" }));
    await screen.findByText(/^Tidak ada sinyal/);
    fireEvent.click(screen.getByRole("button", { name: "Kirim sekarang" }));
    await screen.findByRole("alert");
    const file = new File([Uint8Array.of(1)], "a.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("Ambil foto"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Hapus laporan ini" }));
    fireEvent.click(screen.getByRole("button", { name: "Ya, hapus" }));
    const told = await screen.findByText("Laporan dihapus dari ponsel ini.");
    // Read by the focus alone.
    expect(told.closest('[role="status"]')).toBeNull();
    expect(document.activeElement).toBe(told);
    expect(screen.queryByRole("alert")).toBeNull();
    const tries = calls.length;
    await act(async () => read(Uint8Array.of(0xff, 0xd8, 1)));
    expect(localStorage.getItem("respon-offline-reports")).toBeNull();
    expect(calls.length).toBe(tries);
    // The page is as it opened: its button sends a new point, and what it told is over.
    fireEvent.click(screen.getByRole("button", { name: "Kirim titik lokasi sekarang" }));
    expect(await screen.findByText(/^Tidak ada sinyal/)).toBeTruthy();
    expect(screen.queryByText("Laporan dihapus dari ponsel ini.")).toBeNull();
  });

  test("one that reached the desk meanwhile is told as sent, not as taken off", async () => {
    const own = {
      clientId: "00000000-0000-4000-8000-000000000001",
      lat: 5,
      lon: 97,
      accuracyM: 9,
      takenAtMs: SAVED_AT,
    };
    localStorage.setItem("respon-offline-reports", JSON.stringify([own]));
    let arrive: (response: Response) => void = () => undefined;
    vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => (arrive = resolve)));
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "Hapus laporan ini" }));
    fireEvent.click(screen.getByRole("button", { name: "Ya, hapus" }));
    await act(async () => arrive(Response.json(SENT, { status: 201 })));
    expect(await screen.findByText("Terkirim ke meja BNPB dengan nomor LA-241126-01.")).toBeTruthy();
    expect(await screen.findByText(text("emergency.kept.alreadySent"))).toBeTruthy();
    expect(screen.queryByText("Laporan dihapus dari ponsel ini.")).toBeNull();
  });

  // What another page of this phone does to the store is told to this one with what it wrote.
  const elsewhere = async (change: (report: { clientId: string }) => object | null) => {
    const key = "respon-offline-reports";
    const oldValue = localStorage.getItem(key) as string;
    const newValue = JSON.stringify(JSON.parse(oldValue).map(change).filter(Boolean));
    localStorage.setItem(key, newValue);
    await act(async () => void dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue })));
  };
  const keepOne = async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    answer(() => Response.json(SENT, { status: 201 }));
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "Kirim titik lokasi sekarang" }));
    await screen.findByText(/^Tidak ada sinyal/);
  };

  test("one that another page of this phone sent is told as sent here too, with its photos until they are gone", async () => {
    await keepOne();
    const arrived = { ticketNumber: SENT.ticketNumber, contact: SENT.contact };
    await elsewhere((one) => ({ ...one, arrived, photos: [{ jpeg: "AQ==", fix: null }] }));
    expect(point().getByText("Terkirim ke meja BNPB dengan nomor LA-241126-01.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /BPBD Aceh Utara/ })).toBeTruthy();
    expect(point().getByText(text("card.photos.sending"))).toBeTruthy();
    await elsewhere(() => null);
    expect(point().queryByText(text("card.photos.sending"))).toBeNull();
    expect(point().getByText(/^Terkirim ke meja BNPB/)).toBeTruthy();
    expect(calls).toEqual([]);
  });

  test("one that another page took off leaves this one ready, and one turned down there says why", async () => {
    await keepOne();
    await elsewhere(() => null);
    expect(screen.getByRole("button", { name: "Kirim titik lokasi sekarang" })).toBeTruthy();
    expect(screen.queryByText(/dihapus dari ponsel/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Kirim titik lokasi sekarang" }));
    await screen.findByText(/^Tidak ada sinyal/);
    await elsewhere((one) => ({ ...one, refused: envelope("request.refused") }));
    expect(point().getByRole("alert").textContent).toBe(text("error.request.refused"));
  });

  test("nothing told here brings back one that is gone, though no word of it reached this page", async () => {
    await keepOne();
    localStorage.clear();
    fireEvent.click(screen.getByRole("radio", { name: "Ya, ada" }));
    expect(await screen.findByRole("button", { name: "Kirim titik lokasi sekarang" })).toBeTruthy();
    expect(localStorage.getItem("respon-offline-reports")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Kirim titik lokasi sekarang" }));
    await screen.findByText(/^Tidak ada sinyal/);
    localStorage.clear();
    fireEvent.click(screen.getByRole("button", { name: "Kirim sekarang" }));
    expect(await screen.findByRole("button", { name: "Kirim titik lokasi sekarang" })).toBeTruthy();
    expect(calls).toEqual([]);
  });

  test("one kept for over 14 days leaves the page to an emergency now, and does not go by itself", async () => {
    const old = { clientId: "kept-old", lat: 5, lon: 97, accuracyM: 9, takenAtMs: Date.now() - 15 * 86_400_000 };
    localStorage.setItem("respon-offline-reports", JSON.stringify([old]));
    answer(() => Response.json(SENT, { status: 201 }));
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "Kirim titik lokasi sekarang" }));
    expect(await screen.findByText("Terkirim ke meja BNPB dengan nomor LA-241126-01.")).toBeTruthy();
    expect(calls.map(({ body }) => (body as { clientId: string }).clientId)).not.toContain("kept-old");
    expect(JSON.parse(localStorage.getItem("respon-offline-reports") as string)).toEqual([old]);
  });

  test("a report kept before goes as soon as the page opens with signal", async () => {
    localStorage.setItem(
      "respon-offline-reports",
      JSON.stringify([
        { clientId: "00000000-0000-4000-8000-000000000001", lat: 5, lon: 97, accuracyM: 9, takenAtMs: SAVED_AT },
      ]),
    );
    answer(() => Response.json(SENT, { status: 201 }));
    draw();
    await waitFor(() => expect(screen.getByText("Terkirim ke meja BNPB dengan nomor LA-241126-01.")).toBeTruthy());
    // It goes with when it was saved and when it is sent, both by the phone's clock (LR-09).
    expect(calls[0]?.body).toMatchObject({ takenAtMs: SAVED_AT, sentAtMs: expect.any(Number) });
  });

  test("a photo read slowly takes no second one meanwhile, and undoes nothing picked while it is read", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "Kirim titik lokasi sekarang" }));
    await screen.findByText(/^Tidak ada sinyal/);
    let read: (fix: null) => void = () => {};
    device.fix = new Promise<null>((resolve) => (read = resolve));
    const input = screen.getByLabelText("Ambil foto");
    expect(fireEvent.click(input)).toBe(true);
    fireEvent.change(input, { target: { files: [new File([new Uint8Array(4)], "a.jpg", { type: "image/jpeg" })] } });
    expect(await screen.findByLabelText("Tunggu sebentar...")).toBe(input);
    expect(fireEvent.click(input)).toBe(false);
    const hazard = screen.getByLabelText("Kejadian apa? Boleh dilewati");
    hazard.focus();
    fireEvent.change(hazard, { target: { value: "flood" } });
    await act(async () => read(null));
    // Its photo is in, and the reporter stays where they went on.
    expect(document.activeElement).toBe(hazard);
    const remove = await screen.findByRole("button", { name: "Hapus foto 1" });
    const kept = () => JSON.parse(localStorage.getItem("respon-offline-reports") as string)[0];
    expect(kept()).toMatchObject({ hazardType: "flood", photos: [{ fix: null }] });
    // The photo taken off takes its button along: focus goes to the way to take another.
    remove.focus();
    fireEvent.click(remove);
    expect(kept().photos).toEqual([]);
    expect(document.activeElement).toBe(screen.getByLabelText("Ambil foto"));
  });

  test("a photo read only after its report went follows it, and the page goes on saying it is sent", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    draw();
    fireEvent.click(await vi.waitFor(() => screen.getByRole("button", { name: "Kirim titik lokasi sekarang" })));
    await vi.waitFor(() => screen.getByText(/^Tidak ada sinyal/));
    let read: (fix: null) => void = () => {};
    device.fix = new Promise<null>((resolve) => (read = resolve));
    fireEvent.change(screen.getByLabelText("Ambil foto"), {
      target: { files: [new File([new Uint8Array(4)], "a.jpg", { type: "image/jpeg" })] },
    });
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    answer(() => Response.json(SENT, { status: 201 }));
    await act(async () => void dispatchEvent(new Event("online")));
    const sent = "Terkirim ke meja BNPB dengan nomor LA-241126-01.";
    await vi.waitFor(() => screen.getByText(sent));
    // It goes at once, and a page opened now never tells the report as sent anew.
    await act(async () => read(null));
    expect(screen.getByText(sent)).toBeTruthy();
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    const [{ clientId }] = calls.map((one) => one.body) as [{ clientId: string }];
    expect(calls.map((one) => one.url)).toEqual([
      "/api/emergencies",
      "/api/emergencies",
      `/api/emergencies/${clientId}/photos`,
    ]);
    expect(calls[1]?.body).toMatchObject({ clientId });
    expect(localStorage.getItem("respon-offline-reports")).toBeNull();
  });

  test("camera photos are kept with it, up to 3, and go after it; one refused is said", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "Kirim titik lokasi sekarang" }));
    await screen.findByText(/^Tidak ada sinyal/);
    const take = async () => {
      fireEvent.change(screen.getByLabelText("Ambil foto"), {
        target: { files: [new File([new Uint8Array(4)], "a.jpg", { type: "image/jpeg" })] },
      });
      await act(async () => {});
    };
    // The camera closed with no photo: nothing changes.
    fireEvent.change(screen.getByLabelText("Ambil foto"), { target: { files: [] } });
    await act(async () => {});
    expect(screen.queryByRole("alert")).toBeNull();
    // An old file, or one the phone cannot read, is named and left out.
    device.recent = false;
    await take();
    expect(screen.getByRole("alert").textContent).toBe(
      "Foto ini bukan rekaman baru. Ambil foto langsung dengan kamera.",
    );
    device.recent = true;
    device.prepared = null;
    await take();
    expect(screen.getByRole("alert").textContent).toBe("Foto tidak terbaca. Ambil ulang dengan kamera.");
    device.prepared = Uint8Array.of(0xff, 0xd8, 1);
    await take();
    expect(screen.queryByRole("alert")).toBeNull();
    await take();
    fireEvent.click(screen.getByRole("button", { name: "Hapus foto 1" }));
    expect(screen.queryByRole("button", { name: "Hapus foto 2" })).toBeNull();
    // A phone whose storage is full keeps the report without the new photo.
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    await take();
    expect(screen.getByRole("alert").textContent).toMatch(/^Penyimpanan ponsel penuh/);
    expect(screen.queryByRole("button", { name: "Hapus foto 2" })).toBeNull();
    full.mockRestore();
    await take();
    screen.getByLabelText("Ambil foto").focus();
    await take();
    expect(screen.queryByLabelText("Ambil foto")).toBeNull();
    // The button to take one is gone with the last there is room for.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Hapus foto 3" }));
    const kept = JSON.parse(localStorage.getItem("respon-offline-reports") as string);
    expect(kept[0].photos).toHaveLength(3);
    expect(kept[0].photos[0]).toEqual({ jpeg: "/9gB", fix: { lat: 5.1, lon: 97, accuracy: 9, readAt: 5 } });

    // Signal returns: the report, then its photos one by one; the desk refuses the second.
    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    let photoCalls = 0;
    answer(() => {
      const last = calls.at(-1)?.url ?? "";
      if (!last.endsWith("/photos")) return Response.json(SENT, { status: 201 });
      photoCalls += 1;
      return photoCalls === 2
        ? Response.json(envelope("request.invalidFields"), { status: 422 })
        : Response.json({ photos: photoCalls }, { status: 201 });
    });
    await act(async () => {
      dispatchEvent(new Event("online"));
    });
    expect(
      await screen.findByText(
        "1 foto tidak diterima karena diambil lebih dari 5 menit sebelum laporan disimpan, bukan diambil langsung dengan kamera ponsel, atau rusak.",
      ),
    ).toBeTruthy();
    expect(calls.map((one) => one.url)).toEqual([
      "/api/emergencies",
      `/api/emergencies/${kept[0].clientId}/photos`,
      `/api/emergencies/${kept[0].clientId}/photos`,
      `/api/emergencies/${kept[0].clientId}/photos`,
    ]);
    expect(calls[0]?.body).not.toHaveProperty("photos");
    expect(calls[1]?.body).toMatchObject({
      index: "0",
      lat: "5.1",
      readAt: "5",
      savedAt: String(kept[0].takenAtMs),
    });
  });
});
