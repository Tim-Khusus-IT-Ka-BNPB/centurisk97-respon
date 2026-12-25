import { fireEvent, render, waitFor } from "@testing-library/react";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { makeText } from "../../../src/copy/text";
import { feedMarkers } from "../../lib/deskMap";
import type { takenBy } from "../../lib/seaMap";
import { TextContext } from "../../lib/text";
import { FEED_ALONE, FEED_ENTRY } from "../../testing/feed";
import { ALL_TEXTS } from "../../testing/render";
import { FeedMap } from "./FeedMap";
import { ringsOf } from "./FeedScreen";

const made = vi.hoisted(() => ({ maps: [] as FakeMap[], markers: [] as FakeMarker[], noWebGl: false, noCode: false }));

class FakeMap {
  zoom = 4;
  zoomed: (() => void) | null = null;
  fitted: unknown[] = [];
  taken: unknown = null;
  still: (() => void) | null = null;
  removed = false;
  styles: string[] = [];
  idle: (() => void) | null = null;
  load: (() => void) | null = null;
  constructor(readonly options: Record<string, unknown>) {
    if (made.noWebGl) throw new Error("WebGL2 is required to display this map");
    made.maps.push(this);
  }
  addControl() {}
  setStyle(style: string, options: { transformStyle(previous: undefined, next: unknown): unknown }) {
    this.styles.push(style);
    options.transformStyle(undefined, { layers: [], sources: {} });
  }
  once(event: "idle" | "load", listener: () => void) {
    this[event] = listener;
  }
  resize() {}
  // Ten pixels to a degree, whatever the zoom.
  project([lon, lat]: [number, number]) {
    return { x: lon * 10, y: -lat * 10 };
  }
  getZoom() {
    return this.zoom;
  }
  on(event: "zoom" | "moveend", listener: () => void) {
    this[event === "zoom" ? "zoomed" : "still"] = listener;
  }
  getSource() {
    return { setData: (data: unknown) => (this.taken = data) };
  }
  fitBounds(bounds: unknown, options: unknown) {
    this.fitted.push([bounds, options]);
  }
  remove() {
    this.removed = true;
  }
}
class FakeMarker {
  at: [number, number] = [0, 0];
  constructor(readonly options: { element: HTMLElement }) {
    made.markers.push(this);
  }
  offset: [number, number] | null = null;
  setOffset(offset: [number, number]) {
    this.offset = offset;
  }
  getOffset() {
    const [x, y] = this.offset as [number, number];
    return { x, y };
  }
  getLngLat() {
    return Object.assign(this.at, { lng: this.at[0], lat: this.at[1] });
  }
  getElement() {
    return this.options.element;
  }
  setLngLat(at: [number, number]) {
    this.at = at;
    return this;
  }
  addTo() {
    return this;
  }
}

vi.mock("maplibre-gl", () => ({
  Map: FakeMap,
  Marker: FakeMarker,
  NavigationControl: class {},
  setWorkerUrl: () => {
    // The map's own code never arrived: offline, its chunk is not on the phone.
    if (made.noCode) throw new TypeError("Failed to fetch dynamically imported module");
  },
}));
vi.mock("maplibre-gl/dist/maplibre-gl-worker.mjs?url", () => ({ default: "/assets/worker.mjs" }));

// How high the map is drawn, which jsdom does not say.
let height = 600;
beforeAll(() => {
  const high = vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(() => height);
  return () => high.mockRestore();
});

const MAP = (entries = [FEED_ENTRY, FEED_ALONE], pointed: string | null = null) => (
  <TextContext.Provider value={makeText(ALL_TEXTS)}>
    <FeedMap markers={feedMarkers(entries, makeText(ALL_TEXTS))} pointed={pointed} />
  </TextContext.Provider>
);
const draw = (entries = [FEED_ENTRY, FEED_ALONE], rings: Parameters<typeof FeedMap>[0]["rings"] = []) =>
  render(
    <TextContext.Provider value={makeText(ALL_TEXTS)}>
      <FeedMap markers={feedMarkers(entries, makeText(ALL_TEXTS))} rings={rings} />
      <article id={`feed-${FEED_ENTRY.id}`} tabIndex={-1} />
    </TextContext.Provider>,
  );

describe("the feed map", () => {
  test("a marker per entry with a village centre, named in words, leading to its card", async () => {
    made.maps.length = 0;
    made.markers.length = 0;
    const view = draw();
    expect(view.getByRole("region", { name: "Peta kejadian yang ditangani" })).toBeTruthy();
    await waitFor(() => expect(made.maps).toHaveLength(1));
    const map = made.maps[0] as FakeMap;
    // The map's own parts are named in the reader's language too.
    expect(Object.values(map.options.locale as object)).toEqual([
      "Peta kejadian yang ditangani",
      "Perbesar peta",
      "Perkecil peta",
      "Sumber",
    ]);
    map.load?.();
    expect(made.markers.map((marker) => [...marker.at])).toEqual([[97.2, 5.1]]);
    const button = made.markers[0]?.options.element as HTMLButtonElement;
    expect(button.getAttribute("aria-label")).toBe("Banjir di Desa/Kel. Uji Satu, Selesai ditangani");
    const card = view.container.querySelector("article") as HTMLElement;
    card.scrollIntoView = vi.fn();
    button.click();
    expect(card.scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
    expect(document.activeElement).toBe(card);
    // It stands out until the reader goes on.
    expect(card.hasAttribute("data-found")).toBe(true);
    card.blur();
    expect(card.hasAttribute("data-found")).toBe(false);
    expect(map.fitted).toEqual([
      [
        [
          [97.2, 5.1],
          [97.2, 5.1],
        ],
        { padding: { top: 52, right: 64, bottom: 96, left: 64 }, maxZoom: 11, duration: 0 },
      ],
    ]);
    // Out of sight and of the keyboard's way until it is drawn.
    const region = view.getByRole("region");
    expect([region.dataset.ready, region.classList.contains("invisible")]).toEqual([undefined, true]);
    expect(region.classList.contains("data-ready:visible")).toBe(true);
    map.idle?.();
    expect(region.dataset.ready).toBe("true");
    const drawn = map.styles.length;
    document.documentElement.dataset.theme = "dark";
    await waitFor(() => expect(map.styles).toHaveLength(drawn + 1));
    document.documentElement.dataset.theme = "light";
    view.unmount();
    expect(map.removed).toBe(true);
  });

  test("two events of one village stand beside each other, and so do the rings of near provinces", async () => {
    made.maps.length = 0;
    made.markers.length = 0;
    const ring = (provinceName: string, lon: number) => ({
      provinceName,
      point: { lat: 5, lon },
      total: 2,
      slices: [{ hazardType: "flood", count: 2 }],
    });
    const view = draw([FEED_ENTRY, { ...FEED_ENTRY, id: "again" }], [ring("Aceh", 97), ring("Riau", 98)]);
    await waitFor(() => expect(made.maps).toHaveLength(1));
    const map = made.maps[0] as FakeMap;
    map.load?.();
    const offsets = () => made.markers.map((marker) => marker.offset);
    // Each by half: both rings still cover their own province.
    expect(offsets()).toEqual([[-20, 0], [20, 0], null, null]);
    map.zoom = 8;
    map.zoomed?.();
    expect(offsets().slice(2)).toEqual([
      [-20, 0],
      [20, 0],
    ]);
    view.unmount();
  });

  test("each village is named once beside its mark, on the side with room", async () => {
    made.maps.length = 0;
    made.markers.length = 0;
    const [wide, room] = [
      vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(80),
      vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1100),
    ];
    try {
      const east = { ...FEED_ENTRY.place, villageName: "Uji Dua" };
      const corner = { ...FEED_ENTRY.place, villageName: "Uji Tiga" };
      const view = draw([
        FEED_ENTRY,
        { ...FEED_ENTRY, id: "again" },
        { ...FEED_ENTRY, id: "east", place: east, centre: { lat: 9, lon: 105 } },
        // Room on its right but for the zoom buttons in the corner.
        { ...FEED_ENTRY, id: "corner", place: corner, centre: { lat: -3, lon: 95 } },
      ]);
      await waitFor(() => expect(made.maps).toHaveLength(1));
      (made.maps[0] as FakeMap).load?.();
      const named = made.markers.map(({ options }) => [options.element.textContent, options.element.dataset.name]);
      // The other mark of the first village stands where the name would, on the side it moved to.
      // The map's own names are told of the marks shown and of the names beside them.
      const words = (made.maps[0] as FakeMap).taken as ReturnType<typeof takenBy>;
      expect(words.features.map((one) => one.properties.words)).toEqual([
        "OOO Uji Satu",
        "OOO",
        "OOO Uji Dua",
        "OOO Uji Tiga",
      ]);
      expect(named).toEqual([
        ["Uji Satu", "left"],
        ["Uji Satu", "none"],
        ["Uji Dua", "left"],
        ["Uji Tiga", "left"],
      ]);
      view.unmount();
    } finally {
      wide.mockRestore();
      room.mockRestore();
    }
  });

  test("zoomed out, an event alone in its province keeps its own mark beside the rings", async () => {
    made.maps.length = 0;
    made.markers.length = 0;
    const bali = { ...FEED_ENTRY.place, provinceName: "Bali" };
    const entries = [
      FEED_ENTRY,
      { ...FEED_ENTRY, id: "again" },
      { ...FEED_ENTRY, id: "alone", place: bali, centre: { lat: -8, lon: 115 } },
    ];
    const view = draw(entries, ringsOf(entries));
    await waitFor(() => expect(made.maps).toHaveLength(1));
    (made.maps[0] as FakeMap).load?.();
    const shown = made.markers.map(({ options }) => options.element).filter(({ style }) => style.display !== "none");
    expect(shown.map((mark) => mark.getAttribute("aria-label"))).toEqual([
      "Aceh: 2 kejadian, 2 banjir",
      "Banjir di Desa/Kel. Uji Satu, Selesai ditangani",
    ]);
    view.unmount();
  });

  test("the entry pointed at stands out on the map", async () => {
    made.maps.length = 0;
    made.markers.length = 0;
    const view = render(MAP([FEED_ENTRY]));
    await waitFor(() => expect(made.maps).toHaveLength(1));
    (made.maps[0] as FakeMap).load?.();
    const mark = made.markers[0]?.options.element as HTMLElement;
    view.getByRole("region").append(mark);
    view.rerender(MAP([FEED_ENTRY], `feed-${FEED_ENTRY.id}`));
    expect(mark.hasAttribute("data-pointed")).toBe(true);
    view.rerender(MAP([FEED_ENTRY]));
    expect(mark.hasAttribute("data-pointed")).toBe(false);
    view.unmount();
  });

  test("the map's sources fold into their button once there was time to read them", async () => {
    made.maps.length = 0;
    const view = render(MAP([FEED_ENTRY]));
    await waitFor(() => expect(made.maps).toHaveLength(1));
    const sources = document.createElement("details");
    sources.className = "maplibregl-compact-show";
    view.getByRole("region").append(sources);
    vi.useFakeTimers();
    try {
      (made.maps[0] as FakeMap).idle?.();
      vi.advanceTimersByTime(4000);
      expect(sources.className).toBe("maplibregl-compact-show");
      vi.advanceTimersByTime(1000);
      expect(sources.className).toBe("");
    } finally {
      vi.useRealTimers();
    }
    view.unmount();
  });

  test("a press on the map folds its sources at once, one on the sources themselves does not", async () => {
    made.maps.length = 0;
    const view = render(MAP([FEED_ENTRY]));
    await waitFor(() => expect(made.maps).toHaveLength(1));
    const sources = document.createElement("details");
    sources.className = "maplibregl-ctrl-attrib maplibregl-compact-show";
    const source = sources.appendChild(document.createElement("a"));
    view.getByRole("region").append(sources);
    (made.maps[0] as FakeMap).idle?.();
    fireEvent.pointerDown(source);
    expect(sources.classList.contains("maplibregl-compact-show")).toBe(true);
    fireEvent.pointerDown(view.getByRole("region"));
    expect(sources.classList.contains("maplibregl-compact-show")).toBe(false);
    view.unmount();
  });

  test("zoomed out a ring per province with its hazards in words, leading nearer; zoomed in the points", async () => {
    made.maps.length = 0;
    made.markers.length = 0;
    const rings = [
      {
        provinceName: "Aceh",
        point: { lat: 5, lon: 97 },
        total: 3,
        slices: [
          { hazardType: "flood", count: 2 },
          { hazardType: "landslide", count: 1 },
        ],
      },
    ];
    const [west, east] = [
      { ...FEED_ENTRY, id: "west", centre: { lat: 4, lon: 95 } },
      { ...FEED_ENTRY, id: "east", centre: { lat: 5, lon: 98 } },
    ];
    const view = draw([west, east], rings);
    await waitFor(() => expect(made.maps).toHaveLength(1));
    const map = made.maps[0] as FakeMap;
    map.load?.();
    const [ring, point] = made.markers.map((marker) => marker.options.element);
    expect([...(made.markers[0] as FakeMarker).at]).toEqual([97, 5]);
    expect(ring?.getAttribute("aria-label")).toBe("Aceh: 3 kejadian, 2 banjir, 1 tanah longsor");
    expect(ring?.textContent).toBe("3");
    expect(ring?.style.width).toBe("47px");
    expect([ring?.style.display, point?.style.display]).toEqual(["", "none"]);
    map.zoom = 8;
    map.zoomed?.();
    expect([ring?.style.display, point?.style.display]).toEqual(["none", ""]);
    map.zoom = 4;
    map.zoomed?.();
    expect([ring?.style.display, point?.style.display]).toEqual(["", "none"]);
    // Pressed, it gives way to its own events, all of them in view however wide the province, even on a map that
    // stays far out for it; the keyboard goes on from the first.
    view.getByRole("region").append(...made.markers.map((marker) => marker.options.element));
    fireEvent.click(ring as HTMLElement);
    expect(map.fitted.at(-1)).toEqual([
      [
        [95, 4],
        [98, 5],
      ],
      { padding: { top: 52, right: 64, bottom: 96, left: 64 }, maxZoom: 11 },
    ]);
    expect([ring?.style.display, point?.style.display]).toEqual(["none", ""]);
    expect(document.activeElement).toBe(point);
    view.unmount();
  });

  test("a map as low as on a phone on its side leaves the country its room", async () => {
    made.maps.length = 0;
    height = 219;
    try {
      const view = draw([FEED_ENTRY]);
      await vi.waitFor(() => expect(made.maps).toHaveLength(1));
      made.maps[0]?.load?.();
      const padding = { top: 28, right: 64, bottom: 40, left: 64 };
      expect(made.maps[0]?.fitted[0]).toContainEqual({ padding, maxZoom: 11, duration: 0 });
      view.unmount();
    } finally {
      height = 600;
    }
  });

  test("with no village centre the map stays on Indonesia, and a card gone is no trouble", async () => {
    made.maps.length = 0;
    made.markers.length = 0;
    const view = draw([{ ...FEED_ALONE, id: "gone", centre: { lat: 1, lon: 1 } }, FEED_ALONE]);
    await waitFor(() => expect(made.maps).toHaveLength(1));
    const map = made.maps[0] as FakeMap;
    map.load?.();
    ((made.markers[0] as FakeMarker).options.element as HTMLButtonElement).click();
    view.unmount();
    made.maps.length = 0;
    const none = draw([FEED_ALONE]);
    await waitFor(() => expect(made.maps).toHaveLength(1));
    (made.maps[0] as FakeMap).load?.();
    expect((made.maps[0] as FakeMap).fitted).toEqual([]);
    none.unmount();
  });

  test("a browser with no WebGL2 is told the list still holds every entry", async () => {
    made.maps.length = 0;
    made.noWebGl = true;
    try {
      const view = draw();
      expect(
        await view.findByText("Peta tidak bisa ditampilkan di peramban ini. Daftar kejadian tetap lengkap."),
      ).toBeTruthy();
      expect(made.maps).toEqual([]);
      view.unmount();
    } finally {
      made.noWebGl = false;
    }
  });

  test("a map whose code cannot be fetched says so, and nothing is thrown at the page", async () => {
    made.maps.length = 0;
    made.noCode = true;
    try {
      const view = draw();
      expect(
        await view.findByText("Peta tidak bisa ditampilkan di peramban ini. Daftar kejadian tetap lengkap."),
      ).toBeTruthy();
      expect(made.maps).toEqual([]);
      view.unmount();
    } finally {
      made.noCode = false;
    }
  });

  test("closed before the map arrives: nothing is made", async () => {
    made.maps.length = 0;
    draw().unmount();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(made.maps).toEqual([]);
  });
});
