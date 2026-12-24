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

const ON_LAND = ["!=", ["get", "maritime"], 1];
const ROADS = ["highway_major_subtle", "highway_major_inner", "highway_motorway_subtle", "highway_motorway_inner"];

// Only what tells a reader where they are is drawn: land, water, borders, the large roads and the names, in
// Indonesian or at least in Latin letters. Less to load and to draw, too, on a weak phone.
export function seaStyle<S extends { readonly layers: readonly TileLayer[] }>(style: S): S {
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
  return { ...style, layers };
}
