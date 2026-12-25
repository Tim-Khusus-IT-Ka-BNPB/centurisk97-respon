import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement, type FC } from "react";
import { createRoutesStub, redirect, ScrollRestoration, useNavigate } from "react-router";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { envelope } from "../../src/api/envelope";
import type { MissingLoad, MissingVillage } from "../lib/missingTypes";
import { ALL_TEXTS, never } from "../testing/render";
import type { Args } from "../testing/routes";
import MissingRoute, * as missing from "./missing";

// jsdom's form cannot carry a file to a request; that the photo goes too is hooks.test's to prove. The copy stands in
// for one that holds the photo picked, and what becomes of that photo is told in `carried`.
const carried = vi.hoisted(() => ({ photo: null as File | null, sent: [] as unknown[] }));
vi.mock("../lib/uploads", () => ({
  withFilesInMemory: async (form: FormData) => {
    form.delete("photo");
    const { get } = form;
    form.get = (name) => (name === "photo" ? carried.photo : get.call(form, name));
    form.set = (name, value) => void carried.sent.push([name, value]);
    return form;
  },
}));
const preparePhoto = vi.hoisted(() => vi.fn());
vi.mock("../lib/device", async (actual) => ({ ...(await actual<typeof import("../lib/device")>()), preparePhoto }));

const village = (n: number): MissingVillage => ({
  code: `11.08.01.200${n}`,
  name: `Uji ${n}`,
  districtName: "Baktiya",
  regencyName: "Aceh Utara",
});
type Form = Extract<MissingLoad, { kind: "form" }>;
const page = (query: string, search: Form["search"], more: Partial<Form> = {}): Form => ({
  kind: "form",
  texts: ALL_TEXTS,
  query,
  search,
  mine: [],
  sent: false,
  ...more,
});
// What the server reads for an address: two villages for "uji", one for "dua", none for anything else.
const read = (url: URL): MissingLoad => {
  const query = url.searchParams.get("q");
  if (query === null) return page("", { kind: "start" }, { sent: url.searchParams.has("sent") });
  if (query === "uji") return page(query, { kind: "results", villages: [village(1), village(2)] });
  if (query === "dua") return page(query, { kind: "results", villages: [village(3)] });
  return page(query, { kind: "none" });
};

const lostRead = () => Promise.reject(new TypeError("offline"));
let reading: (url: URL) => MissingLoad | Promise<MissingLoad>;
let sending: () => Promise<unknown>;
let reads: string[];
let posts: number;
const scrolled: [string, unknown][] = [];

beforeEach(() => {
  reading = read;
  sending = never;
  carried.photo = null;
  carried.sent.length = 0;
  preparePhoto.mockReset();
  reads = [];
  posts = 0;
  scrolled.length = 0;
  // jsdom draws nothing, so it scrolls nothing.
  window.scrollTo = (...to: unknown[]) => void scrolled.push(["page", to]);
  Element.prototype.scrollIntoView = function (this: Element, how) {
    scrolled.push([this.id, how]);
  };
});

const Nothing = () => null;
let go: ReturnType<typeof useNavigate>;
function Shown(props: object) {
  go = useNavigate();
  return (
    <>
      {createElement(MissingRoute as unknown as FC<object>, props)}
      <ScrollRestoration />
    </>
  );
}

// The page as the browser runs it, its server answering as each test says.
async function open(entry: string) {
  const Stub = createRoutesStub([
    {
      path: "/missing",
      Component: Shown,
      loader: ({ request }) =>
        missing.clientLoader({
          request,
          serverLoader: async () => {
            reads.push(new URL(request.url).search);
            return reading(new URL(request.url));
          },
        } as Args),
      action: ({ request }) =>
        missing.clientAction({
          request,
          serverAction: () => {
            posts += 1;
            return sending();
          },
        } as Args),
      shouldRevalidate: missing.shouldRevalidate,
      HydrateFallback: Nothing,
    },
    { path: "*", Component: Nothing },
  ]);
  const view = render(<Stub initialEntries={[entry]} />);
  await screen.findByRole("heading", { level: 1, name: "Lapor orang hilang" });
  // The router puts a page just opened at its top once it stands.
  await act(async () => undefined);
  scrolled.length = 0;
  return view;
}

const box = () => screen.getByRole("searchbox") as HTMLInputElement;
const person = () => screen.getByLabelText("Nama lengkap") as HTMLInputElement;
const photo = () => screen.getByLabelText(/^Foto orang yang dicari/) as HTMLInputElement;
const picture = new File(["foto"], "foto.jpg", { type: "image/jpeg" });
const look = (words: string) => {
  fireEvent.change(box(), { target: { value: words } });
  fireEvent.click(screen.getByRole("button", { name: "Cari desa" }));
};
const fill = () => {
  fireEvent.change(person(), { target: { value: "Uji Hilang" } });
  fireEvent.change(photo(), { target: { files: [picture] } });
};
const send = () => fireEvent.click(screen.getByRole("button", { name: "Kirim laporan orang hilang" }));
const refusal = (fields: string[]) => ({
  ...envelope("request.invalidFields"),
  fields: fields.map((fieldId) => ({ fieldId, copyKey: "fieldError.missing.choose", params: {} })),
});

describe("the village search", () => {
  test("says it is looking, then moves to the villages found", async () => {
    await open("/missing");
    let answer = (_: MissingLoad) => {};
    reading = () => new Promise((resolve) => (answer = resolve));
    look("uji");
    expect(await screen.findByRole("button", { name: "Memuat..." })).toBeTruthy();
    expect(scrolled).toEqual([]);
    await act(async () => answer(read(new URL("http://x/missing?q=uji"))));
    const heading = await screen.findByText("Pilih desa atau kelurahan");
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(scrolled).toEqual([["missing-villages", { block: "start" }]]);
    // The same words asked again move there again.
    box().focus();
    reading = read;
    look("uji");
    await waitFor(() => expect(scrolled).toHaveLength(2));
    expect(document.activeElement).toBe(heading);
  });

  test("says it is looking for the word the page was opened with too, with nothing typed", async () => {
    await open("/missing?q=uji");
    reading = never;
    fireEvent.click(screen.getByRole("button", { name: "Cari desa" }));
    expect(await screen.findByRole("button", { name: "Memuat..." })).toBeTruthy();
  });

  test("put right while the first is looked for is asked for at once, and what is typed stays", async () => {
    await open("/missing");
    const answers: ((_: MissingLoad) => void)[] = [];
    reading = () => new Promise((resolve) => answers.push(resolve));
    look("uji");
    await screen.findByRole("button", { name: "Memuat..." });
    box().focus();
    fireEvent.change(box(), { target: { value: "dua" } });
    fireEvent.click(await screen.findByRole("button", { name: "Cari desa" }));
    await screen.findByRole("button", { name: "Memuat..." });
    await act(async () => answers.at(-1)?.(read(new URL("http://x/missing?q=dua"))));
    expect(await screen.findByLabelText("Uji 3, Baktiya, Aceh Utara")).toBeTruthy();
    expect([box().value, reads.at(-1)]).toEqual(["dua", "?q=dua"]);
  });

  test("that finds nothing moves to its line, the field ready, and leaves the form as it was filled", async () => {
    await open("/missing?q=uji");
    fill();
    fireEvent.click(screen.getByLabelText("Uji 2, Baktiya, Aceh Utara"));
    // Told aloud from a place in the page before there is anything to say, or nothing would be.
    const said = screen.getByRole("status");
    expect(said.childNodes).toHaveLength(0);
    look("zzqqxx");
    const told = await within(said).findByText(/^Desa tidak ditemukan/);
    await waitFor(() => expect(scrolled).toEqual([["missing-said", { block: "center" }]]));
    expect(document.activeElement).toBe(box());
    expect(box().getAttribute("aria-describedby")).toBe("missing-q-hint missing-said");
    expect(person().value).toBe("Uji Hilang");
    expect(photo().files?.[0]).toBe(picture);
    expect((screen.getByLabelText("Uji 2, Baktiya, Aceh Utara") as HTMLInputElement).checked).toBe(true);
    // The same answer to another word is told again.
    look("zzqqx");
    await waitFor(() => expect(told.isConnected).toBe(false));
    expect(within(said).getByText(/^Desa tidak ditemukan/)).toBeTruthy();
    // The next one found takes the place of the villages before, and nothing else.
    look("dua");
    expect(((await screen.findByLabelText("Uji 3, Baktiya, Aceh Utara")) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByLabelText("Uji 2, Baktiya, Aceh Utara")).toBeNull();
    expect(person().value).toBe("Uji Hilang");
  });

  test("that does not come back leaves the form too, and says the search cannot be used", async () => {
    await open("/missing?q=uji");
    fill();
    // As the service worker answers a read with no signal: an order to load the page whole.
    reading = () => Promise.reject(redirect("/missing?q=dua", { headers: { "X-Remix-Reload-Document": "yes" } }));
    look("dua");
    expect(await screen.findByText(/^Pencarian desa sedang tidak bisa dipakai/)).toBeTruthy();
    expect(box().value).toBe("dua");
    expect(person().value).toBe("Uji Hilang");
    expect(screen.getByLabelText("Uji 2, Baktiya, Aceh Utara")).toBeTruthy();
  });

  test("after Back the field names the search whose villages are shown", async () => {
    await open("/missing?q=uji");
    look("dua");
    await screen.findByLabelText("Uji 3, Baktiya, Aceh Utara");
    expect(box().value).toBe("dua");
    // The answer is brought on screen a moment after it is drawn.
    await waitFor(() => expect(scrolled).toHaveLength(1));
    scrolled.length = 0;
    await act(async () => go(-1));
    expect(await screen.findByLabelText("Uji 1, Baktiya, Aceh Utara")).toBeTruthy();
    expect(box().value).toBe("uji");
    // Back puts the page where it was: it is not a search.
    expect(scrolled).toEqual([["page", [0, 0]]]);
  });
});

describe("a report sent", () => {
  test("carries the photo drawn smaller, or as it is where this phone cannot draw it", async () => {
    await open("/missing?q=dua");
    fill();
    // What the form holds with no photo picked.
    for (const [photo, drawn] of [
      [new File([], ""), async () => new Uint8Array([9])],
      [picture, async () => null],
      [picture, () => Promise.reject(new Error("no canvas"))],
      [picture, async () => new Uint8Array([9, 9])],
    ] as const) {
      carried.photo = photo;
      preparePhoto.mockImplementation(drawn);
      const before = posts;
      sending = async () => ({ envelope: refusal(["name"]), typed: {} });
      send();
      await waitFor(() => expect(posts).toBe(before + 1));
      await screen.findByRole("button", { name: "Kirim laporan orang hilang" });
    }
    expect(preparePhoto).toHaveBeenCalledTimes(3);
    const [name, small] = carried.sent[0] as [string, File];
    expect([carried.sent.length, name, small.name, small.type, small.size]).toEqual([
      1,
      "photo",
      "foto.jpg",
      "image/jpeg",
      2,
    ]);
  });

  test("says it is on its way, and a second press sends nothing", async () => {
    await open("/missing?q=dua");
    fill();
    send();
    send();
    const busy = await screen.findByRole("button", { name: "Mengirim..." });
    fireEvent.click(busy);
    fireEvent.submit(person().form as HTMLFormElement);
    await act(async () => undefined);
    expect(posts).toBe(1);
  });

  test("that does not get through keeps the whole form, the photo too, and says so by the button", async () => {
    await open("/missing?q=dua");
    fill();
    sending = lostRead;
    // Nothing else could be read either.
    reading = lostRead;
    send();
    const line = await screen.findByText("Belum tersimpan. Periksa sambungan internet, lalu coba lagi.");
    const told = document.getElementById("missing-failed") as HTMLElement;
    expect(told.contains(line)).toBe(true);
    expect(told.nextElementSibling).toBe(screen.getByRole("button", { name: "Kirim laporan orang hilang" }));
    await waitFor(() => expect(document.activeElement).toBe(told));
    expect(person().value).toBe("Uji Hilang");
    expect(photo().files?.[0]).toBe(picture);
    expect(reads).toEqual(["?q=dua"]);
    // Lost once more, it is said once more, and not while it is on its way.
    person().focus();
    let lose = () => {};
    sending = () =>
      new Promise((_, reject) => {
        lose = () => reject(new TypeError("Failed to fetch"));
      });
    send();
    await waitFor(() => expect(posts).toBe(2));
    await waitFor(() => expect(told.className).toContain("invisible"));
    await act(async () => lose());
    expect(told.className).not.toContain("invisible");
    await waitFor(() => expect(document.activeElement).toBe(told));
  });

  test("that is refused goes to the first wrong field, or to what is said by the button", async () => {
    await open("/missing?q=uji");
    fill();
    sending = async () => ({ envelope: refusal(["waitPlace", "sex", "relation"]), typed: {} });
    send();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Anak")));
    sending = async () => ({ envelope: refusal(["name", "villageCode"]), typed: {} });
    send();
    const first = screen.getByLabelText("Uji 1, Baktiya, Aceh Utara");
    await waitFor(() => expect(document.activeElement).toBe(first));
    expect(person().value).toBe("Uji Hilang");
    sending = async () => ({ envelope: envelope("missing.tooMany"), typed: {} });
    send();
    await waitFor(() => expect(document.activeElement?.id).toBe("missing-failed"));
    expect(document.activeElement?.textContent).toMatch(/^Nomor ini sudah mengirim 5 laporan/);
  });

  test("that is taken is said in the form's place, though the page after it does not come", async () => {
    for (const after of [read, lostRead]) {
      const view = await open("/missing?q=dua");
      fill();
      sending = () => Promise.reject(redirect("/missing?sent=1", 303));
      reading = after;
      send();
      const heading = await screen.findByRole("heading", { name: "Laporan orang hilang terkirim" });
      await waitFor(() => expect(document.activeElement).toBe(heading));
      expect(screen.queryByRole("button", { name: "Kirim laporan orang hilang" })).toBeNull();
      expect(screen.queryByText(/^Pencarian desa sedang tidak bisa dipakai/)).toBeNull();
      expect(box().value).toBe("");
      // The next report starts empty.
      reading = read;
      look("dua");
      await screen.findByLabelText("Uji 3, Baktiya, Aceh Utara");
      expect(person().value).toBe("");
      view.unmount();
    }
  });
});

test("opened for the first time, a page that does not come is no form to keep", async () => {
  const asked = { request: new Request("http://x/missing"), serverLoader: lostRead } as Args;
  await expect(missing.clientLoader(asked)).rejects.toThrow("offline");
  // Nor after the page was left, or while it asks who reports first.
  const form = await open("/missing?q=uji");
  form.unmount();
  await expect(missing.clientLoader(asked)).rejects.toThrow("offline");
  reading = () => ({ kind: "whoFirst", texts: ALL_TEXTS });
  await open("/missing");
  await expect(missing.clientLoader(asked)).rejects.toThrow("offline");
});

test("a report has two minutes to get through, for a photo on a weak signal", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const body = new FormData();
    body.set("name", "Uji Hilang");
    let ended = false;
    const answer = await new Promise<{ came: Promise<unknown> }>((begun) => {
      const came = missing.clientAction({
        request: new Request("http://x/missing", { method: "POST", body }),
        serverAction: () => {
          begun({ came });
          return never();
        },
      } as Args);
      void came.then(() => (ended = true));
    });
    await vi.advanceTimersByTimeAsync(119_000);
    expect(ended).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await answer.came).toEqual({ envelope: null, typed: { name: ["Uji Hilang"] }, networkLost: true });
  } finally {
    vi.useRealTimers();
  }
});
