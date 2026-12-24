import { describe, expect, test } from "vitest";
import { boxRatio, regencyBox, regencySvg, type VillageShape, villageBox, villageSvg } from "./regencyMap";

type Cell = readonly [x: number, y: number];

// Villages by the corners of their outlines, told in the drawing's own cells: its land starts at 10 from the left and
// the top, and is 1180 wide. So many cells make a degree.
const villagesOf =
  (cells: number) =>
  (code: string, ...rings: readonly (readonly Cell[])[]): VillageShape => {
    const outline = rings.map((ring) => ring.map(([x, y]) => [100 + (x - 10) / cells, -5 - (y - 10) / cells] as const));
    const [lons, lats] = [outline.flat().map(([lon]) => lon), outline.flat().map(([, lat]) => lat)];
    const box = {
      west: Math.min(...lons),
      south: Math.min(...lats),
      east: Math.max(...lons),
      north: Math.max(...lats),
    };
    return {
      code,
      centre: { lat: (box.south + box.north) / 2, lon: (box.west + box.east) / 2 },
      box,
      rings: outline,
    };
  };
const block = (left: number, top: number, right: number, bottom: number): readonly Cell[] => [
  [left, top],
  [right, top],
  [right, bottom],
  [left, bottom],
];
const part = (svg: string, id: string) =>
  (new RegExp(`<symbol id="${id}" [^>]*><path [^>]*d="([^"]*)"`).exec(svg) as RegExpExecArray)[1];

describe("a regency's drawing", () => {
  // At this scale a gap of two cells closes, one from either side.
  const village = villagesOf(1);
  const ROW = [
    village("a", block(10, 10, 400, 50)),
    village("b", block(402, 10, 800, 60)),
    village("c", block(803, 10, 1190, 50)),
  ];
  const LAND = "M402 10l398 0 0 50-398 0 0-10-1-1-1 1-390 0 0-40 390 0 1 1zM1190 10l0 40-387 0 0-40z";

  test("villages a hair apart make one land with a border halfway, wider apart two lands; each has a dot", () => {
    const symbol = (id: string, path: string) =>
      `<symbol id="${id}" viewBox="0 0 1200 70" preserveAspectRatio="xMidYMid meet"><path vector-effect="non-scaling-stroke" d="${path}"/></symbol>`;
    expect(regencySvg(ROW)).toBe(
      `<svg xmlns="http://www.w3.org/2000/svg">${symbol("land", LAND)}${symbol("lines", "M401 11l0 38")}${symbol(
        "dots",
        "M205 30h0M601 35h0M997 30h0",
      )}</svg>`,
    );
  });

  test("a town of another regency inside it stays a hole; a crack between outlines, or a speck, does not", () => {
    // 700 cells once its corners are cut, and 725.
    const [crack, town] = [block(100, 20, 126, 47), block(200, 20, 229, 45)];
    const svg = regencySvg([
      village("a", block(10, 15, 600, 50), crack, town, block(300, 10, 301, 11)),
      village("b", block(600, 15, 1190, 50), block(301, 10, 302, 11)),
    ]);
    expect(part(svg, "land")).toBe("M1190 15l0 35-590 0-590 0 0-35 590 0zM200 21l0 23 1 1 27 0 1-1 0-23-1-1-27 0z");
  });

  test("a cell is the village's that its middle lies in, whichever way the outlines run", () => {
    const [west, east] = [
      [
        [10, 10.5],
        [20, 10],
        [600, 10],
        [630, 20],
        [10, 20.5],
      ],
      [
        [630, 20],
        [1190, 20.5],
        [1190, 10],
        [600, 10],
      ],
    ] as const;
    const svg = regencySvg([village("a", west), village("b", east)]);
    expect(part(svg, "land")).toBe("M1190 10l0 10-562 0-618 0 0-10 591 0z");
    expect(part(svg, "lines")).toBe("M601 10l3 2 6 1 3 2 6 1 3 2 6 1 0 1");
  });

  test("islands far off leave no mark on it, but for their dots past its edge", () => {
    const far = [
      village("d", block(300, -9000, 500, -8900)),
      village("e", block(300, 9000, 500, 9100)),
      village("f", block(-9000, 20, -8900, 40)),
      village("g", block(9000, 20, 9100, 40)),
    ];
    const svg = regencySvg([...ROW, ...far]);
    expect(part(svg, "land")).toBe(LAND);
    expect(part(svg, "lines")).toBe("M401 11l0 38");
    expect(part(svg, "dots")).toBe("M205 30h0M601 35h0M997 30h0M400 -8950h0M400 9050h0M-8950 30h0M9050 30h0");
  });

  test("the smaller the regency, the wider a gap is closed, up to 14 cells from either side", () => {
    const row = (cells: number, gap: number) =>
      regencySvg([
        villagesOf(cells)("a", block(10, 10, 400, 59.7)),
        villagesOf(cells)("b", block(400 + gap, 10, 800, 59.7)),
        villagesOf(cells)("c", block(801 + gap, 10, 1190, 59.7)),
      ]);
    const small = row(9000, 12);
    expect(part(small, "lines")).toBe("M406 16l0 38");
    // What grew out into the open is taken back: the land ends where its villages do, but for the mouth of the gap.
    expect(part(small, "land")).toBe(
      "M409 14l3-4 388 0 0 50-388 0-2-3-4-3-4 3-2 3-390 0 0-50 390 0 3 4 3 2zM1190 10l0 50-377 0 0-50z",
    );
    expect(part(row(40_000, 28), "lines")).toBe("M414 24l0 22");
  });
});

describe("the box a regency is drawn in", () => {
  const at = (lon: number, lat: number, size = 0.5) => ({
    centre: { lat, lon },
    box: { west: lon - size, south: lat - size, east: lon + size, north: lat + size },
  });
  const turned = ({ centre, box }: ReturnType<typeof at>) => ({
    centre: { lat: centre.lon, lon: centre.lat },
    box: { west: box.south, south: box.west, east: box.north, north: box.east },
  });
  // Half of the villages lie from 0 to 3, so one may lie three times that further off: from -9 to 12.
  const CORE = [at(4, 20), at(1, 21), at(3, 22), at(0, 21), at(2, 21)];

  test("goes round its villages, but not out to an island far off", () => {
    const within = [...CORE, at(12, 21), at(-9, 21)];
    const past = [...CORE, at(12.25, 21), at(-9.25, 21)];
    expect(regencyBox(within)).toEqual({ west: -9.5, south: 19.5, east: 12.5, north: 22.5 });
    expect(regencyBox(past)).toEqual({ west: -0.5, south: 19.5, east: 4.5, north: 22.5 });
    expect(regencyBox(within.map(turned))).toEqual({ west: 19.5, south: -9.5, east: 22.5, north: 12.5 });
    expect(regencyBox(past.map(turned))).toEqual({ west: 19.5, south: -0.5, east: 22.5, north: 4.5 });
  });

  test("an island far off that reaches its villages, or one that does, is in it", () => {
    const box = { west: -0.5, south: 19.5, east: 4.5, north: 22.5 };
    // Each touches the box, and a second one the first.
    expect(regencyBox([...CORE, at(54.5, 21, 50)])).toEqual({ west: -0.5, south: -29, east: 104.5, north: 71 });
    expect(regencyBox([...CORE, at(-50.5, 21, 50)])).toEqual({ west: -100.5, south: -29, east: 4.5, north: 71 });
    expect(regencyBox([...CORE, at(2, 72.5, 50)])).toEqual({ west: -48, south: 19.5, east: 52, north: 122.5 });
    expect(regencyBox([...CORE, at(2, -30.5, 50)])).toEqual({ west: -48, south: -80.5, east: 52, north: 22.5 });
    expect(regencyBox([...CORE, at(155.5, 21, 51), at(54.5, 21, 50)])).toEqual({
      west: -0.5,
      south: -30,
      east: 206.5,
      north: 72,
    });
    // A hair short of it is not.
    for (const [lon, lat] of [
      [54.75, 21],
      [-50.75, 21],
      [2, 72.75],
      [2, -30.75],
    ] as const)
      expect(regencyBox([...CORE, at(lon, lat, 50)])).toEqual(box);
  });

  test("its ratio is the drawing's, the longer side 1200", () => {
    expect(boxRatio({ west: 100, south: -5, east: 1280, north: 34.5 })).toBe(1200 / 60);
    expect(boxRatio({ west: 100, south: -5, east: 139.5, north: 1175 })).toBe(60 / 1200);
  });
});

describe("the land around a village", () => {
  test("the village, its district and the land beyond, out to the edge of the room it is given", () => {
    const village = villagesOf(780);
    const middle = village("32.01.01.1001", block(340, 350, 460, 450));
    const svg = villageSvg(middle, [
      middle,
      village("32.01.01.1002", block(340, -50, 460, 350)),
      village("32.01.02.2001", block(-50, 350, 340, 450)),
      village("32.01.02.2002", block(460, 350, 850, 450)),
      village("32.02.01.2001", block(340, 450, 460, 850)),
    ]);
    expect(svg).toContain('<symbol id="village" viewBox="0 0 800 800" preserveAspectRatio="xMidYMid slice">');
    expect(part(svg, "land")).toBe(
      "M339 450l-339 0 0-100 339 0 1-1 0-349 120 0 0 349 1 1 339 0 0 100-339 0-1 1 0 349-120 0 0-349z",
    );
    expect(part(svg, "lines")).toBe(
      "M339 350l1 0M340 350l120 0M340 350l0 100M460 350l1 0M460 350l0 100M340 450l120 0M340 450l0 1M460 450l0 1",
    );
    expect(part(svg, "district")).toBe("M339 350l1-1 0-349 120 0 0 349 1 1-1 0 0 100-120 0 0-100z");
    expect(part(svg, "village")).toBe("M460 350l0 100-120 0 0-100z");
  });

  test("its window is never less than a few kilometres, nor less than a village of far islands", () => {
    const window = (width: number, height: number) => {
      const found = villageBox({ box: { west: 107, south: -7, east: 107 + width, north: -7 + height } });
      // The village stays in the middle.
      expect((found.west + found.east) / 2).toBeCloseTo(107 + width / 2, 9);
      expect((found.south + found.north) / 2).toBeCloseTo(-7 + height / 2, 9);
      expect(found.north - found.south).toBeCloseTo(found.east - found.west, 9);
      return Number((found.east - found.west).toFixed(9));
    };
    expect([window(0.001, 0.001), window(0.05, 0.02), window(0.02, 0.05)]).toEqual([0.036, 0.35, 0.35]);
    expect([window(0.5, 0.1), window(3, 1)]).toEqual([1, 3.6]);
  });
});
