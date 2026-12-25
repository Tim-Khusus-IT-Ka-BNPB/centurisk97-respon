import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createBrowserRouter, RouterProvider } from "react-router";
import { expect, test, vi } from "vitest";
import { envelope as apiEnvelope } from "../../../src/api/envelope";
import type { Nation } from "../../../src/contract/outlook";
import type { Watch } from "../../../src/contract/publicFeed";
import { TextContext } from "../../lib/text";
import { WATCH } from "../../testing/feed";
import { renderPage, text } from "../../testing/render";
import { WatchScreen } from "./WatchScreen";

const NATION: Nation = {
  madeAt: "2026-11-26T06:00:00+07:00",
  version: "2026-11-26T06:00:00+07:00 2026-11-26",
  counts: { awas: 2, siaga: 3, waspada: 1 },
  marks: [],
};
const draw = (load: Parameters<typeof WatchScreen>[0]["load"], nation: Nation | null = null) =>
  renderPage(<WatchScreen load={load} nation={nation} savedAt={{ utc: new Date().toISOString(), zone: "WIB" }} />, {
    path: "/feed",
    entry: "/feed?mode=peringatan",
  });
const regency = (code: string, name: string, province: string, level: 1 | 2 | 3, x = 100) => ({
  regencyCode: code,
  regencyName: name,
  provinceName: province,
  level,
  threats: ["BNJ"],
  at: { x, y: 100 },
});
const ON_WATCH: Watch = {
  volcanoes: null,
  forecast: {
    madeAt: "2026-11-26T06:00:00+07:00",
    regencies: [
      regency("32.01", "Kab. Bogor", "Jawa Barat", 3),
      regency("91.03", "Kab. Jayapura", "Papua", 3, 2200),
      regency("32.04", "Kab. Bandung", "Jawa Barat", 2),
      regency("11.08", "Kab. Aceh Utara", "Aceh", 2),
      regency("32.73", "Kota Bandung", "Jawa Barat", 2),
      { ...regency("99.99", "Kab. Baru", "Papua", 1), at: null },
    ],
  },
};

test("the regencies on watch with their level and threats, and volcanoes by level with how far to keep away", async () => {
  draw({ kind: "watch", watch: WATCH });
  const forecast = within((await screen.findByRole("region", { name: "Status prakiraan 3 hari" })) as HTMLElement);
  const row = forecast.getByRole("link", { name: /Kab\. Aceh Utara/ });
  expect(row.getAttribute("href")).toBe("/info?regency=11.08");
  expect(row.textContent).toContain("Banjir, Longsor");
  expect(forecast.getByText("daerah Siaga").parentElement?.textContent).toBe("1daerah Siaga");
  // The times say whose clock they are by.
  expect(forecast.getByText(/^Prakiraan 26 November 2026, 06\.00 WIB\./)).toBeTruthy();
  expect(screen.getByText(/^Sumber .*, data .* WIB\.$/)).toBeTruthy();
  // What Waspada asks of a reader stands over both lists: it speaks for the one and the other.
  const asks = screen.getByText(/^Waspada berarti bersiap\./);
  expect(asks.compareDocumentPosition(row)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  const volcanoes = within(screen.getByRole("region", { name: "Status gunung api" }));
  expect(
    volcanoes
      .getAllByRole("listitem")
      .slice(0, 4)
      .map((one) => one.textContent),
  ).toEqual(["42Normal", "24Waspada", "2Siaga", "1Awas"]);
  expect(volcanoes.getByText("Gunung Uji")).toBeTruthy();
  expect(volcanoes.getByText(/Jauhi radius 7 km dari kawah/)).toBeTruthy();
  expect(volcanoes.getByText("Ikuti imbauan petugas setempat.")).toBeTruthy();
  expect(volcanoes.getAllByRole("link").map((one) => one.getAttribute("href"))).toEqual([
    "https://magma.esdm.go.id/v1/x",
  ]);
  // The view's own link is marked as the one open.
  expect(screen.getByRole("link", { name: "Peringatan" }).getAttribute("aria-current")).toBe("true");
  expect(screen.getByRole("link", { name: "Kejadian" }).getAttribute("href")).toBe("/feed");
});

test("PVMBG's own advice opens as its points, one sentence to a line, and a farther reach than the radius is told", async () => {
  draw({ kind: "watch", watch: WATCH });
  const volcanoes = within(await screen.findByRole("region", { name: "Status gunung api" }));
  const rows = volcanoes.getAllByRole("listitem").filter((one) => /^(?:Awas|Siaga)Gunung/.test(one.textContent ?? ""));
  const [far, plain, none] = rows as [HTMLElement, HTMLElement, HTMLElement];
  expect(within(far).getByText(/jaraknya lebih jauh/)).toBeTruthy();
  expect(far.querySelector("summary")?.getAttribute("aria-label")).toBe("Baca anjuran lengkap PVMBG, Gunung Uji");
  const points = far.querySelectorAll("ol > li");
  expect([...points].map((point) => [...point.querySelectorAll("p")].map((line) => line.textContent))).toEqual([
    ["Jauhi radius 7 km.", "Pada sektor selatan jauhi sejauh 13 km."],
    ["Waspada hujan abu."],
  ]);
  expect([...far.querySelectorAll("strong")].map((one) => one.textContent)).toEqual(["7 km", "13 km"]);
  expect(far.querySelector("ol")?.lang).toBe("id");
  // One point needs no number.
  expect(plain.querySelector("ol")?.textContent).toBe("Ikuti arahan petugas.");
  expect(within(plain).queryByText(/jaraknya lebih jauh/)).toBeNull();
  expect(none.querySelector("details")).toBeNull();
});

test("the volcanoes, below a long list, are one press away", async () => {
  draw({ kind: "watch", watch: ON_WATCH });
  const way = await screen.findByRole("link", { name: "Status gunung api" });
  const target = document.getElementById((way.getAttribute("href") as string).slice(1));
  expect(target).toBe(screen.getByRole("heading", { name: "Status gunung api" }));
});

test("those at Awas are open; Siaga and Waspada wait closed, by province in the alphabet", async () => {
  draw({ kind: "watch", watch: ON_WATCH });
  const forecast = await screen.findByRole("region", { name: "Status prakiraan 3 hari" });
  const link = (name: RegExp) => within(forecast).getByRole("link", { name });
  expect(link(/Kab\. Bogor/).closest("details")).toBeNull();
  expect(link(/Kab\. Bogor/).textContent).toContain("Jawa Barat");
  const [siaga, waspada] = [...forecast.querySelectorAll<HTMLDetailsElement>("section > div > details")];
  expect([siaga?.open, waspada?.open]).toEqual([false, false]);
  expect([...(siaga?.querySelectorAll("summary") ?? [])].map((one) => one.textContent)).toEqual([
    "3daerah Siaga",
    "Aceh1",
    "Jawa Barat2",
  ]);
  expect(siaga?.contains(link(/Kota Bandung/))).toBe(true);
  expect(waspada?.contains(link(/Kab\. Baru/))).toBe(true);
});

test("Back brings the lists as they were left, open or closed; a new visit finds them closed", async () => {
  // The router of the browser itself, whose history the open lists are kept in.
  history.replaceState(null, "", "/feed");
  const element = (
    <WatchScreen load={{ kind: "watch", watch: ON_WATCH }} savedAt={{ utc: new Date().toISOString(), zone: "WIB" }} />
  );
  const router = createBrowserRouter([
    { path: "/feed", element },
    { path: "/info", element: <p>info</p> },
  ]);
  render(
    <TextContext.Provider value={text}>
      <RouterProvider router={router} />
    </TextContext.Provider>,
  );
  const lists = () => [...document.querySelectorAll<HTMLDetailsElement>("[data-list]")];
  const open = () => lists().flatMap((one) => (one.open ? one.dataset.list : []));
  const press = async (name: string) => {
    const list = lists().find((one) => one.dataset.list === name) as HTMLDetailsElement;
    fireEvent.click(list.querySelector("summary") as HTMLElement);
    await waitFor(() => expect(history.state.usr.open.includes(name)).toBe(list.open));
  };
  const away = () => act(() => router.navigate("/info"));
  const back = async () => {
    act(() => history.back());
    await waitFor(() => expect(lists()).toHaveLength(5));
  };
  expect(open()).toEqual([]);
  await press("2");
  await press("2 Jawa Barat");
  await away();
  // Opened with the page itself, before it is scrolled to where it was; nothing new to write of that.
  const written = vi.spyOn(history, "replaceState");
  await back();
  expect(open()).toEqual(["2", "2 Jawa Barat"]);
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(written).not.toHaveBeenCalled();
  written.mockRestore();
  await press("2 Jawa Barat");
  await away();
  await back();
  expect(open()).toEqual(["2"]);
  // A jump to the volcanoes begins an entry of its own, which is left by a regency's row.
  act(() => location.assign("#watch-volcanoes"));
  await waitFor(() => expect(router.state.location.hash).toBe("#watch-volcanoes"));
  await act(async () => screen.getByRole("link", { name: /Kab\. Bandung/, hidden: true }).click());
  expect(router.state.location.pathname).toBe("/info");
  await back();
  expect([router.state.location.hash, open()]).toEqual(["#watch-volcanoes", ["2"]]);
  await away();
  await act(() => router.navigate("/feed"));
  expect(open()).toEqual([]);
  router.dispose();
});

test("the regency pointed at or reached by key is named on the map, and let go again", async () => {
  draw({ kind: "watch", watch: ON_WATCH }, NATION);
  // The map says when the outlook was made, so the list beside it does not say it again.
  expect(await screen.findByText(/^Prakiraan dibuat 26 November 2026/)).toBeTruthy();
  expect(screen.queryByText(/^Prakiraan 26 November 2026/)).toBeNull();
  const link = (name: RegExp) => screen.getByRole("link", { name });
  const times = (name: string) => screen.getAllByText(name).length;
  expect(times("Kab. Bogor")).toBe(1);
  fireEvent.pointerOver(screen.getByText("Kab. Bogor"));
  expect(times("Kab. Bogor")).toBe(2);
  fireEvent.focus(link(/Kab\. Jayapura/));
  expect([times("Kab. Bogor"), times("Kab. Jayapura")]).toEqual([1, 2]);
  fireEvent.blur(link(/Kab\. Jayapura/));
  expect(times("Kab. Jayapura")).toBe(1);
  fireEvent.pointerOver(screen.getByText("Kab. Bogor"));
  fireEvent.pointerOver(screen.getByRole("heading", { name: "Status prakiraan 3 hari" }));
  expect(times("Kab. Bogor")).toBe(1);
  // One with no place on the map is not marked there.
  fireEvent.focus(link(/Kab\. Baru/));
  expect(times("Kab. Baru")).toBe(1);
  fireEvent.pointerOver(screen.getByText("Kab. Bogor"));
  fireEvent.pointerLeave(screen.getByRole("region", { name: "Status prakiraan 3 hari" }));
  expect(times("Kab. Bogor")).toBe(1);
});

test("nothing on watch says so; a file not read says it cannot be known", async () => {
  draw({
    kind: "watch",
    watch: {
      forecast: { madeAt: WATCH.forecast?.madeAt as string, regencies: [] },
      volcanoes: {
        ...(WATCH.volcanoes as NonNullable<typeof WATCH.volcanoes>),
        counts: [45, 24, 0, 0],
        raised: [],
      },
    },
  });
  expect(await screen.findByText(/Tidak ada kabupaten atau kota/)).toBeTruthy();
  expect(screen.getByText("Tidak ada gunung api berstatus Siaga atau Awas.")).toBeTruthy();
  expect(screen.getAllByText("0").map((one) => one.parentElement?.textContent)).toEqual(["0Siaga", "0Awas"]);
});

test("files not read, a limit, or the service down: each said", async () => {
  const view = draw({ kind: "watch", watch: { forecast: null, volcanoes: null } });
  expect(await screen.findByText(/Prakiraan belum bisa dibaca/)).toBeTruthy();
  expect(screen.getByText("Status gunung api belum bisa dibaca.")).toBeTruthy();
  view.unmount();
  const limited = draw({
    kind: "unavailable",
    envelope: apiEnvelope("limit.address.feed", { params: { limit: 600 } }),
  });
  expect((await screen.findByRole("alert")).textContent).toMatch(/600/);
  limited.unmount();
  draw({ kind: "unavailable", envelope: null });
  expect((await screen.findByRole("alert")).textContent).toBe("Peringatan belum bisa dimuat. Coba lagi sebentar lagi.");
});
