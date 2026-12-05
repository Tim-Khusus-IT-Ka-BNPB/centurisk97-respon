import { render, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { makeText } from "../../../src/copy/text";
import { feedMarkers } from "../../lib/deskMap";
import { TextContext } from "../../lib/text";
import { FEED_ALONE, FEED_ENTRY } from "../../testing/feed";
import { ALL_TEXTS } from "../../testing/render";
import { FeedMap } from "./FeedMap";

const made = vi.hoisted(() => ({ maps: [] as FakeMap[], markers: [] as FakeMarker[], noWebGl: false, noCode: false }));

class FakeMap {
  zoom = 4;
  zoomed: (() => void) | null = null;
  fitted: unknown[] = [];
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
    options.transformStyle(undefined, { layers: [] });
  }
  once(event: "idle" | "load", listener: () => void) {
    this[event] = listener;
  }
  resize() {}
  getZoom() {
    return this.zoom;
  }
  on(_event: "zoom", listener: () => void) {
    this.zoomed = listener;
  }
  fitBounds(bounds: unknown, options: unknown) {
    this.fitted.push([bounds, options]);
  }
  remove() {
    this.removed = true;
  }
}
class FakeMarker {
  at: unknown = null;
  constructor(readonly options: { element: HTMLElement }) {
    made.markers.push(this);
  }
  setLngLat(at: unknown) {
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
    map.load?.();
    expect(made.markers.map((marker) => marker.at)).toEqual([[97.2, 5.1]]);
    const button = made.markers[0]?.options.element as HTMLButtonElement;
    expect(button.className).toBe("desk-marker desk-marker-done");
    expect(button.getAttribute("aria-label")).toBe("Banjir di Desa/Kel. Uji Satu, Selesai ditangani");
    const card = view.container.querySelector("article") as HTMLElement;
    card.scrollIntoView = vi.fn();
    button.click();
    expect(card.scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
    expect(document.activeElement).toBe(card);
    expect(map.fitted).toEqual([
      [
        [
          [97.2, 5.1],
          [97.2, 5.1],
        ],
        { padding: 48, maxZoom: 11, duration: 0 },
      ],
    ]);
    map.idle?.();
    expect(view.getByRole("region").dataset.ready).toBe("true");
    document.documentElement.dataset.theme = "dark";
    await waitFor(() => expect(map.styles.at(-1)).toBe("https://tiles.openfreemap.org/styles/fiord"));
    document.documentElement.dataset.theme = "light";
    view.unmount();
    expect(map.removed).toBe(true);
  });

  test("zoomed out a ring per province with its hazards in words and a legend; zoomed in the points", async () => {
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
    const view = draw([FEED_ENTRY], rings);
    expect(view.getByRole("list", { name: "Warna jenis kejadian" }).textContent).toBe("BanjirTanah longsor");
    await waitFor(() => expect(made.maps).toHaveLength(1));
    const map = made.maps[0] as FakeMap;
    map.load?.();
    const [ring, point] = made.markers.map((marker) => marker.options.element);
    expect(made.markers[0]?.at).toEqual([97, 5]);
    expect(ring?.getAttribute("aria-label")).toBe("Aceh: 3 kejadian, 2 banjir, 1 tanah longsor");
    expect(ring?.textContent).toBe("3");
    expect(ring?.style.getPropertyValue("--ring")).toBe("conic-gradient(#2563eb 0deg 240deg, #a16207 240deg 360deg)");
    expect(ring?.style.width).toBe("40px");
    expect([ring?.style.display, point?.style.display]).toEqual(["", "none"]);
    map.zoom = 8;
    map.zoomed?.();
    expect([ring?.style.display, point?.style.display]).toEqual(["none", ""]);
    view.unmount();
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
