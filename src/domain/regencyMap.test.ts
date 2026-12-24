import { describe, expect, test } from "vitest";
import { type Box, boxRatio, regencyBox, regencySvg, type VillageShape, villageBox, villageSvg } from "./regencyMap";

// A village as a square of land from its south west corner, in degrees.
const square = (code: string, west: number, south: number, size = 0.1, hole?: Box): VillageShape => {
  const ring = (box: Box): [number, number][] => [
    [box.west, box.south],
    [box.east, box.south],
    [box.east, box.north],
    [box.west, box.north],
    [box.west, box.south],
  ];
  const box = { west, south, east: west + size, north: south + size };
  return {
    code,
    centre: { lat: south + size / 2, lon: west + size / 2 },
    box,
    rings: [ring(box), ...(hole ? [ring(hole)] : [])],
  };
};
const part = (svg: string, id: string) =>
  new RegExp(`<symbol id="${id}" viewBox="([^"]+)" preserveAspectRatio="xMidYMid (\\w+)"><path [^>]*d="([^"]*)"`).exec(
    svg,
  ) as unknown as [string, string, string, string];
const rings = (path: string) => path.split("M").length - 1;

// Four villages in a row, each a hair from the next as their outlines are.
const ROW = [0, 1, 2, 3].map((n) => square(`32.01.01.100${n}`, 107 + n * 0.1005, -7));

describe("a regency's drawing", () => {
  test("its villages make one land, a border between each two, and a dot each", () => {
    const svg = regencySvg(ROW);
    const [, box, fit, land] = part(svg, "land");
    expect(box.split(" ").slice(0, 3)).toEqual(["0", "0", "1200"]);
    expect(fit).toBe("meet");
    expect(rings(land)).toBe(1);
    expect(land.endsWith("z")).toBe(true);
    expect(rings(part(svg, "lines")[3])).toBe(3);
    expect(part(svg, "dots")[3].match(/h0/g)).toHaveLength(4);
    expect(svg).toContain('vector-effect="non-scaling-stroke"');
  });

  test("a town of another regency inside it stays a hole; a crack between outlines does not", () => {
    const town = { west: 107.03, south: -6.97, east: 107.07, north: -6.93 };
    expect(rings(part(regencySvg([square("32.01.01.1000", 107, -7, 0.1, town), ...ROW.slice(1)]), "land")[3])).toBe(2);
    const crack = { west: 107.03, south: -6.97, east: 107.036, north: -6.965 };
    expect(rings(part(regencySvg([square("32.01.01.1000", 107, -7, 0.1, crack), ...ROW.slice(1)]), "land")[3])).toBe(1);
  });

  test("islands apart are lands apart", () => {
    const islands = [ROW[0], ROW[1], square("32.01.01.1009", 107.05, -7.4)] as VillageShape[];
    expect(rings(part(regencySvg(islands), "land")[3])).toBe(2);
  });
});

describe("the box a regency is drawn in", () => {
  const box = { west: 107, south: -7, east: 107.4015, north: -6.9 };
  const near = (found: Box, wanted: Box) => {
    for (const side of ["west", "south", "east", "north"] as const) expect(found[side]).toBeCloseTo(wanted[side], 6);
  };

  test("goes round its villages, not out to an island far off, but to one that reaches them", () => {
    near(regencyBox(ROW), box);
    near(regencyBox([...ROW, square("32.01.02.1001", 112, -5)]), box);
    const long = { ...square("32.01.02.1002", 107.4, -7, 4), rings: [] };
    near(regencyBox([...ROW, long]), { west: 107, south: -7, east: 111.4, north: -3 });
  });

  test("its ratio is the drawing's", () => {
    const [, sheet] = part(regencySvg(ROW), "land");
    const [, , width, height] = sheet.split(" ").map(Number) as [number, number, number, number];
    expect(boxRatio(regencyBox(ROW))).toBeCloseTo(width / height, 6);
  });
});

describe("the land around a village", () => {
  test("the village, its district and the land beyond, filling the room it is given", () => {
    const village = ROW[1] as VillageShape;
    const around = [...ROW, square("32.01.02.1001", 107.1005, -6.8995), square("32.02.01.1001", 107, -7.1005)];
    const svg = villageSvg(village, around);
    expect(part(svg, "land")[2]).toBe("slice");
    expect(rings(part(svg, "village")[3])).toBe(1);
    expect(rings(part(svg, "district")[3])).toBe(1);
    expect(part(svg, "district")[3]).not.toBe(part(svg, "land")[3]);
    expect(rings(part(svg, "lines")[3])).toBeGreaterThan(3);
  });

  test("its window is never less than a few kilometres, nor less than a village of far islands", () => {
    const width = (box: Box) => box.east - box.west;
    expect(width(villageBox(square("a", 107, -7, 0.001)))).toBeCloseTo(0.036, 6);
    expect(width(villageBox(square("a", 107, -7, 0.05)))).toBeCloseTo(0.35, 6);
    expect(width(villageBox(square("a", 107, -7, 0.5)))).toBeCloseTo(1, 6);
    expect(width(villageBox(square("a", 107, -7, 3)))).toBeCloseTo(3.6, 6);
  });
});
