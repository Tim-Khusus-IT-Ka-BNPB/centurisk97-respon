import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createRoutesStub, useActionData, useLoaderData, useNavigate, useRevalidator } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Nation } from "../../../src/contract/outlook";
import { TextContext } from "../../lib/text";
import { OUTLOOK } from "../../testing/outlook";
import { never, renderPage, text } from "../../testing/render";
import { type InfoLoad, InfoScreen, type Located } from "./InfoScreen";

const SAVED = { utc: new Date().toISOString(), zone: "WIB" as const };
// The country's three days, as the page beside the search draws them.
const NATION: Nation = {
  madeAt: "2026-12-19T14:16:55+07:00",
  version: "2026-12-19T14:16:55+07:00 2026-12-19",
  counts: { awas: 1, siaga: 2, waspada: 3 },
  marks: [{ code: "11.08", name: "Kab. Uji", level: 3, threats: ["BNJ"], x: 100, y: 100, label: null }],
};
const NONE: InfoLoad = { kind: "none", query: "", contact: null };
const OUTLOOK_LOAD = { kind: "outlook", code: "11.08", outlook: OUTLOOK } as const;
const draw = (load: InfoLoad) => renderPage(<InfoScreen load={load} savedAt={SAVED} />, { path: "/info" });
// The page as its route draws it, what it reads changing under it.
const router: { go: (to: string) => void; reread: () => void } = { go: () => {}, reread: () => {} };
const Info = () => {
  const navigate = useNavigate();
  const { revalidate } = useRevalidator();
  router.go = (to) => void navigate(to);
  router.reread = () => void revalidate();
  return (
    <TextContext.Provider value={text}>
      <InfoScreen
        load={useLoaderData<InfoLoad | undefined>() ?? { kind: "start", query: "" }}
        located={useActionData<{ readonly located: Located }>()?.located}
        savedAt={SAVED}
      />
    </TextContext.Provider>
  );
};
// One answer per address; the page opens at the first.
const pages = (loads: Record<string, InfoLoad>, action = async (): Promise<unknown> => null) => {
  const Stub = createRoutesStub([
    {
      path: "/info",
      Component: Info,
      loader: ({ request }) => ({ ...loads[new URL(request.url).search] }),
      action,
      shouldRevalidate: ({ actionResult, defaultShouldRevalidate }) => !actionResult && defaultShouldRevalidate,
    },
  ]);
  const [first] = Object.entries(loads);
  return render(<Stub initialEntries={[`/info${first?.[0]}`]} hydrationData={{ loaderData: { "0": first?.[1] } }} />);
};
const said = (words: string | RegExp) => screen.getByText(words).closest("[tabindex]");
const phones = () =>
  screen
    .getAllByRole("link")
    .flatMap((link) => link.getAttribute("href") ?? [])
    .filter((href) => href.startsWith("tel:"));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the regional outlook", () => {
  test("three days, each level in words, the advice, and the regency's BPBD after 112 and 117", async () => {
    draw(OUTLOOK_LOAD);
    expect(await screen.findByRole("heading", { level: 1, name: "Kab. Aceh Utara" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Tiga hari ke depan di Kab. Aceh Utara" })).toBeTruthy();
    expect(screen.getByText(/^Prakiraan dibuat 26 November 2026, 06\.00 WIB\. Ini prakiraan, bukan/)).toBeTruthy();
    // A day is read as one line: its date, then its threats and its rain.
    for (const name of [
      /^Kamis, 26 November ?Banjir Awas ?Longsor Waspada ?Hujan 62 mm Siaga$/,
      /^Jumat, 27 November Hujan 18 mm ?Tidak ada peringatan di atas Normal\.$/,
      /^Sabtu, 28 November Curah hujan belum diketahui ?Banjir Waspada ?Gelombang tinggi Siaga$/,
    ])
      expect(screen.getByRole("radio", { name })).toBeTruthy();
    // Each threat once, the highest first, at its highest level with what to do about it.
    const advice = screen.getByRole("region", { name: "Yang perlu disiapkan" });
    expect(
      within(advice)
        .getAllByRole("listitem")
        .map((one) => one.textContent),
    ).toEqual([
      expect.stringMatching(/^BanjirAwasBersihkan selokan/),
      expect.stringMatching(/^Gelombang tinggiSiagaTunda melaut/),
      expect.stringMatching(/^LongsorWaspadaJauhi lereng/),
    ]);
    expect(phones()).toEqual(["tel:112", "tel:117", "tel:080011080001"]);
  });

  test("the highest level of the three days and what it is for, the land in its colour, its day picked", async () => {
    draw({ ...OUTLOOK_LOAD, outlook: { ...OUTLOOK, days: OUTLOOK.days.slice(1) } });
    const place = (await screen.findByRole("heading", { level: 1 })).closest("section") as HTMLElement;
    expect(within(place).getByText("Aceh")).toBeTruthy();
    // The level is told to be of the forecast, not how the place stands now.
    expect(within(place).getByText("Status prakiraan 3 hari").parentElement?.textContent).toBe(
      "Status prakiraan 3 hariSiagaPaling tinggi: Gelombang tinggi",
    );
    expect(screen.getAllByRole("radio").map((day) => (day as HTMLInputElement).checked)).toEqual([false, true]);
    expect(screen.getAllByRole("radio").map((day) => day.dataset.level)).toEqual(["0", "2"]);
    expect(place.querySelector("use")?.getAttribute("href")).toBe("/map/regency.svg?code=11.08#land");
  });

  test("a place with no land of its own in the data keeps its days; its search changes place", async () => {
    draw({ ...OUTLOOK_LOAD, outlook: { ...OUTLOOK, regencyName: "Kab. Uji", mapRatio: null } });
    expect(await screen.findByRole("heading", { level: 1, name: "Kab. Uji" })).toBeTruthy();
    expect(await screen.findAllByRole("radio")).toHaveLength(3);
    expect(document.querySelector("use")).toBeNull();
    // The field shows what it does, and is read out as what can be typed in it.
    const search = screen.getByRole("searchbox", { name: "Kabupaten, kota, kecamatan, atau desa" }) as HTMLInputElement;
    expect([search.value, search.placeholder]).toEqual(["", "Ganti wilayah"]);
  });

  test("a calm three days says so, with nothing to prepare for", async () => {
    draw({
      ...OUTLOOK_LOAD,
      outlook: { ...OUTLOOK, days: [{ date: "2026-11-27", rainMm: null, rainLevel: null, threats: [] }] },
    });
    expect(await screen.findByText("Tidak ada ancaman yang diperkirakan.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Yang perlu disiapkan" })).toBeNull();
  });

  test("rain above every threat is what the level is for, never beside words of no threat", async () => {
    const day = { date: "2026-11-27", rainMm: 73, rainLevel: 2, threats: [{ code: "BNJ", label: "Banjir", level: 1 }] };
    draw({ ...OUTLOOK_LOAD, outlook: { ...OUTLOOK, days: [day] } } as InfoLoad);
    expect(await screen.findByText("Paling tinggi: Hujan 73 mm")).toBeTruthy();
    expect(screen.queryByText("Tidak ada ancaman yang diperkirakan.")).toBeNull();
  });

  test("a BPBD's number written with its country's code is called with it", async () => {
    const contact = { ...OUTLOOK.contact, phone: "+62 800-1108-0001" } as typeof OUTLOOK.contact;
    draw({ ...OUTLOOK_LOAD, outlook: { ...OUTLOOK, contact } });
    expect(await screen.findByRole("link", { name: /^\+62 800-1108-0001/ })).toBeTruthy();
    expect(phones()).toEqual(["tel:112", "tel:117", "tel:+6280011080001"]);
  });

  test("a BPBD's WhatsApp is a chat of its own, after the number to ring or in its place", async () => {
    const contact = { ...OUTLOOK.contact, whatsapp: "+62 800 1108 0009" };
    const alone = { ...contact, messagesOnly: true as const };
    const rows = () =>
      screen
        .getAllByRole("link", { name: /BPBD Kab\. Aceh Utara/ })
        .map((link) => [link.textContent, link.getAttribute("href"), link.getAttribute("target")]);
    const chat = ["WhatsApp +62 800 1108 0009 BPBD Kab. Aceh Utara", "https://wa.me/6280011080009", "_blank"];
    const { unmount } = draw({ ...OUTLOOK_LOAD, outlook: { ...OUTLOOK, contact } });
    await screen.findByRole("link", { name: /WhatsApp/ });
    expect(rows()).toEqual([["0800-1108-0001 BPBD Kab. Aceh Utara", "tel:080011080001", null], chat]);
    unmount();
    draw({ ...OUTLOOK_LOAD, outlook: { ...OUTLOOK, contact: alone } });
    await screen.findByRole("link", { name: /WhatsApp/ });
    expect(rows()).toEqual([chat]);
  });

  test("with no BPBD of its own and no threat: 112 and 117 alone, said by 117, and nothing to prepare for", async () => {
    const days = OUTLOOK.days.map((day) => ({ ...day, threats: [] }));
    draw({ ...OUTLOOK_LOAD, outlook: { ...OUTLOOK, days, contact: { level: "national" } } });
    expect(await screen.findByRole("heading", { name: "Nomor yang bisa ditelepon" })).toBeTruthy();
    expect(phones()).toEqual(["tel:112", "tel:117"]);
    expect(screen.getByText("Nomor BPBD daerah Anda belum tercatat.").closest("li")?.textContent).toMatch(/^117/);
    expect(screen.queryByText("Yang perlu disiapkan")).toBeNull();
  });

  test.each(["unavailable", "none"] as const)(
    "with its outlook %s, a regency's BPBD is still there to call",
    async (kind) => {
      const { unmount } = draw({ kind, query: "", contact: OUTLOOK.contact });
      expect(await screen.findByRole("link", { name: /BPBD Kab\. Aceh Utara/ })).toBeTruthy();
      expect(phones()).toEqual(["tel:112", "tel:117", "tel:080011080001"]);
      expect(screen.queryByText("Nomor BPBD daerah Anda belum tercatat.")).toBeNull();
      unmount();
      draw({ kind, query: "", contact: { level: "national" } });
      expect(await screen.findByText("Nomor BPBD daerah Anda belum tercatat.")).toBeTruthy();
      expect(phones()).toEqual(["tel:112", "tel:117"]);
    },
  );

  test("a search lists each regency once, linked to its outlook; the numbers show before any is picked", async () => {
    draw({
      kind: "results",
      query: "aceh",
      regencies: [
        { code: "11.08", name: "Kab. Aceh Utara", provinceName: "Aceh", via: null },
        {
          code: "11.06",
          name: "Kab. Aceh Besar",
          provinceName: "Aceh",
          via: { level: "district", name: "Baitussalam" },
        },
        { code: "11.01", name: "Kab. Aceh Selatan", provinceName: "Aceh", via: { level: "village", name: "Lhok" } },
      ],
    });
    const found = await screen.findByRole("link", { name: "Kab. Aceh Utara, Aceh" });
    expect(screen.getByRole("link", { name: /^Kab\. Aceh Besar, Aceh ?Kecamatan Baitussalam$/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Kab\. Aceh Selatan, Aceh ?Desa atau kelurahan Lhok$/ })).toBeTruthy();
    expect(found.getAttribute("href")).toBe("/info?regency=11.08");
    // Right under the search, before anything else to press.
    const after = [...document.querySelectorAll("main a, main button, a, button")].filter(
      (one) => screen.getByRole("searchbox").compareDocumentPosition(one) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(after.slice(0, 2)).toEqual([screen.getByRole("button", { name: "Cari" }), found]);
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("aceh");
    expect(phones()).toEqual(["tel:112", "tel:117"]);
  });

  test("found by script, the places take the focus, and so does the one opened; the page as first drawn does not", async () => {
    const regencies = [{ code: "11.08", name: "Kab. Aceh Utara", provinceName: "Aceh", via: null }];
    pages({
      "": { kind: "start", query: "" },
      "?q=aceh": { kind: "results", query: "aceh", regencies },
      "?regency=11.08": OUTLOOK_LOAD,
    });
    const field = await screen.findByRole("searchbox");
    expect(document.activeElement).toBe(document.body);
    fireEvent.change(field, { target: { value: "aceh" } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    const found = await screen.findByRole("heading", { level: 2, name: "Pilih kabupaten atau kota" });
    await waitFor(() => expect(document.activeElement).toBe(found));
    fireEvent.click(screen.getByRole("link", { name: "Kab. Aceh Utara, Aceh" }));
    const place = await screen.findByRole("heading", { level: 1, name: "Kab. Aceh Utara" });
    await waitFor(() => expect(document.activeElement).toBe(place));
    // The same page read again, as when another theme is picked, leaves the reader where they are.
    const day = screen.getAllByRole("radio")[1] as HTMLElement;
    day.focus();
    await act(async () => router.reread());
    expect(document.activeElement).toBe(day);
  });

  test("a search from a place that finds nothing leads to the words that say so", async () => {
    pages({ "?regency=11.08": OUTLOOK_LOAD, "?q=zzqqxx": { kind: "results", query: "zzqqxx", regencies: [] } });
    const field = await screen.findByPlaceholderText("Ganti wilayah");
    fireEvent.change(field, { target: { value: "zzqqxx" } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    await screen.findByText(/^Tidak ada wilayah yang cocok/);
    await waitFor(() => expect(document.activeElement).toBe(said(/^Tidak ada wilayah yang cocok/)));
  });

  test("a search from a place that did not get through keeps the place, says so and holds the word", async () => {
    pages({ "?regency=11.08": OUTLOOK_LOAD, "?q=pontianak": { ...OUTLOOK_LOAD, lost: "pontianak" } });
    await screen.findByRole("heading", { level: 1, name: "Kab. Aceh Utara" });
    await act(async () => router.go("/info?q=pontianak"));
    expect(document.activeElement).toBe(said(/^Pencarian wilayah belum bisa dijangkau/));
    expect(screen.getByRole("heading", { level: 1, name: "Kab. Aceh Utara" })).toBeTruthy();
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("pontianak");
  });

  test("another regency opens with its own day picked and an empty field, whatever was picked and typed before", async () => {
    const other = { ...OUTLOOK, regencyName: "Kab. Uji" };
    pages({ "?regency=11.08": OUTLOOK_LOAD, "?regency=11.09": { kind: "outlook", code: "11.09", outlook: other } });
    await screen.findByRole("heading", { level: 1, name: "Kab. Aceh Utara" });
    const picked = () => screen.getAllByRole("radio").map((day) => (day as HTMLInputElement).checked);
    fireEvent.click(screen.getAllByRole("radio")[1] as HTMLElement);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "uji" } });
    expect(picked()).toEqual([false, true, false]);
    await act(async () => router.go("/info?regency=11.09"));
    expect(screen.getByRole("heading", { level: 1, name: "Kab. Uji" })).toBeTruthy();
    expect(picked()).toEqual([true, false, false]);
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
  });

  test("while the land is late, and when it cannot be had, the country at rest stands in its room", async () => {
    vi.useFakeTimers();
    const asked: { src?: string; onload?: () => void; onerror?: () => void }[] = [];
    vi.stubGlobal(
      "Image",
      class {
        constructor() {
          asked.push(this);
        }
      },
    );
    const { container, unmount } = draw(OUTLOOK_LOAD);
    const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    const country = () => container.querySelectorAll(".nation-dots").length;
    await wait(0);
    await wait(399);
    expect([asked.at(-1)?.src, country()]).toEqual(["/map/regency.svg?code=11.08", 0]);
    await wait(1);
    expect(country()).toBe(1);
    act(() => asked.at(-1)?.onload?.());
    expect(country()).toBe(0);
    act(() => asked.at(-1)?.onerror?.());
    expect(country()).toBe(1);
    // The land's own parts keep their room under it.
    expect(container.querySelectorAll('use[href^="/map/regency.svg"]').length).toBeGreaterThan(0);
    unmount();
    expect([asked.at(-1)?.onload, asked.at(-1)?.onerror]).toEqual([null, null]);
  });

  test.each([
    [{ kind: "results", query: "zzz", regencies: [] }, 'Tidak ada wilayah yang cocok dengan "zzz".'],
    [{ kind: "short", query: "ab" }, "Ketik paling sedikit 3 huruf."],
    [{ kind: "unavailable", query: "", contact: null }, "Prakiraan belum bisa dibuka sekarang."],
    [{ kind: "none", query: "", contact: null }, "Belum ada prakiraan untuk kabupaten atau kota ini."],
    [{ kind: "unreachable", query: "aceh" }, "Pencarian wilayah belum bisa dijangkau sekarang."],
    [
      {
        kind: "limit",
        query: "aceh",
        envelope: {
          error: { code: "limit.address.searches", copyKey: "limit.address.searches", params: { limit: 60 } },
          fields: [],
          retryAt: null,
          draft: null,
        },
      },
      "pencarian tempat dari jaringan ini dibatasi 60 per jam. Lanjutkan mulai",
    ],
  ] as const)("%o says so", async (load, words) => {
    draw(load as InfoLoad);
    expect(await screen.findByText(words, { exact: false })).toBeTruthy();
  });

  test("before a search, the box, the country's three days and the numbers", async () => {
    renderPage(<InfoScreen load={{ kind: "start", query: "" }} nation={NATION} savedAt={SAVED} />, { path: "/info" });
    expect(await screen.findByRole("searchbox")).toBeTruthy();
    expect(screen.getByText("Prakiraan dibuat 19 Desember 2026, 14.16 WIB")).toBeTruthy();
    expect(screen.getAllByText("Kab. Uji").length).toBeGreaterThan(0);
    expect(screen.queryByText("Pilih kabupaten atau kota")).toBeNull();
    expect(phones()).toEqual(["tel:112", "tel:117"]);
    // No regency is asked about yet, so none is said to have no number.
    expect(screen.queryByText("Nomor BPBD daerah Anda belum tercatat.")).toBeNull();
  });
});

// The server's render of the page: what a phone with no script receives.
const Served = () => (
  <TextContext.Provider value={text}>
    <InfoScreen load={{ kind: "start", query: "" }} savedAt={SAVED} />
  </TextContext.Provider>
);

describe("the phone's place opens its regency", () => {
  const shown = vi.fn();
  beforeEach(() => {
    shown.mockClear();
    Element.prototype.scrollIntoView = function (this: Element, how) {
      shown(this.textContent, how);
    };
  });
  const geolocation = (outcome: { readonly lat: number } | { readonly code: number }) =>
    vi.stubGlobal("navigator", {
      ...navigator,
      onLine: true,
      geolocation: {
        getCurrentPosition(ok: PositionCallback, fail: PositionErrorCallback) {
          if ("code" in outcome) fail({ code: outcome.code } as GeolocationPositionError);
          else
            ok({
              coords: { latitude: outcome.lat, longitude: 97.0482, accuracy: 12 },
              timestamp: 0,
            } as GeolocationPosition);
        },
      },
    });

  test("the reading goes in a post, never in the address, and the button says it is reading", async () => {
    geolocation({ lat: 5.14705 });
    const posts: Record<string, FormDataEntryValue>[] = [];
    renderPage(<InfoScreen load={{ kind: "start", query: "" }} savedAt={SAVED} />, {
      path: "/info",
      action: async ({ request }: { request: Request }) => {
        posts.push(Object.fromEntries(await request.formData()));
        return never();
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Pakai lokasi saat ini" }));
    await waitFor(() => expect(posts).toEqual([{ action: "locate", lat: "5.14705", lon: "97.0482", accuracy: "12" }]));
    expect(await screen.findByRole("button", { name: "Membaca lokasi..." })).toBeTruthy();
  });

  test("a refused reading says what to do; a place outside the data, or data unreadable, says so", async () => {
    geolocation({ code: 1 });
    const view = renderPage(<InfoScreen load={{ kind: "start", query: "" }} savedAt={SAVED} />, { path: "/info" });
    fireEvent.click(await screen.findByRole("button", { name: "Pakai lokasi saat ini" }));
    const refused = await screen.findByText(/Izin lokasi ditolak/);
    // The words of the others end in "cari nama tempat di bawah": all of them stand over the search.
    expect(refused.compareDocumentPosition(screen.getByRole("searchbox"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByRole("button", { name: "Coba lagi" })).toBeTruthy();
    view.unmount();
    const none = renderPage(<InfoScreen load={{ kind: "start", query: "" }} located="none" savedAt={SAVED} />, {
      path: "/info",
    });
    expect(await screen.findByText(/belum cocok dengan desa mana pun/)).toBeTruthy();
    none.unmount();
    renderPage(<InfoScreen load={{ kind: "start", query: "" }} located="unavailable" savedAt={SAVED} />, {
      path: "/info",
    });
    expect(await screen.findByRole("button", { name: "Pakai lokasi saat ini" })).toBeTruthy();
    expect(
      screen
        .getAllByRole("alert")
        .map((one) => one.textContent)
        .join(" "),
    ).toMatch(/\S/);
  });

  test("a place that cannot be sent is told in sight on the page as it stands, and told anew at each press", async () => {
    geolocation({ lat: 5.14705 });
    const regencies = [{ code: "11.08", name: "Kab. Aceh Utara", provinceName: "Aceh", via: null }];
    let answer = async (): Promise<unknown> => ({ located: "lost" });
    pages({ "?q=aceh": { kind: "results", query: "aceh", regencies } }, () => answer());
    const button = await screen.findByRole("button", { name: "Pakai lokasi saat ini" });
    const field = screen.getByRole("searchbox") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "Ponti" } });
    fireEvent.click(button);
    const words = "Pencarian wilayah belum bisa dijangkau sekarang. Periksa sinyal, lalu coba lagi.";
    expect((await screen.findByRole("alert")).textContent).toBe(words);
    expect(shown.mock.calls).toEqual([[words, { block: "nearest" }]]);
    // What was typed and what was found before both stay.
    expect(field.value).toBe("Ponti");
    expect(screen.getByRole("link", { name: "Kab. Aceh Utara, Aceh" })).toBeTruthy();
    // While it is tried again the old answer is gone.
    answer = never;
    fireEvent.click(button);
    expect(await screen.findByRole("button", { name: "Membaca lokasi..." })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  test("a place read after another was searched for opens nothing", async () => {
    let found: PositionCallback = () => {};
    vi.stubGlobal("navigator", {
      ...navigator,
      onLine: true,
      geolocation: { getCurrentPosition: (ok: PositionCallback) => (found = ok) },
    });
    const posted = vi.fn(async () => null);
    pages({ "": { kind: "start", query: "" }, "?regency=11.08": OUTLOOK_LOAD, "?q=ab": NONE }, posted);
    fireEvent.click(await screen.findByRole("button", { name: "Pakai lokasi saat ini" }));
    expect(screen.getByRole("button", { name: "Membaca lokasi..." })).toBeTruthy();
    await act(async () => router.go("/info?q=ab"));
    expect(screen.getByRole("button", { name: "Pakai lokasi saat ini" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pakai lokasi saat ini" }));
    await act(async () => router.go("/info?regency=11.08"));
    const at = { coords: { latitude: 5, longitude: 97, accuracy: 12 }, timestamp: 0 } as GeolocationPosition;
    await act(async () => found(at));
    expect(posted).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1, name: "Kab. Aceh Utara" })).toBeTruthy();
  });

  test("with no script the page offers the search alone", () => {
    const Stub = createRoutesStub([{ path: "/info", Component: Served }]);
    const page = document.createElement("div");
    page.innerHTML = renderToString(<Stub initialEntries={["/info"]} />);
    expect(page.textContent).not.toContain("Pakai lokasi saat ini");
    expect(page.querySelector('input[name="q"]')).not.toBeNull();
  });

  test("a regency's own page offers no reading", async () => {
    draw(OUTLOOK_LOAD);
    expect(await screen.findByPlaceholderText("Ganti wilayah")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pakai lokasi saat ini" })).toBeNull();
  });
});
