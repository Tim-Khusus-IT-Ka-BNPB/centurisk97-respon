import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createRoutesStub, useLoaderData } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Nation } from "../../../src/contract/outlook";
import { TextContext } from "../../lib/text";
import { OUTLOOK } from "../../testing/outlook";
import { never, renderPage, text } from "../../testing/render";
import { type InfoLoad, InfoScreen } from "./InfoScreen";

const SAVED = { utc: new Date().toISOString(), zone: "WIB" as const };
// The country's three days, as the page beside the search draws them.
const NATION: Nation = {
  madeAt: "2026-12-19T14:16:55+07:00",
  version: "2026-12-19T14:16:55+07:00 2026-12-19",
  counts: { awas: 1, siaga: 2, waspada: 3 },
  marks: [{ code: "11.08", name: "Kab. Uji", level: 3, threats: ["BNJ"], x: 100, y: 100, label: null }],
};
const OUTLOOK_LOAD = { kind: "outlook", code: "11.08", outlook: OUTLOOK } as const;
const draw = (load: InfoLoad) => renderPage(<InfoScreen load={load} savedAt={SAVED} />, { path: "/info" });
// The page as its route draws it, what it reads changing under it.
const Info = () => (
  <TextContext.Provider value={text}>
    <InfoScreen load={useLoaderData<InfoLoad | undefined>() ?? { kind: "start", query: "" }} savedAt={SAVED} />
  </TextContext.Provider>
);
const phones = () =>
  screen
    .getAllByRole("link")
    .flatMap((link) => link.getAttribute("href") ?? [])
    .filter((href) => href.startsWith("tel:"));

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

  test("with no BPBD of its own and no threat: 112 and 117 alone, and nothing to prepare for", async () => {
    const days = OUTLOOK.days.map((day) => ({ ...day, threats: [] }));
    draw({ ...OUTLOOK_LOAD, outlook: { ...OUTLOOK, days, contact: { level: "national" } } });
    expect(await screen.findByRole("heading", { name: "Nomor yang bisa ditelepon" })).toBeTruthy();
    expect(phones()).toEqual(["tel:112", "tel:117"]);
    expect(screen.queryByText("Yang perlu disiapkan")).toBeNull();
  });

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
    const Stub = createRoutesStub([
      {
        path: "/info",
        Component: Info,
        loader: ({ request }) => {
          const { searchParams } = new URL(request.url);
          if (searchParams.has("regency")) return OUTLOOK_LOAD;
          return searchParams.has("q") ? { kind: "results", query: "aceh", regencies } : { kind: "start", query: "" };
        },
      },
    ]);
    render(<Stub initialEntries={["/info"]} />);
    const field = await screen.findByRole("searchbox");
    expect(document.activeElement).toBe(document.body);
    fireEvent.change(field, { target: { value: "aceh" } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    const found = await screen.findByRole("heading", { level: 2, name: "Pilih kabupaten atau kota" });
    expect(document.activeElement).toBe(found);
    fireEvent.click(screen.getByRole("link", { name: "Kab. Aceh Utara, Aceh" }));
    const place = await screen.findByRole("heading", { level: 1, name: "Kab. Aceh Utara" });
    expect(document.activeElement).toBe(place);
  });

  test.each([
    [{ kind: "results", query: "zzz", regencies: [] }, 'Tidak ada wilayah yang cocok dengan "zzz".'],
    [{ kind: "short", query: "ab" }, "Ketik paling sedikit 3 huruf."],
    [{ kind: "unavailable", query: "" }, "Prakiraan belum bisa dibuka sekarang."],
    [{ kind: "none", query: "" }, "Belum ada prakiraan untuk kabupaten atau kota ini."],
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
      "pencarian tempat dari jaringan ini dibatasi 60 per jam",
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
  });
});

// The server's render of the page: what a phone with no script receives.
const Served = () => (
  <TextContext.Provider value={text}>
    <InfoScreen load={{ kind: "start", query: "" }} savedAt={SAVED} />
  </TextContext.Provider>
);

describe("the phone's place opens its regency", () => {
  afterEach(() => vi.unstubAllGlobals());
  const geolocation = (outcome: { readonly lat: number } | { readonly code: number }) =>
    vi.stubGlobal("navigator", {
      ...navigator,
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
