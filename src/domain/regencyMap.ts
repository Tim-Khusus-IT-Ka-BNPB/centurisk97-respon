import { type Border, type Corner, NOBODY, pathOf, ringsOf, simplified, traceBorders } from "./borders.ts";
import type { Point, Ring } from "./geo.ts";

// A regency's land, or the land around one village, drawn from the villages' outlines. Each outline was made
// simpler on its own, so neighbours neither share a border nor quite meet: laid on a grid, the gaps between them are
// filled from both sides, and every border is drawn once.

export type VillageShape = {
  readonly code: string;
  readonly centre: Point;
  readonly box: Box;
  readonly rings: readonly Ring[];
};
export type Box = { readonly west: number; readonly south: number; readonly east: number; readonly north: number };

// A map's longer side in cells, which are its own units, and the free room round the land for its edge.
const REGENCY_SIDE = 1200;
const VILLAGE_SIDE = 800;
const MARGIN = 10;
// Two villages this far apart, in degrees, are neighbours: about 130 m.
const GAP = 0.0012;
const MOST_GAP = 14;
// The largest corner taken off a border, in cells, and the largest hole in the land that is a gap in the outlines
// rather than another regency's town.
const CUT = 2;
const LARGEST_GAP = 700;

const quartiles = (values: readonly number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  const at = (part: number) => sorted[Math.floor((sorted.length - 1) * part)] as number;
  return [at(0.25), at(0.75)] as const;
};

const together = (a: Box, b: Box): Box => ({
  west: Math.min(a.west, b.west),
  south: Math.min(a.south, b.south),
  east: Math.max(a.east, b.east),
  north: Math.max(a.north, b.north),
});
const meet = (a: Box, b: Box) => a.west <= b.east && b.west <= a.east && a.south <= b.north && b.south <= a.north;

// How far past the middle half of the villages a centre may lie, in lengths of that half.
const FENCE = 3;

// The box a regency is drawn in: round its villages, but for islands so far off that the land would be too small to
// see, such as Bawean off Gresik.
export function regencyBox(villages: readonly Pick<VillageShape, "centre" | "box">[]): Box {
  const within = (axis: keyof Point) => {
    const [low, high] = quartiles(villages.map((one) => one.centre[axis]));
    const reach = FENCE * (high - low);
    return (point: Point) => point[axis] >= low - reach && point[axis] <= high + reach;
  };
  const [lat, lon] = [within("lat"), within("lon")];
  let far = villages.filter((one) => !lat(one.centre) || !lon(one.centre));
  let box = villages
    .filter((one) => !far.includes(one))
    .map((one) => one.box)
    .reduce(together);
  for (;;) {
    const near = far.filter((one) => meet(one.box, box));
    if (near.length === 0) return box;
    box = near.map((one) => one.box).reduce(together, box);
    far = far.filter((one) => !near.includes(one));
  }
}

type Sheet = {
  readonly scale: number;
  readonly width: number;
  readonly height: number;
  readonly at: (point: Ring[number]) => Corner;
};

function sheetOf(box: Box, side: number): Sheet {
  const scale = (side - 2 * MARGIN) / Math.max(box.east - box.west, box.north - box.south);
  return {
    scale,
    width: Math.ceil((box.east - box.west) * scale) + 2 * MARGIN,
    height: Math.ceil((box.north - box.south) * scale) + 2 * MARGIN,
    at: ([lon, lat]) => [MARGIN + (lon - box.west) * scale, MARGIN + (box.north - lat) * scale],
  };
}

// The width of a regency's drawing by its height.
export function boxRatio(box: Box): number {
  const { width, height } = sheetOf(box, REGENCY_SIDE);
  return width / height;
}

// Each cell's village: the one its middle lies in, crossing an odd number of edges (src/domain/geo.ts).
function laidOut(villages: readonly VillageShape[], { width, height, at }: Sheet): Int32Array {
  const owners = new Int32Array(width * height).fill(NOBODY);
  // The first cell of a row with its middle past x, or the nearest there is.
  const cellAt = (x: number) => Math.max(0, Math.min(width, Math.ceil(x - 0.5)));
  villages.forEach(({ rings }, index) => {
    const crossings = new Map<number, number[]>();
    for (const ring of rings)
      ring.forEach((corner, from) => {
        const [ax, ay] = at(corner);
        const [bx, by] = at(ring[(from + 1) % ring.length] as Ring[number]);
        const [top, bottom] = [
          Math.max(0, Math.ceil(Math.min(ay, by) - 0.5)),
          Math.min(height, Math.max(ay, by) - 0.5),
        ];
        for (let y = top; y < bottom; y += 1) {
          const x = ax + ((bx - ax) * (y + 0.5 - ay)) / (by - ay);
          const row = crossings.get(y);
          if (row) row.push(x);
          else crossings.set(y, [x]);
        }
      });
    for (const [y, row] of crossings) {
      row.sort((a, b) => a - b);
      row.forEach((x, cross) => {
        if (cross % 2 === 0) owners.fill(index, y * width + cellAt(x), y * width + cellAt(row[cross + 1] as number));
      });
    }
  });
  return owners;
}

// Lets the villages grow into the free cells between them, this many cells from either side, and takes back what grew
// out into the open.
function closeGaps(owners: Int32Array, width: number, reach: number): void {
  const beside = (cell: number) => [cell - 1, cell + 1, cell - width, cell + width];
  const isFree = (cell: number) => owners[cell] === NOBODY;
  const isOpen = (cell: number) =>
    [owners[cell - 1], owners[cell + 1], owners[cell - width], owners[cell + width]].includes(NOBODY);
  // From these cells on, step by step, those beside one that may be taken go to its owner; all that were.
  const spread = (from: Iterable<number>, take: (cell: number) => boolean) => {
    const taken = new Set<number>();
    let front = [...from];
    for (let step = 0; step < reach; step += 1)
      front = front.flatMap((cell) => {
        const next = beside(cell).filter(take);
        for (const one of next) {
          owners[one] = owners[cell] as number;
          taken.add(one);
        }
        return next;
      });
    return taken;
  };
  const edge = new Set<number>();
  for (const cell of owners.keys()) if (!isFree(cell) && isOpen(cell)) edge.add(cell);
  const grown = spread(edge, isFree);
  const open = [...grown].flatMap((cell) => beside(cell).filter(isFree));
  spread(open, (cell) => grown.delete(cell));
}

function drawn(villages: readonly VillageShape[], box: Box, side: number) {
  const sheet = sheetOf(box, side);
  const owners = laidOut(villages, sheet);
  closeGaps(owners, sheet.width, Math.min(MOST_GAP, Math.ceil((GAP / 2) * sheet.scale)));
  const borders = traceBorders(owners, sheet.width, sheet.height).map((border) => simplified(border, CUT));
  return { sheet, borders };
}

// Positive for a ring that walks round its land, negative for one round a hole in it.
const areaOf = (ring: readonly Corner[]) =>
  ring.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = ring[(index + 1) % ring.length] as Corner;
    return sum + (x * nextY - nextX * y) / 2;
  }, 0);

const landOf = (borders: readonly Border[], inside: (owner: number) => boolean) =>
  pathOf(
    ringsOf(borders, inside).filter((ring) => areaOf(ring) > 0 || areaOf(ring) < -LARGEST_GAP),
    true,
  );
const isOwned = (owner: number) => owner !== NOBODY;
const linesOf = (borders: readonly Border[]) =>
  pathOf(
    borders.filter(({ left, right }) => isOwned(left) && isOwned(right)).map((one) => one.corners),
    false,
  );

// Each part a <symbol>, for a page to draw with <use> in its own colours (app/components/organisms/RegencyMap.tsx).
// A line keeps its width whatever size the map is drawn at.
function svgOf({ width, height }: Sheet, fit: "meet" | "slice", parts: Readonly<Record<string, string>>): string {
  const symbols = Object.entries(parts).map(
    ([id, path]) =>
      `<symbol id="${id}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid ${fit}"><path vector-effect="non-scaling-stroke" d="${path}"/></symbol>`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg">${symbols.join("")}</svg>`;
}

// A regency: its land, the borders between its villages, and a dot for each.
export function regencySvg(villages: readonly VillageShape[]): string {
  const { sheet, borders } = drawn(villages, regencyBox(villages), REGENCY_SIDE);
  const dots = villages.map(({ centre }) => `M${sheet.at([centre.lon, centre.lat]).map(Math.round).join(" ")}h0`);
  return svgOf(sheet, "meet", { land: landOf(borders, isOwned), lines: linesOf(borders), dots: dots.join("") });
}

// How much wider than the village the land around it is, within what still reads as a map, 4 km to 110 km, but always
// wider than the village: one of far islands alone spans more.
const AROUND = 7;
const LEAST_AROUND = 0.036;
const MOST_AROUND = 1;
const LEAST_WIDER = 1.2;

// The square of land a village is shown in the middle of.
export function villageBox({ box }: Pick<VillageShape, "box">): Box {
  const size = Math.max(box.east - box.west, box.north - box.south);
  const around = Math.min(MOST_AROUND, Math.max(LEAST_AROUND, size * AROUND));
  const half = Math.max(around, size * LEAST_WIDER) / 2;
  const [lon, lat] = [(box.west + box.east) / 2, (box.south + box.north) / 2];
  return { west: lon - half, south: lat - half, east: lon + half, north: lat + half };
}

// The land around one village: all of it, the borders between the villages, its district, and the village itself.
export function villageSvg(village: VillageShape, around: readonly VillageShape[]): string {
  const { sheet, borders } = drawn(around, villageBox(village), VILLAGE_SIDE);
  const district = village.code.slice(0, "32.01.01".length);
  return svgOf(sheet, "slice", {
    land: landOf(borders, isOwned),
    lines: linesOf(borders),
    district: landOf(borders, (owner) => around[owner]?.code.startsWith(district) ?? false),
    village: landOf(borders, (owner) => around[owner]?.code === village.code),
  });
}
