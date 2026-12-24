import { afterEach, expect, test } from "vitest";
import type { TileLayer } from "./deskMap";
import { seaStyle } from "./seaMap";

afterEach(() => {
  document.documentElement.dataset.theme = "light";
});

const STYLE: { version: number; layers: TileLayer[] } = {
  version: 8,
  layers: [
    { id: "background", type: "background" },
    { id: "water", type: "fill", "source-layer": "water", paint: { "fill-antialias": false } },
    { id: "waterway", type: "line", "source-layer": "waterway" },
    { id: "park", type: "fill", "source-layer": "park" },
    { id: "highway_minor", type: "line", "source-layer": "transportation" },
    { id: "highway_motorway_inner", type: "line", "source-layer": "transportation" },
    { id: "boundary_state", type: "line", "source-layer": "boundary", filter: ["==", ["get", "admin_level"], 4] },
    { id: "place_city", type: "symbol", "source-layer": "place", layout: { "text-size": 12 } },
    { id: "place_village", type: "symbol", "source-layer": "place" },
    { id: "highway_ref", type: "symbol", "source-layer": "transportation_name" },
  ],
};
const layer = (id: string) => seaStyle(STYLE).layers.find((one) => one.id === id);

test("only the land, its water, borders, large roads and names are drawn, whatever else the tiles hold", () => {
  expect(seaStyle(STYLE).layers.map((one) => one.id)).toEqual([
    "background",
    "water",
    "waterway",
    "highway_motorway_inner",
    "boundary_state",
    "place_city",
    "place_village",
  ]);
  expect(seaStyle(STYLE)).toMatchObject({ version: 8 });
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
