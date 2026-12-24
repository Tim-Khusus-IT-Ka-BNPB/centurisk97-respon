import { colors } from "@centurisk97/platform/colors";
import { TILES } from "../../src/platform/answerHeaders";
import { NAME, type TileLayer } from "./deskMap";

// The public map's ground: the navy its stage is painted with, and on it the land, its edges and its names as on
// the nation's map (the --map colours of app/app.css, which a map's style cannot read). The same in both themes but
// for the sea, which is the page's own navy.
export const SEA_TILES = `${TILES}/styles/fiord`;
const LAND = "#1a3d6a";
const EDGE = "#4a70a3";
const ROAD = "#244d7d";
const TEXT = "#bed4eb";
const QUIET = "#7fa8d2";

// The room the page's own marks and their names take on the map, which are elements over it and unknown to it: drawn in
// it as words nobody sees, so that a town's name gives way to them as to any other name.
export const TAKEN = "taken";
export type Taken = {
  readonly lng: number;
  readonly lat: number;
  // How far the mark stands from its place, in pixels.
  readonly offset: { readonly x: number; readonly y: number };
  readonly name: string;
  // The side of the mark its name stands on: another word where it has no room.
  readonly side: string | undefined;
};
const SIZE = 15;
// As wide as a mark, and from its middle to its edge.
const MARK = "OOO";
const HALF = 18;

export const takenBy = (marks: readonly Taken[]) => ({
  type: "FeatureCollection" as const,
  features: marks.map(({ lng, lat, offset, name, side }) => {
    const beside = side === "left" || side === "right";
    const start = side === "left" ? HALF : side === "right" ? -HALF : 0;
    return {
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: [lng, lat] },
      properties: {
        words: beside ? `${MARK} ${name}` : MARK,
        anchor: side === "left" ? "right" : side === "right" ? "left" : "center",
        offset: [(offset.x + start) / SIZE, offset.y / SIZE],
      },
    };
  }),
});

const ON_LAND = ["!=", ["get", "maritime"], 1];
const ROADS = ["highway_major_subtle", "highway_major_inner", "highway_motorway_subtle", "highway_motorway_inner"];

// Only what tells a reader where they are is drawn: land, water, borders, the large roads and the names, in
// Indonesian or at least in Latin letters. Less to load and to draw, too, on a weak phone.
export function seaStyle<S extends { readonly layers: readonly TileLayer[]; readonly sources: object }>(
  style: S,
  taken: readonly Taken[],
): S {
  const sea = colors.hero[document.documentElement.dataset.theme === "dark" ? "dark" : "light"];
  const drawn = (layer: TileLayer, paint: TileLayer["paint"], layout: TileLayer["layout"] = {}): TileLayer[] => [
    { ...layer, paint: { ...layer.paint, ...paint }, layout: { ...layer.layout, ...layout } },
  ];
  const layers = style.layers.flatMap((layer): TileLayer[] => {
    const of = layer["source-layer"];
    if (layer.type === "background") return drawn(layer, { "background-color": LAND });
    if (of === "water") return drawn(layer, { "fill-color": sea });
    if (of === "waterway") return drawn(layer, { "line-color": sea });
    // Borders on land alone: those drawn over the open sea tell a resident nothing.
    if (of === "boundary")
      return [{ ...layer, filter: ["all", layer.filter, ON_LAND], paint: { ...layer.paint, "line-color": EDGE } }];
    if (ROADS.includes(layer.id)) return drawn(layer, { "line-color": ROAD });
    if (of === "place")
      return drawn(
        layer,
        {
          "text-color": /city|state|town/.test(layer.id) ? TEXT : QUIET,
          "text-halo-color": LAND,
          "text-halo-width": 1.25,
          "text-opacity": 1,
        },
        { "text-field": NAME },
      );
    return [];
  });
  const font = style.layers.find((layer) => layer["source-layer"] === "place")?.layout?.["text-font"];
  const room = {
    id: TAKEN,
    type: "symbol",
    source: TAKEN,
    layout: {
      "text-field": ["get", "words"],
      "text-font": font,
      "text-size": SIZE,
      "text-anchor": ["get", "anchor"],
      "text-offset": ["get", "offset"],
      "text-max-width": 99,
      "text-padding": 10,
      // It takes its room whatever lies there, and the last layer is the first to take it.
      "text-allow-overlap": true,
    },
    paint: { "text-opacity": 0 },
  };
  return {
    ...style,
    sources: { ...style.sources, [TAKEN]: { type: "geojson", data: takenBy(taken) } },
    layers: [...layers, room],
  };
}
