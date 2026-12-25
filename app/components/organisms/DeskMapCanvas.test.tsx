import { cleanup, render, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { makeText } from "../../../src/copy/text";
import type { MapPoint } from "../../lib/deskMap";
import { TextContext } from "../../lib/text";
import { ALL_TEXTS } from "../../testing/render";
import { DeskMapCanvas, SMALL } from "./DeskMapCanvas";

const made = vi.hoisted(() => ({ maps: [] as FakeMap[], markers: [] as FakeMarker[], workerUrl: "" }));

class FakeMap {
  controls: unknown[] = [];
  fitted: unknown[] = [];
  removed = false;
  constructor(readonly options: Record<string, unknown>) {
    made.maps.push(this);
  }
  addControl(control: unknown) {
    this.controls.push(control);
  }
  fitBounds(bounds: unknown, options: unknown) {
    this.fitted.push([bounds, options]);
  }
  remove() {
    this.removed = true;
  }
  idle: (() => void) | null = null;
  load: (() => void) | null = null;
  resized = 0;
  style: string | null = null;
  painted: unknown = null;
  setStyle(style: string, options: { transformStyle(previous: undefined, next: unknown): unknown }) {
    this.style = style;
    this.painted = options.transformStyle(undefined, { layers: [{ id: "land", type: "background" }] });
  }
  // The layers it has: its ground, and the base map's once those came.
  layers = ["background"];
  getLayersOrder() {
    return this.layers;
  }
  once(event: "load", listener: () => void) {
    this[event] = listener;
  }
  resize() {
    this.resized += 1;
  }
  zoom = 3;
  moved: (() => void) | null = null;
  eased: unknown[] = [];
  on(event: "idle" | "moveend", listener: () => void) {
    this[event === "idle" ? "idle" : "moved"] = listener;
  }
  getZoom() {
    return this.zoom;
  }
  getBounds() {
    return { getWest: () => -180, getSouth: () => -85, getEast: () => 180, getNorth: () => 85 };
  }
  easeTo(to: unknown) {
    this.eased.push(to);
  }
}
class FakeMarker {
  at: unknown = null;
  popup: { content: HTMLElement | null } | null = null;
  map: unknown = null;
  constructor(readonly options: { element: HTMLElement }) {
    made.markers.push(this);
  }
  setLngLat(at: unknown) {
    this.at = at;
    return this;
  }
  setPopup(popup: { content: HTMLElement | null }) {
    this.popup = popup;
    return this;
  }
  addTo(map: unknown) {
    this.map = map;
    return this;
  }
  removed = false;
  remove() {
    this.removed = true;
  }
}

vi.mock("maplibre-gl", () => ({
  Map: FakeMap,
  Marker: FakeMarker,
  NavigationControl: class {},
  Popup: class {
    content: HTMLElement | null = null;
    setDOMContent(content: HTMLElement) {
      this.content = content;
      return this;
    }
  },
  setWorkerUrl: (url: string) => {
    made.workerUrl = url;
  },
}));
vi.mock("maplibre-gl/dist/maplibre-gl-worker.mjs?url", () => ({ default: "/assets/worker.mjs" }));

const POINTS: MapPoint[] = [
  {
    ticketNumber: "LA-241126-01",
    status: "new",
    hazardType: "flood",
    villageName: "A",
    precision: "gpsPoint",
    emergency: false,
    lat: 5,
    lon: 97,
  },
  {
    ticketNumber: "LA-241126-02",
    status: "closed",
    hazardType: "flood",
    villageName: "B",
    precision: "villageLevel",
    emergency: false,
    lat: -8,
    lon: 131,
  },
];

const seen = vi.fn<(tickets: ReadonlySet<string>) => void>();
const TEXT = makeText(ALL_TEXTS);
const canvas = (points: MapPoint[], pointed: string | null = null) => (
  <TextContext.Provider value={TEXT}>
    <DeskMapCanvas points={points} label="Peta laporan" pointed={pointed} onView={seen} />
  </TextContext.Provider>
);
const draw = (points: MapPoint[]) => render(canvas(points));

describe("the desk map canvas", () => {
  test("draws the base map, one marker with a popup per point, and fits them; closing removes it", async () => {
    const view = draw(POINTS);
    expect(view.getByRole("region", { name: "Peta laporan" })).toBeTruthy();
    await waitFor(() => expect(made.maps).toHaveLength(1));
    const map = made.maps[0] as FakeMap;
    expect(made.workerUrl).toBe("/assets/worker.mjs");
    expect(map.style).toBe("https://tiles.openfreemap.org/styles/positron");
    expect(map.painted).toMatchObject({ layers: [{ paint: { "background-color": "#f4f6f9" } }] });
    expect(map.options).toMatchObject({
      center: [118, -2.5],
      attributionControl: { compact: true },
      // Nothing of its first ground is asked of another host.
      style: {
        version: 8,
        sources: {},
        layers: [{ id: "background", type: "background", paint: { "background-color": "#f4f6f9" } }],
      },
    });
    expect(map.controls).toHaveLength(2);
    expect(made.markers).toEqual([]);
    expect(map.fitted).toEqual([]);
    map.load?.();
    expect(made.markers.map((marker) => marker.at)).toEqual([
      [97, 5],
      [131, -8],
    ]);
    expect(made.markers.every((marker) => marker.map === map)).toBe(true);
    expect(made.markers[0]?.popup?.content?.textContent).toContain("LA-241126-01");
    expect(map.resized).toBe(1);
    expect(map.fitted).toEqual([
      [
        [
          [97, -8],
          [131, 5],
        ],
        { padding: { top: 96, bottom: 56, left: 48, right: 96 }, maxZoom: 13, duration: 0 },
      ],
    ]);
    const region = view.getByRole("region", { name: "Peta laporan" });
    expect(region.dataset.ready).toBeUndefined();
    // Its marks stand on the ground alone until the base map comes.
    map.idle?.();
    expect(region.dataset.ready).toBeUndefined();
    map.layers = ["background", "water"];
    map.idle?.();
    expect(region.dataset.ready).toBe("true");
    view.unmount();
    expect(map.removed).toBe(true);
  });

  test("moved before it has its marks, it says nothing of what is in view", async () => {
    made.maps.length = 0;
    seen.mockClear();
    draw(POINTS);
    await waitFor(() => expect(made.maps).toHaveLength(1));
    const map = made.maps[0] as FakeMap;
    map.moved?.();
    expect(seen).not.toHaveBeenCalled();
    map.load?.();
    map.moved?.();
    expect(seen.mock.calls.map(([tickets]) => tickets.size)).toEqual([2, 2]);
    cleanup();
  });

  test("a small map on its own page: one point in its middle, and nobody to tell what is in view", async () => {
    made.maps.length = 0;
    made.markers.length = 0;
    render(
      <TextContext.Provider value={TEXT}>
        <DeskMapCanvas points={POINTS.slice(0, 1)} label="Titik" framing={SMALL} />
      </TextContext.Provider>,
    );
    await waitFor(() => expect(made.maps).toHaveLength(1));
    const map = made.maps[0] as FakeMap;
    map.load?.();
    expect(made.markers).toHaveLength(1);
    expect(map.fitted).toMatchObject([[expect.anything(), { padding: 48, maxZoom: 11 }]]);
  });

  test("near points draw as a cluster that zooms in when tapped, and every move draws afresh", async () => {
    made.maps.length = 0;
    made.markers.length = 0;
    const near = POINTS.map((point, n) => ({ ...point, lat: 5 + n * 0.01, lon: 97 }));
    draw(near);
    await waitFor(() => expect(made.maps).toHaveLength(1));
    const map = made.maps[0] as FakeMap;
    map.load?.();
    expect(made.markers).toHaveLength(1);
    const cluster = made.markers[0] as FakeMarker;
    expect(cluster.options.element.textContent).toBe("2");
    expect(cluster.popup).toBeNull();
    cluster.options.element.click();
    expect(map.eased).toEqual([{ center: [expect.closeTo(97, 5), expect.closeTo(5.005, 2)], zoom: 12 }]);
    map.zoom = 16;
    map.moved?.();
    expect(cluster.removed).toBe(true);
    expect(made.markers.slice(1).map((marker) => marker.options.element.className)).toEqual([
      "desk-marker desk-marker-open",
      "desk-marker desk-marker-done",
    ]);
    cleanup();
  });

  test("reports at one spot draw as a cluster that lists them instead of zooming", async () => {
    made.maps.length = 0;
    made.markers.length = 0;
    draw(POINTS.map((point) => ({ ...point, lat: 5, lon: 97 })));
    await waitFor(() => expect(made.maps).toHaveLength(1));
    const map = made.maps[0] as FakeMap;
    map.zoom = 16;
    map.load?.();
    const cluster = made.markers[0] as FakeMarker;
    expect(cluster.popup?.content?.textContent).toContain("2 laporan di titik yang sama");
    cluster.options.element.click();
    expect(map.eased).toEqual([]);
    cleanup();
  });

  test("a regional account's map opens on its reports, and on its own region while it has none", async () => {
    const home: [[number, number], [number, number]] = [
      [95, 2],
      [98.5, 6],
    ];
    const opened = async (points: MapPoint[]) => {
      made.maps.length = 0;
      render(
        <TextContext.Provider value={TEXT}>
          <DeskMapCanvas points={points} home={home} label="Peta laporan" />
        </TextContext.Provider>,
      );
      await waitFor(() => expect(made.maps).toHaveLength(1));
      const map = made.maps[0] as FakeMap;
      map.load?.();
      cleanup();
      return map.fitted;
    };
    const wide = { padding: { top: 96, bottom: 56, left: 48, right: 96 }, maxZoom: 13, duration: 0 };
    expect(await opened(POINTS)).toEqual([
      [
        [
          [97, -8],
          [131, 5],
        ],
        wide,
      ],
    ]);
    expect(await opened([])).toEqual([[home, wide]]);
  });

  test("with no points the map stays on Indonesia", async () => {
    made.maps.length = 0;
    draw([]);
    await waitFor(() => expect(made.maps).toHaveLength(1));
    (made.maps[0] as FakeMap).load?.();
    expect((made.maps[0] as FakeMap).fitted).toEqual([]);
    cleanup();
  });

  test("while the same is looked at, points come and go without moving the map; looked at anew, it is framed", async () => {
    made.maps.length = 0;
    made.markers.length = 0;
    const ui = (points: MapPoint[], frameKey: string) => (
      <TextContext.Provider value={TEXT}>
        <DeskMapCanvas points={points} label="Peta laporan" frameKey={frameKey} />
      </TextContext.Provider>
    );
    const view = render(ui(POINTS, "/desk"));
    await waitFor(() => expect(made.maps).toHaveLength(1));
    const map = made.maps[0] as FakeMap;
    map.load?.();
    expect([map.fitted.length, made.markers.length]).toEqual([1, 2]);
    // The same points again: nothing is drawn, so an open popup stays.
    view.rerender(ui([...POINTS], "/desk"));
    expect([map.fitted.length, made.markers.length]).toEqual([1, 2]);
    const [first] = POINTS as [MapPoint];
    view.rerender(ui([...POINTS, { ...first, ticketNumber: "LA-241126-03", lat: 1, lon: 110 }], "/desk"));
    expect([map.fitted.length, made.markers.filter(({ removed }) => !removed).length]).toEqual([1, 3]);
    view.rerender(ui([first], "/desk?status=new"));
    expect([map.fitted.length, made.markers.filter(({ removed }) => !removed).length]).toEqual([2, 1]);
    cleanup();
  });

  test("new points are shown on the same map, and every draw says which tickets are in view", async () => {
    made.maps.length = 0;
    made.markers.length = 0;
    seen.mockClear();
    const view = draw(POINTS);
    await waitFor(() => expect(made.maps).toHaveLength(1));
    const map = made.maps[0] as FakeMap;
    map.load?.();
    expect(seen).toHaveBeenLastCalledWith(new Set(["LA-241126-01", "LA-241126-02"]));
    view.rerender(canvas([POINTS[1] as MapPoint]));
    expect(made.maps).toHaveLength(1);
    expect(seen).toHaveBeenLastCalledWith(new Set(["LA-241126-02"]));
    expect(map.fitted).toHaveLength(2);
    // The button beside the zoom buttons brings every point back.
    const fit = (map.controls[1] as { onAdd(): HTMLElement; onRemove(): void }).onAdd();
    fit.querySelector("button")?.click();
    expect(map.fitted).toHaveLength(3);
    cleanup();
  });

  test("the ticket pointed at stands out, as a marker or as the cluster holding it", async () => {
    made.maps.length = 0;
    made.markers.length = 0;
    const view = draw(POINTS);
    await waitFor(() => expect(made.maps).toHaveLength(1));
    (made.maps[0] as FakeMap).load?.();
    const [first, second] = made.markers.map((marker) => marker.options.element) as [HTMLElement, HTMLElement];
    view.rerender(canvas(POINTS, "LA-241126-02"));
    expect(second.className).toContain("desk-pointed");
    expect(first.className).not.toContain("desk-pointed");
    view.rerender(canvas(POINTS, "LA-000000-00"));
    expect(second.className).not.toContain("desk-pointed");
    cleanup();
  });

  test("the base map follows the theme", async () => {
    made.maps.length = 0;
    draw([]);
    await waitFor(() => expect(made.maps).toHaveLength(1));
    document.documentElement.dataset.theme = "dark";
    await waitFor(() => expect((made.maps[0] as FakeMap).style).toBe("https://tiles.openfreemap.org/styles/fiord"));
    document.documentElement.removeAttribute("data-theme");
    await waitFor(() => expect((made.maps[0] as FakeMap).style).toBe("https://tiles.openfreemap.org/styles/positron"));
    cleanup();
  });

  test("closed before MapLibre arrives, nothing is drawn", async () => {
    made.maps.length = 0;
    draw(POINTS).unmount();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(made.maps).toHaveLength(0);
    cleanup();
  });
});
