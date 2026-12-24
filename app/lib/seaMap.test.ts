import { afterEach, expect, test } from "vitest";
import type { TileLayer } from "./deskMap";
import { seaStyle, type Taken, takenBy } from "./seaMap";

afterEach(() => {
  document.documentElement.dataset.theme = "light";
});

const STYLE: { version: number; sources: object; layers: TileLayer[] } = {
  version: 8,
  sources: { tiles: { type: "vector" } },
  layers: [
    { id: "background", type: "background" },
    { id: "water", type: "fill", "source-layer": "water", paint: { "fill-antialias": false } },
    { id: "waterway", type: "line", "source-layer": "waterway" },
    { id: "park", type: "fill", "source-layer": "park" },
    { id: "highway_minor", type: "line", "source-layer": "transportation" },
    { id: "highway_motorway_inner", type: "line", "source-layer": "transportation" },
    { id: "boundary_state", type: "line", "source-layer": "boundary", filter: ["==", ["get", "admin_level"], 4] },
    { id: "place_city", type: "symbol", "source-layer": "place", layout: { "text-size": 12, "text-font": ["Noto"] } },
    { id: "place_village", type: "symbol", "source-layer": "place" },
    { id: "highway_ref", type: "symbol", "source-layer": "transportation_name" },
  ],
};
const layer = (id: string) => seaStyle(STYLE, []).layers.find((one) => one.id === id);

test("only the land, its water, borders, large roads and names are drawn, whatever else the tiles hold", () => {
  expect(seaStyle(STYLE, []).layers.map((one) => one.id)).toEqual([
    "background",
    "water",
    "waterway",
    "highway_motorway_inner",
    "boundary_state",
    "place_city",
    "place_village",
    "taken",
  ]);
  expect(seaStyle(STYLE, [])).toMatchObject({ version: 8, sources: { tiles: { type: "vector" } } });
});

test("the sea is the page's own navy in each theme, and the land is the same in both", () => {
  const land = layer("background")?.paint;
  expect(layer("water")?.paint).toEqual({ "fill-antialias": false, "fill-color": "#032551" });
  document.documentElement.dataset.theme = "dark";
  expect(layer("water")?.paint).toEqual({ "fill-antialias": false, "fill-color": "#061a36" });
  expect(layer("background")?.paint).toEqual(land);
});

test("names are Indonesian, or at least in Latin letters, and a town's stands out from a village's", () => {
  expect(layer("place_city")?.layout).toEqual({
    "text-size": 12,
    "text-font": ["Noto"],
    "text-field": ["coalesce", ["get", "name:id"], ["get", "name:latin"], ["get", "name"]],
  });
  expect(layer("place_city")?.paint?.["text-color"]).not.toBe(layer("place_village")?.paint?.["text-color"]);
});

test("borders are drawn on land alone", () => {
  expect(layer("boundary_state")?.filter).toEqual([
    "all",
    ["==", ["get", "admin_level"], 4],
    ["!=", ["get", "maritime"], 1],
  ]);
});

test("a town's name gives way to a mark and the name beside it, on whichever side that stands", () => {
  const mark: Taken = { lng: 106.8, lat: -6.2, offset: { x: 0, y: 0 }, name: "Tebet", side: "right" };
  const marks: Taken[] = [
    mark,
    { ...mark, offset: { x: 3, y: 15 }, side: "left" },
    { ...mark, offset: { x: 15, y: 0 }, side: "none" },
  ];
  expect(takenBy(marks).features.map((one) => one.properties)).toEqual([
    { words: "OOO Tebet", anchor: "left", offset: [-1.2, 0] },
    { words: "OOO Tebet", anchor: "right", offset: [1.4, 1] },
    { words: "OOO", anchor: "center", offset: [1, 0] },
  ]);
  // Last of the layers, so the first to take its room, in the map's own letters, and never seen.
  expect(seaStyle(STYLE, marks).layers.at(-1)).toMatchObject({
    layout: { "text-font": ["Noto"], "text-allow-overlap": true },
    paint: { "text-opacity": 0 },
  });
});
