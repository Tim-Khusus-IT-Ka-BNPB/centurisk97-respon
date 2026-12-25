import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createBrowserRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import type { FeedEntry } from "../../../src/contract/publicFeed";
import { TextContext } from "../../lib/text";
import { FEED_ALONE, FEED_ENTRY } from "../../testing/feed";
import { renderPage, text } from "../../testing/render";
import { feedQuery } from "./FeedFilters";
import { FeedScreen, ringsOf } from "./FeedScreen";

const SAVED = { utc: new Date().toISOString(), zone: "WIB" as const };

vi.mock("./FeedMap", () => ({
  FeedMap: ({ pointed }: { pointed: string | null }) => <div data-testid="map">{pointed}</div>,
}));
// Whether the page in view is the worker's kept copy.
const copy = vi.hoisted(() => ({ kept: false }));
vi.mock("../../lib/kept", () => ({ useKept: () => copy.kept }));
// What this device follows, kept in memory for the test.
const kept = vi.hoisted(() => ({ follows: {} as Record<string, string> }));
vi.mock("../../lib/follow", () => ({
  followed: () => kept.follows,
  toggleFollow: (id: string, status: string) => {
    const { [id]: was, ...rest } = kept.follows;
    kept.follows = was === undefined ? { ...rest, [id]: status } : rest;
    return kept.follows;
  },
}));

describe("following an event on this device", () => {
  test("a followed event whose status moved on is marked; follow, let go, and show only those followed", async () => {
    kept.follows = { [FEED_ENTRY.id]: "in_handling" };
    renderPage(
      <FeedScreen savedAt={SAVED} load={{ kind: "feed", feed: { entries: [FEED_ENTRY, FEED_ALONE] } }} hazard={null} />,
      {
        path: "/feed",
      },
    );
    const cards = () => screen.getAllByRole("article");
    const first = within((await screen.findAllByRole("article"))[0] as HTMLElement);
    expect(await first.findByText("Status berubah")).toBeTruthy();
    expect(first.getByRole("button", { name: "Diikuti" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(cards()[1] as HTMLElement).queryByText("Status berubah")).toBeNull();
    fireEvent.click(within(cards()[1] as HTMLElement).getByRole("button", { name: "Ikuti kejadian" }));
    expect(kept.follows).toEqual({ [FEED_ENTRY.id]: "in_handling", [FEED_ALONE.id]: FEED_ALONE.status });
    fireEvent.click(first.getByRole("button", { name: "Diikuti" }));
    const only = screen.getByRole("button", { name: "Hanya yang diikuti (1)" });
    fireEvent.click(only);
    expect(only.getAttribute("aria-pressed")).toBe("true");
    expect(cards()).toHaveLength(1);
    fireEvent.click(within(cards()[0] as HTMLElement).getByRole("button", { name: "Diikuti" }));
    expect(cards()).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /^Hanya yang diikuti/ })).toBeNull();
    // The switch went, and is off when it comes back.
    fireEvent.click(within(cards()[1] as HTMLElement).getByRole("button", { name: "Ikuti kejadian" }));
    expect(cards()).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Hanya yang diikuti (1)" }).getAttribute("aria-pressed")).toBe("false");
  });

  test("one let go from the list of those followed leaves the keyboard on the one beside it", async () => {
    const third = { ...FEED_ENTRY, id: "00000000000000aa" };
    const entries = [FEED_ENTRY, FEED_ALONE, third];
    kept.follows = Object.fromEntries(entries.map((entry) => [entry.id, entry.status]));
    renderPage(<FeedScreen savedAt={SAVED} load={{ kind: "feed", feed: { entries } }} hazard={null} />, {
      path: "/feed",
    });
    fireEvent.click(await screen.findByRole("button", { name: "Hanya yang diikuti (3)" }));
    const button = (id: string) => within(document.getElementById(`feed-${id}`) as HTMLElement).getByRole("button");
    const letGo = (id: string) => {
      button(id).focus();
      fireEvent.click(button(id));
    };
    letGo(FEED_ALONE.id);
    expect(document.activeElement).toBe(button(third.id));
    letGo(third.id);
    expect(document.activeElement).toBe(button(FEED_ENTRY.id));
    // The last one let go brings every event back, with the keyboard where it was.
    letGo(FEED_ENTRY.id);
    expect(screen.getAllByRole("article")).toHaveLength(3);
    expect(document.activeElement).toBe(button(FEED_ENTRY.id));
  });
});

describe("the switch of those followed and the browser's Back", () => {
  // The router of the browser itself, whose history the switch is kept in.
  const open = () => {
    const all = [FEED_ENTRY, FEED_ALONE];
    const feed = (entries: readonly FeedEntry[]) => (
      <FeedScreen savedAt={SAVED} load={{ kind: "feed", feed: { entries: [...entries] } }} hazard={null} />
    );
    const router = createBrowserRouter([
      { path: "/feed", element: feed(all) },
      // The same page with another time picked: both events, or only the one that is not followed.
      { path: "/feed/week", element: feed(all) },
      { path: "/feed/day", element: feed([FEED_ALONE]) },
      { path: "/away", element: <p>away</p> },
    ]);
    render(
      <TextContext.Provider value={text}>
        <RouterProvider router={router} />
      </TextContext.Provider>,
    );
    return router;
  };
  const shown = () => screen.getAllByRole("article").length;
  const pressed = () => screen.queryByRole("button", { name: /^Hanya yang diikuti/ })?.getAttribute("aria-pressed");
  const back = async (check: () => void) => {
    act(() => history.back());
    await waitFor(check);
  };
  afterEach(() => history.replaceState(null, "", "/"));

  test("Back brings the list as it was left; a new visit shows every event", async () => {
    kept.follows = { [FEED_ENTRY.id]: "closed" };
    history.replaceState(null, "", "/feed");
    const router = open();
    expect([shown(), pressed()]).toEqual([2, "false"]);
    fireEvent.click(screen.getByRole("button", { name: "Hanya yang diikuti (1)" }));
    expect([shown(), pressed()]).toEqual([1, "true"]);
    // Another time picked goes on with it, and is left with it too.
    await act(() => router.navigate("/feed/week"));
    expect([shown(), pressed()]).toEqual([1, "true"]);
    await act(() => router.navigate("/away"));
    await back(() => expect([shown(), pressed()]).toEqual([1, "true"]));
    // Turned off, it is left off.
    fireEvent.click(screen.getByRole("button", { name: "Hanya yang diikuti (1)" }));
    await act(() => router.navigate("/away"));
    await back(() => expect([shown(), pressed()]).toEqual([2, "false"]));
    await act(() => router.navigate("/away"));
    await act(() => router.navigate("/feed"));
    expect([shown(), pressed()]).toEqual([2, "false"]);
    router.dispose();
  });

  test("a time with none of those followed turns it off, and the next one shows every event", async () => {
    kept.follows = { [FEED_ENTRY.id]: "closed" };
    history.replaceState({ usr: { onlyFollowed: true }, key: "left", idx: 0 }, "", "/feed");
    const router = open();
    expect([shown(), pressed()]).toEqual([1, "true"]);
    await act(() => router.navigate("/feed/day"));
    expect([shown(), pressed()]).toEqual([1, undefined]);
    await act(() => router.navigate("/feed/week"));
    expect([shown(), pressed()]).toEqual([2, "false"]);
    router.dispose();
  });

  test("a page loaded whole is the server's own until it runs, and then as it was left", async () => {
    kept.follows = { [FEED_ENTRY.id]: "closed" };
    history.replaceState({ usr: { onlyFollowed: true }, key: "left", idx: 0 }, "", "/feed");
    const router = open();
    cleanup();
    const page = (
      <TextContext.Provider value={text}>
        <RouterProvider router={router} />
      </TextContext.Provider>
    );
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = renderToString(page);
    expect([shown(), pressed()]).toEqual([2, undefined]);
    const told = vi.spyOn(console, "error");
    render(page, { container, hydrate: true });
    await waitFor(() => expect([shown(), pressed()]).toEqual([1, "true"]));
    expect(told).not.toHaveBeenCalled();
    told.mockRestore();
    router.dispose();
  });
});

describe("the public feed page", () => {
  test("a full feed says there may be more than it shows", async () => {
    const entries = Array.from({ length: 100 }, (_, n) => ({ ...FEED_ALONE, id: `${FEED_ALONE.id}${n}` }));
    const shown = async (some: typeof entries) => {
      const view = renderPage(
        <FeedScreen savedAt={SAVED} load={{ kind: "feed", feed: { entries: some } }} hazard={null} />,
        { path: "/feed" },
      );
      const said = (await screen.findByRole("heading", { name: /kejadian$/ })).textContent;
      view.unmount();
      return said;
    };
    expect([await shown(entries), await shown(entries.slice(1))]).toEqual(["100+ kejadian", "99 kejadian"]);
  });

  test("each event a card: its place, status, figures, times, how many reported and the photos of the work", async () => {
    renderPage(
      <FeedScreen savedAt={SAVED} load={{ kind: "feed", feed: { entries: [FEED_ENTRY, FEED_ALONE] } }} hazard={null} />,
      {
        path: "/feed",
      },
    );
    expect(await screen.findByTestId("map")).toBeTruthy();
    expect(screen.getByText(/Titik di peta adalah pusat desa/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "2 kejadian" })).toBeTruthy();
    // Named by what it was, which says its kind already.
    const flood = screen.getByRole("article", { name: "Banjir bandang" });
    expect(flood.id).toBe(`feed-${FEED_ENTRY.id}`);
    // The map marks the one pressed there (FeedMap), and it is ringed.
    expect(flood.className).toContain("data-found:outline-2");
    expect(within(flood).getByText("Desa/Kel. Uji Satu, Kec. Baktiya, Aceh Utara, Aceh")).toBeTruthy();
    expect(within(flood).getByText("Selesai ditangani")).toBeTruthy();
    expect(within(flood).getByText("meninggal")).toBeTruthy();
    expect(within(flood).getByText("Kejadian 24 Nov 2026, 08.30 WIB")).toBeTruthy();
    expect(within(flood).getByText("Dilaporkan 24 Nov 2026, 09.00 WIB")).toBeTruthy();
    expect(within(flood).getByText("3 warga melaporkan kejadian ini")).toBeTruthy();
    const photos = within(flood).getAllByRole("img", { name: /^Foto penanganan \d, Banjir di Desa\/Kel\. Uji Satu$/ });
    expect(photos[1]?.getAttribute("alt")).toBe("Foto penanganan 2, Banjir di Desa/Kel. Uji Satu");
    expect(photos.map((photo) => photo.getAttribute("src"))).toEqual(
      FEED_ENTRY.proofs.map((id) => `/api/feed/proofs/${id}`),
    );
    const quake = screen.getByRole("article", { name: "Gempa bumi" });
    expect(within(quake).getByText("Sedang ditangani")).toBeTruthy();
    expect(within(quake).getByText("Dampak belum didata")).toBeTruthy();
    expect(within(quake).queryByText(/^Kejadian/)).toBeNull();
    expect(within(quake).queryByText(/warga melaporkan/)).toBeNull();
    expect(within(quake).queryByRole("img")).toBeNull();
    const filter = screen.getByRole("navigation", { name: "Jenis bencana" });
    expect(within(filter).getByRole("link", { name: "Semua jenis, dipilih" }).getAttribute("aria-current")).toBe(
      "true",
    );
    expect(within(filter).getByRole("link", { name: "Banjir" }).getAttribute("href")).toBe("/feed?hazard=flood");
  });

  test("an event's name comes first, and its kind after it only where the name does not say it", async () => {
    const gale: FeedEntry = { ...FEED_ENTRY, id: "gale", hazardType: "extremeWeather", hazardSubtype: "strongWind" };
    renderPage(<FeedScreen savedAt={SAVED} load={{ kind: "feed", feed: { entries: [gale] } }} hazard={null} />, {
      path: "/feed",
    });
    const entry = await screen.findByRole("article", { name: "Angin kencang Cuaca ekstrem" });
    expect(within(entry).getByRole("heading", { level: 3 }).textContent).toBe("Angin kencang");
  });

  test("an event of over 30 days ago says so in its own words", async () => {
    const old = { ...FEED_ENTRY, eventTime: { kind: "olderThan30Days" as const } };
    renderPage(
      <FeedScreen
        load={{ kind: "feed", feed: { entries: [old] } }}
        hazard={null}
        period="all"
        nation={null}
        savedAt={SAVED}
      />,
      { path: "/feed" },
    );
    expect(await screen.findByText("Sudah lebih dari 30 hari")).toBeTruthy();
    expect(screen.queryByText(/Kejadian Sudah/)).toBeNull();
  });

  test("the entry pointed at or reached by key is told to the map, and let go again", async () => {
    renderPage(<FeedScreen savedAt={SAVED} load={{ kind: "feed", feed: { entries: [FEED_ENTRY] } }} hazard={null} />, {
      path: "/feed",
    });
    const map = await screen.findByTestId("map");
    const entry = screen.getByRole("article");
    fireEvent.pointerEnter(entry);
    expect(map.textContent).toBe(`feed-${FEED_ENTRY.id}`);
    fireEvent.pointerLeave(entry);
    expect(map.textContent).toBe("");
    fireEvent.focus(within(entry).getByRole("link", { name: "Kabar warga" }));
    expect(map.textContent).toBe(`feed-${FEED_ENTRY.id}`);
    fireEvent.blur(within(entry).getByRole("link", { name: "Kabar warga" }));
    expect(map.textContent).toBe("");
  });

  test("the country's three days lead to the warnings, with how many regencies stand at Awas and Siaga", async () => {
    renderPage(
      <FeedScreen
        savedAt={SAVED}
        load={{ kind: "feed", feed: { entries: [] } }}
        hazard={null}
        nation={{
          madeAt: "2026-11-26T06:00:00+07:00",
          version: "2026-11-26T06:00:00+07:00 2026-11-26",
          counts: { awas: 1, siaga: 2, waspada: 3 },
          marks: [],
        }}
      />,
      { path: "/feed" },
    );
    const gate = await screen.findByRole("link", { name: /1 daerah Awas/ });
    expect(gate.getAttribute("href")).toBe("/feed?mode=peringatan");
    expect(gate.textContent).toContain("2 daerah Siaga");
    // The levels are the words of official warnings, so the card says whose these are.
    expect(gate.textContent).toContain("Ini prakiraan, bukan peringatan resmi.");
  });

  test("the period and the hazard each keep the other in their links", async () => {
    renderPage(
      <FeedScreen savedAt={SAVED} load={{ kind: "feed", feed: { entries: [] } }} hazard="flood" period="3" />,
      {
        path: "/feed",
      },
    );
    const periods = await screen.findByRole("navigation", { name: "Saring menurut waktu" });
    expect(within(periods).getByRole("link", { name: "3 hari, dipilih" }).getAttribute("aria-current")).toBe("true");
    expect(within(periods).getByRole("link", { name: "Semua" }).getAttribute("href")).toBe("/feed?hazard=flood");
    expect(within(periods).getByRole("link", { name: "Hari terakhir" }).getAttribute("href")).toBe(
      "/feed?hazard=flood&period=latest",
    );
    const hazards = screen.getByRole("navigation", { name: "Jenis bencana" });
    expect(within(hazards).getAllByRole("link")[0]?.getAttribute("href")).toBe("/feed?period=3");
    expect(feedQuery(null, "all")).toBe("");
  });

  test("nothing handled yet: says why and leads to a report, or back to every hazard", async () => {
    const view = renderPage(
      <FeedScreen savedAt={SAVED} load={{ kind: "feed", feed: { entries: [] } }} hazard={null} />,
      {
        path: "/feed",
      },
    );
    expect(await screen.findByRole("heading", { name: "Belum ada laporan yang ditangani" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lapor bencana" }).getAttribute("href")).toBe("/report");
    expect(screen.queryByRole("link", { name: "Lihat semua jenis" })).toBeNull();
    view.unmount();
    renderPage(<FeedScreen savedAt={SAVED} load={{ kind: "feed", feed: { entries: [] } }} hazard="landslide" />, {
      path: "/feed",
    });
    expect(await screen.findByRole("heading", { name: "Belum ada laporan Tanah longsor yang ditangani" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lihat semua jenis" }).getAttribute("href")).toBe("/feed");
    expect(screen.getByRole("link", { name: "Tanah longsor, dipilih" }).getAttribute("aria-current")).toBe("true");
  });

  test("a quiet time picked says so, apart from a failed feed, and leads to every time", async () => {
    renderPage(
      <FeedScreen savedAt={SAVED} load={{ kind: "feed", feed: { entries: [] } }} hazard="flood" period="3" />,
      {
        path: "/feed",
      },
    );
    expect(
      await screen.findByRole("heading", { level: 2, name: "Tidak ada kejadian pada rentang waktu yang dipilih" }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lihat semua waktu" }).getAttribute("href")).toBe("/feed?hazard=flood");
    expect(screen.queryByText("Situasi terkini belum bisa dimuat")).toBeNull();
  });

  test("a feed that cannot be read says so, with the limit's words when it is one", async () => {
    const view = renderPage(
      <FeedScreen savedAt={SAVED} load={{ kind: "unavailable", envelope: null }} hazard={null} />,
      {
        path: "/feed",
      },
    );
    expect(await screen.findByRole("heading", { name: "Situasi terkini belum bisa dimuat" })).toBeTruthy();
    expect(screen.getByText("Coba muat ulang halaman ini sebentar lagi.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Muat ulang" }).getAttribute("href")).toBe("/feed");
    view.unmount();
    const envelope: ErrorEnvelope = {
      error: { code: "limit.address.feed", copyKey: "limit.address.feed", params: { limit: 600 } },
      fields: [],
      retryAt: { utc: new Date(Date.now() + 20 * 60_000).toISOString(), zone: "WIB" },
      draft: null,
    };
    renderPage(<FeedScreen savedAt={SAVED} load={{ kind: "unavailable", envelope }} hazard={null} />, {
      path: "/feed",
    });
    expect(await screen.findByText(/^Situasi terkini sudah dibuka 600 kali dalam satu jam/)).toBeTruthy();
  });
});

test("on a kept copy or with no signal, the photos of the work and the map give way to a line; every entry stays", async () => {
  const online = Object.getOwnPropertyDescriptor(Navigator.prototype, "onLine");
  const offline = async () => {
    renderPage(
      <FeedScreen savedAt={SAVED} load={{ kind: "feed", feed: { entries: [FEED_ENTRY, FEED_ALONE] } }} hazard={null} />,
      { path: "/feed" },
    );
    expect(
      await screen.findByText("Foto penanganan dan peta perlu sinyal. Daftar kejadian di bawah tetap bisa dibaca."),
    ).toBeTruthy();
    expect(screen.queryByTestId("map")).toBeNull();
    expect(screen.queryAllByRole("img", { name: /^Foto penanganan/ })).toEqual([]);
    expect(screen.getAllByRole("article")).toHaveLength(2);
    cleanup();
  };
  copy.kept = true;
  try {
    await offline();
  } finally {
    copy.kept = false;
  }
  Object.defineProperty(Navigator.prototype, "onLine", { configurable: true, get: () => false });
  try {
    await offline();
  } finally {
    Object.defineProperty(Navigator.prototype, "onLine", online as PropertyDescriptor);
  }
});

test("the map's rings hold the reports shown, and one alone in its province has none", () => {
  const alone = { ...FEED_ENTRY, id: "alone", place: { ...FEED_ENTRY.place, provinceName: "Bali" } };
  const rings = ringsOf([FEED_ENTRY, { ...FEED_ENTRY, id: "again" }, alone]);
  expect(rings.map((ring) => [ring.provinceName, ring.total])).toEqual([["Aceh", 2]]);
});
