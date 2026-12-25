import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { makeText } from "../../../src/copy/text";
import type { PushBrowser } from "../../lib/push";
import { TextContext } from "../../lib/text";
import { PAGE_TEXTS, pickTexts } from "../../lib/texts.server";
import { never, renderPage } from "../../testing/render";
import { WarningPanel } from "./WarningPanel";

const PHONE = {
  endpoint: "https://fcm.googleapis.com/fcm/send/uji",
  keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
};
const KEY = `B${"A".repeat(86)}`;
const ON = { districts: [{ code: "11.08.01", name: "Baktiya" }], hazards: 3, threshold: 2 };
const SEARCH = {
  items: [
    {
      level: "village",
      code: "11.08.02.2001",
      name: "Uji",
      districtName: "Lhoksukon",
      regencyName: "Aceh Utara",
      provinceName: "Aceh",
    },
    {
      level: "district",
      code: "11.08.01",
      name: "Baktiya",
      districtName: null,
      regencyName: "Aceh Utara",
      provinceName: "Aceh",
    },
  ],
  total: 2,
  cut: false,
  dataDate: "2026-11-01",
};

type Routes = Record<string, { status: number; body?: unknown }>;
const calls: { url: string; init: RequestInit | undefined }[] = [];
function answer(routes: Routes) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const found = routes[`${init?.method ?? "GET"} ${url.split("?")[0]}`] ?? { status: 503, body: {} };
      return new Response(found.body === undefined ? null : JSON.stringify(found.body), { status: found.status });
    }),
  );
}

const stop = vi.fn(async () => true);
const fakePush = (over: Partial<PushBrowser> & { subscribed?: boolean } = {}): PushBrowser => {
  let subscribed = over.subscribed ?? false;
  return {
    supported: async () => true,
    denied: () => false,
    current: async () => (subscribed ? { phone: PHONE, stop } : null),
    subscribe: async () => {
      subscribed = true;
      return { phone: PHONE, stop };
    },
    ...over,
  };
};

// Answers that come when the test lets them, by the address asked.
function later() {
  const waiting: { url: string; give: (body: unknown, status?: number) => Promise<void> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Promise<Response>((resolve) => {
        const give = (body: unknown, status = 200) =>
          act(async () => resolve(new Response(JSON.stringify(body), { status })));
        waiting.push({ url, give });
      });
    }),
  );
  return (part: string) => waiting.findLast(({ url }) => url.includes(part)) as (typeof waiting)[number];
}
const place = (code: string, name: string) => ({ ...SEARCH.items[1], code, name });
const four = { ...SEARCH, items: ["01", "02", "03", "04"].map((n) => place(`11.08.${n}`, `D${n}`)) };
const field = () => screen.getByRole("searchbox", { name: "Cari kecamatan atau desa" }) as HTMLInputElement;
const look = (word: string) => {
  fireEvent.change(field(), { target: { value: word } });
  fireEvent.click(screen.getByRole("button", { name: "Cari" }));
};
const ask = async () => fireEvent.click(await screen.findByRole("button", { name: "Nyalakan peringatan" }));
const save = () => fireEvent.click(screen.getByRole("button", { name: "Nyalakan peringatan" }));
const row = async (name: string) =>
  within((await screen.findByText(`Kec. ${name}, Aceh Utara`)).closest("li") as HTMLElement).getByRole("button");
const legend = () => screen.getByText(/^Kecamatan dipilih/);
const KEYED = { "GET /api/warnings/key": { status: 200, body: { publicKey: KEY } } };

// Only the words the page is given, so a part that needs another fails here.
const draw = (push: PushBrowser) =>
  renderPage(
    <TextContext.Provider value={makeText(pickTexts(PAGE_TEXTS.info))}>
      <WarningPanel push={push} />
    </TextContext.Provider>,
    { path: "/info" },
  );
const sentBody = (method: string, path: string) =>
  JSON.parse(calls.find((call) => call.init?.method === method && call.url === path)?.init?.body as string);

afterEach(() => {
  calls.length = 0;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("warnings to this phone", () => {
  test("a phone picks a district by search, a hazard less and a level, and is warned", async () => {
    answer({
      "GET /api/warnings/key": { status: 200, body: { publicKey: KEY } },
      "GET /api/places/search": { status: 200, body: SEARCH },
      "PUT /api/warnings": { status: 200, body: ON },
    });
    draw(fakePush());
    // One button until it is pressed; its questions can be put away again.
    fireEvent.click(await screen.findByRole("button", { name: "Nyalakan peringatan" }));
    // The button pressed is gone each time, so the focus is led on.
    expect(document.activeElement).toBe(screen.getByRole("form", { name: "Peringatan ke ponsel ini" }));
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Peringatan ke ponsel ini" }));
    fireEvent.click(screen.getByRole("button", { name: "Nyalakan peringatan" }));
    fireEvent.click(screen.getByRole("button", { name: "Nyalakan peringatan" }));
    // Said over the field it wants, and the focus goes there.
    expect(await screen.findByText("Pilih paling sedikit satu kecamatan.")).toBeTruthy();
    expect(document.activeElement).toBe(field());
    expect(document.getElementById(field().getAttribute("aria-describedby") as string)?.textContent).toBe(
      "Pilih paling sedikit satu kecamatan.",
    );
    fireEvent.change(screen.getByRole("searchbox", { name: "Cari kecamatan atau desa" }), {
      target: { value: "aceh" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Cari" }));
    const add = await row("Lhoksukon");
    const rows = () => [...(add.closest("ul") as HTMLElement).children].map((one) => one.textContent);
    // One found by a village in it says which; the kecamatan of the name itself is there once.
    const village = "Kec. Lhoksukon, Aceh UtaraDesa atau kelurahan Uji";
    expect(rows()).toEqual([`${village}Tambah`, "Kec. Baktiya, Aceh UtaraTambah"]);
    add.focus();
    fireEvent.click(add);
    // The row pressed says so itself, and a second press neither adds it again nor takes it off.
    expect([add.textContent, add.ariaDisabled, document.activeElement]).toEqual(["dipilih", "true", add]);
    fireEvent.click(add);
    expect(screen.getByText("Kecamatan dipilih, 1 dari 3")).toBeTruthy();
    // What it adds comes under the list, which stays where it was under the finger.
    expect(add.compareDocumentPosition(screen.getByRole("button", { name: "Hapus Kec. Lhoksukon" }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(screen.queryByText("Pilih paling sedikit satu kecamatan.")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Asap" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Angin kencang" }));
    fireEvent.click(screen.getByRole("radio", { name: "Siaga" }));
    fireEvent.click(screen.getByRole("button", { name: "Nyalakan peringatan" }));
    expect(await screen.findByText("Peringatan menyala untuk Baktiya, mulai tingkat Siaga.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Peringatan ke ponsel ini" }));
    expect(sentBody("PUT", "/api/warnings")).toEqual({
      ...PHONE,
      districts: ["11.08.02"],
      hazards: 3,
      threshold: 2,
    });
  });

  test("with no hazard ticked it says so and sends nothing", async () => {
    answer({
      "GET /api/warnings/key": { status: 200, body: { publicKey: KEY } },
      "POST /api/warnings/status": { status: 200, body: ON },
    });
    draw(fakePush({ subscribed: true }));
    fireEvent.click(await screen.findByRole("button", { name: "Ubah" }));
    for (const name of ["Banjir", "Tanah longsor"]) fireEvent.click(screen.getByRole("checkbox", { name }));
    fireEvent.click(screen.getByRole("button", { name: "Simpan perubahan" }));
    expect(await screen.findByText("Pilih paling sedikit satu jenis ancaman.")).toBeTruthy();
    expect(calls.some((call) => call.init?.method === "PUT")).toBe(false);
    const flood = screen.getByRole("checkbox", { name: "Banjir" });
    expect(document.activeElement).toBe(flood);
    // Put right, it is said no more.
    fireEvent.click(flood);
    expect(screen.queryByText("Pilih paling sedikit satu jenis ancaman.")).toBeNull();
  });

  test("a phone already warned sees what of, changes it, cancels, and stops", async () => {
    answer({
      "GET /api/warnings/key": { status: 200, body: { publicKey: KEY } },
      "POST /api/warnings/status": { status: 200, body: ON },
      "POST /api/warnings/stop": { status: 204 },
    });
    draw(fakePush({ subscribed: true }));
    expect(await screen.findByText("Peringatan menyala untuk Baktiya, mulai tingkat Siaga.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ubah" }));
    expect(screen.getByRole("button", { name: "Hapus Kec. Baktiya" })).toBeTruthy();
    expect((screen.getByRole("radio", { name: "Siaga" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("checkbox", { name: "Asap" }) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Hapus Kec. Baktiya" }));
    expect(screen.getByText("Kecamatan dipilih, 0 dari 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    fireEvent.click(await screen.findByRole("button", { name: "Matikan peringatan" }));
    expect(await screen.findByText("Peringatan dimatikan untuk ponsel ini.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Peringatan ke ponsel ini" }));
    expect(stop).toHaveBeenCalled();
    expect(sentBody("POST", "/api/warnings/stop")).toEqual({ endpoint: PHONE.endpoint });
    expect(screen.getByRole("button", { name: "Nyalakan peringatan" })).toBeTruthy();
  });

  test("a phone subscribed but warned of nothing picks again; one whose subscription went stops at once", async () => {
    answer({
      "GET /api/warnings/key": { status: 200, body: { publicKey: KEY } },
      "POST /api/warnings/status": { status: 200, body: { districts: [], hazards: null, threshold: null } },
    });
    const view = draw(fakePush({ subscribed: true }));
    expect(await screen.findByRole("button", { name: "Nyalakan peringatan" })).toBeTruthy();
    view.unmount();
    answer({
      "GET /api/warnings/key": { status: 200, body: { publicKey: KEY } },
      "POST /api/warnings/status": { status: 200, body: ON },
    });
    let gone = false;
    draw(fakePush({ subscribed: true, current: async () => (gone ? null : { phone: PHONE, stop }) }));
    await screen.findByText("Peringatan menyala untuk Baktiya, mulai tingkat Siaga.");
    gone = true;
    calls.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Matikan peringatan" }));
    expect(await screen.findByText("Peringatan dimatikan untuk ponsel ini.")).toBeTruthy();
    expect(calls.some((call) => call.url.endsWith("/warnings/stop"))).toBe(false);
  });

  test("warnings shut between opening and saving: not saved, and said so", async () => {
    let keyed = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        keyed += url.endsWith("/warnings/key") ? 1 : 0;
        const body = url.endsWith("/warnings/key") ? { publicKey: keyed === 1 ? KEY : null } : ON;
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );
    draw(fakePush({ subscribed: true }));
    fireEvent.click(await screen.findByRole("button", { name: "Ubah" }));
    fireEvent.click(screen.getByRole("button", { name: "Simpan perubahan" }));
    expect(await screen.findByText(/^Belum tersimpan/)).toBeTruthy();
  });

  test("three districts at most", async () => {
    answer({
      "GET /api/warnings/key": { status: 200, body: { publicKey: KEY } },
      "POST /api/warnings/status": {
        status: 200,
        body: { ...ON, districts: ["01", "02", "03"].map((n) => ({ code: `11.08.${n}`, name: `D${n}` })) },
      },
    });
    draw(fakePush({ subscribed: true }));
    fireEvent.click(await screen.findByRole("button", { name: "Ubah" }));
    expect(screen.getByText("Sudah 3 kecamatan. Hapus satu untuk menambah yang lain.")).toBeTruthy();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  test("a stop or a save that does not reach the service says so", async () => {
    answer({
      "GET /api/warnings/key": { status: 200, body: { publicKey: KEY } },
      "POST /api/warnings/status": { status: 200, body: ON },
    });
    draw(fakePush({ subscribed: true }));
    fireEvent.click(await screen.findByRole("button", { name: "Matikan peringatan" }));
    expect(await screen.findByText(/^Belum tersimpan/)).toBeTruthy();
    expect(screen.getByText("Peringatan menyala untuk Baktiya, mulai tingkat Siaga.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ubah" }));
    fireEvent.click(screen.getByRole("button", { name: "Simpan perubahan" }));
    expect(await screen.findByText(/^Belum tersimpan/)).toBeTruthy();
    expect(calls.some((call) => call.init?.method === "PUT")).toBe(true);
  });

  test("leave refused when asked: it says how to allow it", async () => {
    answer({ "GET /api/warnings/key": { status: 200, body: { publicKey: KEY } } });
    let denied = false;
    draw(
      fakePush({
        denied: () => denied,
        subscribe: async () => {
          denied = true;
          return null;
        },
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Nyalakan peringatan" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ab" } });
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "a" });
    expect(screen.queryByText("Ketik paling sedikit 3 huruf.")).toBeNull();
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Enter" });
    expect(screen.getByRole("status").textContent).toBe("Ketik paling sedikit 3 huruf.");
    expect(document.activeElement).toBe(field());
    expect(calls.some((call) => call.url.startsWith("/api/places"))).toBe(false);
    answer({
      "GET /api/warnings/key": { status: 200, body: { publicKey: KEY } },
      "GET /api/places/search": { status: 200, body: SEARCH },
    });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "baktiya" } });
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Enter" });
    fireEvent.click(await row("Baktiya"));
    fireEvent.click(screen.getByRole("button", { name: "Nyalakan peringatan" }));
    // Beside the button pressed, which keeps the focus.
    const button = screen.getByRole("button", { name: "Menyimpan..." });
    button.focus();
    const refused = await screen.findByText(/^Izin notifikasi untuk situs ini ditolak/);
    expect(refused.compareDocumentPosition(button)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByRole("radio", { name: "Awas" }).compareDocumentPosition(refused)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect([button.textContent, document.activeElement]).toEqual(["Nyalakan peringatan", button]);
    // Put away, the refusal goes with the form.
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    expect(screen.queryByText(/^Izin notifikasi/)).toBeNull();
  });

  test.each([
    [
      "no push in this browser",
      fakePush({ supported: async () => false }),
      { "GET /api/warnings/key": { status: 200, body: { publicKey: KEY } } },
      /^Peramban ini belum bisa/,
    ],
    [
      "notifications refused before",
      fakePush({ denied: () => true }),
      { "GET /api/warnings/key": { status: 200, body: { publicKey: KEY } } },
      /^Izin notifikasi/,
    ],
  ] as const)("%s: it says so", async (_why, push, routes, words) => {
    answer(routes as Routes);
    draw(push);
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Nyalakan peringatan" })).toBeNull();
  });

  test.each([
    ["shut", { status: 200, body: { publicKey: null } }],
    ["not read", { status: 503, body: {} }],
  ] as const)("warnings this service cannot send (%s) are not offered at all", async (_why, key) => {
    const supported = vi.fn(async () => true);
    answer({ "GET /api/warnings/key": key } as Routes);
    const { container } = draw(fakePush({ supported }));
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.textContent).toBe("");
    expect(supported).not.toHaveBeenCalled();
  });

  test("a search that finds nothing says none match, one out of reach or over its limit says that", async () => {
    answer({ ...KEYED, "GET /api/places/search": { status: 200, body: { ...SEARCH, items: [] } } });
    draw(fakePush());
    await ask();
    look("zzzz");
    expect(await screen.findByText("Tidak ada kecamatan yang cocok. Periksa ejaannya.")).toBeTruthy();
    answer(KEYED);
    look("baktiya");
    expect(await screen.findByText(/^Pencarian wilayah belum bisa dijangkau sekarang/)).toBeTruthy();
    const limit = {
      error: { code: "limit.address.searches", copyKey: "limit.address.searches", params: { limit: 60 } },
      retryAt: null,
    };
    answer({ ...KEYED, "GET /api/places/search": { status: 429, body: limit } });
    look("baktiya");
    const limited = await screen.findByText(/pencarian tempat dari jaringan ini dibatasi 60 per jam/);
    // Nobody writes a report here.
    expect(limited.textContent).not.toContain("Laporan");
  });

  test("while it searches the button says so and the list before is gone; only the last word's answer shows", async () => {
    const asked = later();
    draw(fakePush());
    await waitFor(() => expect(asked("key")).toBeTruthy());
    await asked("key").give({ publicKey: KEY });
    await ask();
    look("lamongan");
    const first = asked("lamongan");
    const button = screen.getByRole("button", { name: "Memuat..." });
    // Pressed again it asks nothing more.
    fireEvent.click(button);
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(calls.filter(({ url }) => url.includes("search"))).toHaveLength(1);
    const shown = vi.spyOn(Element.prototype, "scrollIntoView");
    look("pontianak");
    expect(shown).not.toHaveBeenCalled();
    await asked("pontianak").give({ ...SEARCH, items: [place("61.71.01", "Pontianak")] });
    // The answer is brought on the screen, from under the phone's bar.
    expect((shown.mock.contexts as Element[]).map((one) => one.contains(field()))).toEqual([true]);
    shown.mockRestore();
    await first.give({ ...SEARCH, items: [place("35.24.01", "Lamongan")] });
    expect(await row("Pontianak")).toBeTruthy();
    expect(screen.queryByText(/Kec\. Lamongan/)).toBeNull();
    look("babat");
    expect(screen.queryByText(/Kec\. Pontianak/)).toBeNull();
  });

  test("the button of a kecamatan taken off, or of the third added, is gone: the focus goes to the chosen ones", async () => {
    answer({ ...KEYED, "GET /api/places/search": { status: 200, body: four } });
    draw(fakePush());
    await ask();
    look("baktiya");
    for (const name of ["D01", "D02"]) fireEvent.click(await row(name));
    expect(document.activeElement).not.toBe(legend());
    fireEvent.click(await row("D03"));
    expect([legend().textContent, document.activeElement]).toEqual(["Kecamatan dipilih, 3 dari 3", legend()]);
    screen.getByRole("radio", { name: "Awas" }).focus();
    fireEvent.click(screen.getByRole("button", { name: "Hapus Kec. D02" }));
    expect([legend().textContent, document.activeElement]).toEqual(["Kecamatan dipilih, 2 dari 3", legend()]);
    // The list is there again, each row as it stands.
    expect([(await row("D01")).textContent, (await row("D02")).textContent]).toEqual(["dipilih", "Tambah"]);
  });

  test("while it is saved and while it is turned off the button says so, and nothing else can be pressed", async () => {
    const asked = later();
    draw(fakePush());
    await waitFor(() => expect(asked("key")).toBeTruthy());
    await asked("key").give({ publicKey: KEY });
    await ask();
    look("baktiya");
    await asked("search").give(SEARCH);
    fireEvent.click(await row("Baktiya"));
    save();
    const saving = screen.getByRole("button", { name: "Menyimpan..." });
    fireEvent.click(saving);
    expect((screen.getByRole("button", { name: "Batal" }) as HTMLButtonElement).disabled).toBe(true);
    await asked("key").give({ publicKey: KEY });
    await asked("/warnings").give(ON);
    expect(calls.filter(({ init }) => init?.method === "PUT")).toHaveLength(1);
    fireEvent.click(await screen.findByRole("button", { name: "Matikan peringatan" }));
    expect(screen.getByRole("button", { name: "Menyimpan..." })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Ubah" }) as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(asked("stop")).toBeTruthy());
    await asked("stop").give({});
    expect(await screen.findByText("Peringatan dimatikan untuk ponsel ini.")).toBeTruthy();
  });

  test("a browser that breaks off, and a line that brings no answer, end as not saved", async () => {
    answer({ ...KEYED, "GET /api/places/search": { status: 200, body: SEARCH } });
    draw(fakePush({ subscribe: () => Promise.reject(new DOMException("no push service", "AbortError")) }));
    await ask();
    look("baktiya");
    fireEvent.click(await row("Baktiya"));
    save();
    expect(await screen.findByText(/^Belum tersimpan/)).toBeTruthy();
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(never));
    save();
    expect(screen.queryByText(/^Belum tersimpan/)).toBeNull();
    await act(async () => void (await vi.advanceTimersByTimeAsync(15_000)));
    expect(screen.getByText(/^Belum tersimpan/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Nyalakan peringatan" })).toBeTruthy();
  });
});
