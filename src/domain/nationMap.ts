import shapes from "../../db/reference/nation-shapes.json" with { type: "json" };
import { type Border, type Corner, pathOf, ringsOf } from "./borders";
import type { Level, RegencyWarning } from "./forecast";
import { NATION, OCEANS } from "./nationProjection";

// The three-day outlook on the nation's map: the land of the regencies at a level as one path, and the few
// regencies the map names, each with a place for its words over open sea. The shapes are made by tools/nation.

const regencies = shapes.regencies as unknown as Readonly<
  Record<string, readonly [x: number, y: number, villages: number, ratio: number]>
>;
const ORDER = new Map(Object.keys(regencies).map((code, index) => [code, index]));

// Kept as a border's two regencies, its first corner, and the steps from there.
const BORDERS: readonly Border[] = shapes.borders.map((line) => {
  const [left, right, ...steps] = line.split(" ").map(Number) as [number, number, ...number[]];
  let [x, y] = [0, 0];
  const corners: Corner[] = [];
  for (let at = 0; at < steps.length; at += 2) {
    [x, y] = [x + (steps[at] as number), y + (steps[at + 1] as number)];
    corners.push([x, y]);
  }
  return { left, right, corners };
});

// The land of these regencies in one path, in the cells of the shapes' grid.
export function landPath(codes: readonly string[]): string {
  const inside = new Set(codes.map((code) => ORDER.get(code)));
  return pathOf(
    ringsOf(BORDERS, (owner) => inside.has(owner)),
    true,
  );
}

// The width of a regency's own map by its height, so a page keeps its room; null for one not in the place data.
export const regencyRatio = (code: string): number | null => regencies[code]?.[3] ?? null;

// Where a regency is on the map's sheet, to mark it there; null for one not in the place data.
export function regencyPoint(code: string): { readonly x: number; readonly y: number } | null {
  const found = regencies[code];
  return found ? { x: found[0], y: found[1] } : null;
}

// Siaga's amber and Awas's deep orange on the map's navy, the same in both themes (app/app.css holds them too: a
// picture cannot read the page's tokens).
export const MAP_FILL = { 2: "#ffb040", 3: "#ec6a1f" } as const;

export function nationSvg(warnings: readonly RegencyWarning[]): string {
  const [width, height] = [NATION.width * shapes.cells, NATION.height * shapes.cells];
  const paths = ([2, 3] as const).map((level) => {
    const land = landPath(warnings.filter((one) => one.level === level).map((one) => one.regencyCode));
    return `<path fill="${MAP_FILL[level]}" d="${land}"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${paths.join("")}</svg>`;
}

export type NationMark = {
  readonly code: string;
  readonly name: string;
  readonly level: Extract<Level, 2 | 3>;
  readonly threats: string[];
  // Where the regency is on the map's sheet.
  readonly x: number;
  readonly y: number;
  readonly label: Label | null;
};

// Where the line from a regency ends, which is the corner of its words nearest to it: they run right or left of there,
// up or down. Null for the one regency named when no open sea has room for its words: they stand below the map, as
// on a phone.
type Label = { readonly x: number; readonly y: number; readonly side: "right" | "left"; readonly up: boolean };

type Box = { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };

// The coarse land, a row of its cells a string: 1 where there is land.
const LAND_ROWS = shapes.land.rows;
const landCell = (at: number) => Math.floor(at / shapes.land.size);
const isLand = (x: number, y: number) => (LAND_ROWS[landCell(y)] as string)[landCell(x)] === "1";
const hasLand = ({ left, top, right, bottom }: Box) =>
  LAND_ROWS.slice(landCell(top), landCell(bottom) + 1).some((row) =>
    row.slice(landCell(left), landCell(right) + 1).includes("1"),
  );

// How much of the map a CSS pixel covers on the narrowest map that shows words on it, 64rem wide (NationMap.tsx). On a
// wider one the words take less of it, and stay as clear.
const UNITS_PER_PX = NATION.width / 1024;
// The words as wide as they get, in CSS pixels, measured in the page's own type: on one line a name in bold, by its
// letters and the room its widest ones take (Mempawah), on the next its level with its threats, each in the language
// where it is longest.
const WORDS = { letter: 7.8, wide: 21, level: 38, height: 38, gap: 6 } as const;
const THREAT: Readonly<Record<string, number>> = {
  BNJ: 45,
  LSR: 104,
  API: 98,
  ASP: 113,
  GEL: 139,
  ROB: 145,
  CEX: 137,
};
// The sea the home keeps for the counts and their note, along the map's top (HomeHero).
const LEGEND: Box = { left: 760, top: 0, right: NATION.width, bottom: 150 };
// The sea at its foot where Sigap leans over the report's panel (Greeter in HomeHero). A tall window keeps him off the
// map; on others he is in its corner, and, smaller, a little further in and lower on one under 72rem wide.
const GREETER: readonly Box[] = [
  { left: 2243, top: 780, right: NATION.width, bottom: NATION.height },
  { left: 2223, top: 854, right: NATION.width, bottom: NATION.height },
];
const EDGE = 12;
const CLEAR = 10;

type Size = { readonly width: number; readonly height: number };

export function wordsSize(name: string, threats: readonly string[]): Size {
  const second = threats.reduce<number>((sum, code) => sum + (THREAT[code] as number), WORDS.level);
  return {
    width: (Math.max(name.length * WORDS.letter + WORDS.wide, second) + WORDS.gap) * UNITS_PER_PX,
    height: WORDS.height * UNITS_PER_PX,
  };
}

const boxOf = ({ x, y, side, up }: Label, { width, height }: Size): Box => ({
  left: side === "right" ? x : x - width,
  right: side === "right" ? x + width : x,
  top: up ? y - height : y,
  bottom: up ? y : y + height,
});
const grown = (box: Box, by: number): Box => ({
  left: box.left - by,
  top: box.top - by,
  right: box.right + by,
  bottom: box.bottom + by,
});
const meet = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

type Line = readonly [from: { readonly x: number; readonly y: number }, to: { readonly x: number; readonly y: number }];
// A line as the points along it, a few steps apart: near enough for words and coarse land.
function* pointsOn([from, to]: Line): Iterable<{ x: number; y: number }> {
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 8);
  for (let step = 0; step <= steps; step += 1)
    yield { x: from.x + ((to.x - from.x) * step) / steps, y: from.y + ((to.y - from.y) * step) / steps };
}
const crosses = (line: Line, box: Box) => {
  for (const { x, y } of pointsOn(line))
    if (x > box.left && x < box.right && y > box.top && y < box.bottom) return true;
  return false;
};

type Taken = { readonly boxes: readonly Box[]; readonly lines: readonly Line[] };

// The oceans' names as boxes along their lines.
const OCEAN = 20;
const OCEAN_BOXES: readonly Box[] = OCEANS.flatMap(({ line }) =>
  line.slice(1).flatMap(([toX, toY], index) => {
    const [x, y] = line[index] as Corner;
    const points = [
      ...pointsOn([
        { x, y },
        { x: toX, y: toY },
      ]),
    ];
    return points
      .filter((_, step) => step % 4 === 0)
      .map((at) => grown({ left: at.x, right: at.x, top: at.y, bottom: at.y }, OCEAN));
  }),
);

const DISTANCES = [70, 90, 110, 130, 160, 190, 220, 260, 300, 350, 400];
// How steep a line leaves its mark, up or down, never level: one that leaves sideways reads as part of the coast. At
// the foot of a steep one the words stand on beyond it, never beside it.
const SLOPES = [80, 70, 60, 50, 40, 30, 20, -20, -30, -40, -50, -60, -70, -80];
const FLAT = 30;

// The nearest open sea that holds the words, reached by a line over as little land as possible; null when there is
// none free.
export function placeFor(mark: { readonly x: number; readonly y: number }, size: Size, taken: Taken): Label | null {
  let best: { readonly cost: number; readonly label: Label } | null = null;
  for (const distance of DISTANCES)
    for (const slope of SLOPES)
      for (const side of ["right", "left"] as const)
        for (const up of [true, false]) {
          const rises = Math.sign(slope) === 1;
          if (up !== rises && Math.abs(slope) > FLAT) continue;
          const angle = (slope * Math.PI) / 180;
          const across = Math.cos(angle) * distance;
          const x = Math.round(mark.x + (side === "right" ? across : -across));
          const y = Math.round(mark.y - Math.sin(angle) * distance);
          const label = { x, y, side, up };
          const box = boxOf(label, size);
          if (box.left < EDGE || box.right > NATION.width - EDGE || box.top < EDGE || box.bottom > NATION.height - EDGE)
            continue;
          const clear = grown(box, CLEAR);
          const line: Line = [mark, { x, y }];
          if (taken.boxes.some((one) => meet(clear, one)) || hasLand(grown(box, CLEAR / 2))) continue;
          if (taken.boxes.some((one) => crosses(line, one)) || taken.lines.some((one) => crosses(one, clear))) continue;
          let over = 0;
          for (const point of pointsOn(line)) over += Number(isLand(point.x, point.y));
          const cost = distance + over * 6;
          if (best === null || cost < best.cost) best = { cost, label };
        }
  return best?.label ?? null;
}

// How much land lies straight below a point: on a phone the words stand under the map, at the foot of a line down
// from the first mark.
const landBelow = ({ x, y }: { readonly x: number; readonly y: number }) =>
  LAND_ROWS.slice(landCell(y) + 1).filter((row) => row[landCell(x)] === "1").length;

const PARTS = 3;
// Two named regencies are at least this far apart, about 550 km.
const APART = 250;

// The regencies the map names: at Awas, or at Siaga when none is, one in each third of the country where there is
// one, the one of most villages. The first is the one a phone shows.
export function nationMarks(warnings: readonly RegencyWarning[]): NationMark[] {
  const top = Math.max(0, ...warnings.map((one) => one.level));
  if (top < 2) return [];
  const known = warnings
    .filter((one) => one.level === top && regencies[one.regencyCode] !== undefined)
    .map((warning) => {
      const [x, y, villages] = regencies[warning.regencyCode] as NonNullable<(typeof regencies)[string]>;
      return { warning, x, y, villages, part: Math.floor((x / NATION.width) * PARTS) };
    })
    .sort((a, b) => b.villages - a.villages);
  const spread = Array.from({ length: PARTS }, (_, part) => known.filter((one) => one.part === part));
  const boxes = [LEGEND, ...GREETER, ...OCEAN_BOXES];
  const marks: NationMark[] = [];
  // With its second threat left out where both find no room.
  const placed = ({ warning, x, y }: (typeof known)[number]) => {
    const lines = marks.map((one): Line => [one, one.label as Label]);
    for (const threats of [warning.threats.slice(0, 2), warning.threats.slice(0, 1)]) {
      const size = wordsSize(warning.regencyName, threats);
      const label = placeFor({ x, y }, size, { boxes, lines });
      if (label !== null) return { threats, label, size };
    }
    return null;
  };
  const markOf = ({ warning, x, y }: (typeof known)[number], threats: string[], label: Label | null): NationMark => {
    const { regencyCode: code, regencyName: name } = warning;
    return { code, name, level: top as NationMark["level"], threats, x, y, label };
  };
  const nameOne = (candidates: typeof known) => {
    for (const candidate of candidates) {
      const { x, y } = candidate;
      if (marks.some((one) => Math.floor(Math.hypot(one.x - x, one.y - y)) < APART)) continue;
      const found = placed(candidate);
      if (found === null) continue;
      const { threats, label, size } = found;
      boxes.push(boxOf(label, size), grown({ left: x, right: x, top: y, bottom: y }, CLEAR * 2));
      marks.push(markOf(candidate, threats, label));
      return;
    }
  };
  const byDrop = spread
    .filter((part) => part.length > 0)
    .sort((a, b) => landBelow(a[0] as (typeof known)[number]) - landBelow(b[0] as (typeof known)[number]));
  for (const part of byDrop) nameOne(part);
  const [alone] = byDrop[0] ?? [];
  if (marks.length > 0 || alone === undefined) return marks;
  return [markOf(alone, alone.warning.threats.slice(0, 2), null)];
}

// Another regency than those the map names, of those with a map of their own: at the highest level, then the one of
// most villages. For a page that shows one beside the nation's map.
export function besideMarks(warnings: readonly RegencyWarning[], marks: readonly NationMark[]) {
  const [found] = warnings
    .flatMap(({ regencyCode: code, regencyName: name, level, threats }) => {
      const land = regencies[code];
      if (level === 1 || !land || marks.some((one) => one.code === code)) return [];
      const [, , villages, ratio] = land;
      return [{ villages, regency: { code, name, level, threats: threats.slice(0, 2), ratio } }];
    })
    .sort((a, b) => b.regency.level - a.regency.level || b.villages - a.villages);
  return found?.regency;
}
