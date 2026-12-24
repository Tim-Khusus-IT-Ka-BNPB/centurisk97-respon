import { describe, expect, test } from "vitest";
import shapes from "../../db/reference/nation-shapes.json" with { type: "json" };
import type { RegencyWarning } from "./forecast";
import {
  besideMarks,
  landPath,
  MAP_FILL,
  type NationMark,
  nationMarks,
  nationSvg,
  regencyPoint,
  regencyRatio,
} from "./nationMap";
import { NATION, onNation } from "./nationProjection";

const CODES = Object.keys(shapes.regencies);
const warning = (regencyCode: string, level: 1 | 2 | 3, threats: readonly string[] = ["LSR"]): RegencyWarning => ({
  regencyCode,
  regencyName: `Kab. ${regencyCode}`,
  provinceName: "Uji",
  level,
  threats,
});
const placeOf = (code: string) =>
  (shapes.regencies as unknown as Record<string, [x: number, y: number, villages: number, ratio: number]>)[code] as [
    number,
    number,
    number,
    number,
  ];

describe("the coloured land", () => {
  const paths = (svg: string) => [...svg.matchAll(/<path fill="([^"]+)" d="([^"]*)"/g)].map((one) => one.slice(1, 3));

  test("Siaga's regencies and Awas's, each in its colour; Waspada has none", () => {
    const svg = nationSvg([warning("32.01", 3), warning("11.08", 2), warning("73.71", 1)]);
    expect(svg).toContain(`viewBox="0 0 ${NATION.width * shapes.cells} ${NATION.height * shapes.cells}"`);
    expect(paths(svg)).toEqual([
      [MAP_FILL[2], landPath(["11.08"])],
      [MAP_FILL[3], landPath(["32.01"])],
    ]);
  });

  test("neighbours are one land, and a code with no land draws nothing", () => {
    const starts = (path: string) => path.split("M").length - 1;
    expect(starts(landPath(["32.01"]))).toBeGreaterThan(0);
    expect(starts(landPath(["32.01", "32.71"]))).toBeLessThanOrEqual(starts(landPath(["32.01"])));
    expect(landPath(["99.99"])).toBe("");
    // The whole country leaves no seam: one outline.
    expect(starts(landPath(CODES))).toBe(1);
  });
});

test("a place on the globe is a point on the sheet, and a regency's map has its ratio", () => {
  expect(onNation(94.5, 6.5)).toEqual({ x: 0, y: 0 });
  const [x, y] = placeOf("32.01");
  const bogor = onNation(106.8, -6.5);
  expect(Math.hypot(bogor.x - x, bogor.y - y)).toBeLessThan(20);
  expect(regencyRatio("32.01")).toBeCloseTo(1.68, 1);
  expect(regencyRatio("99.99")).toBeNull();
  expect(regencyPoint("32.01")).toEqual({ x, y });
  expect(regencyPoint("99.99")).toBeNull();
});

describe("the regencies the map names", () => {
  test("none below Siaga; Siaga's when none is at Awas; else Awas's alone", () => {
    expect(nationMarks([])).toEqual([]);
    expect(nationMarks([warning("32.01", 1)])).toEqual([]);
    expect(nationMarks([warning("32.01", 2)]).map((one) => [one.code, one.level])).toEqual([["32.01", 2]]);
    expect(nationMarks([warning("32.01", 2), warning("11.08", 3)]).map((one) => one.code)).toEqual(["11.08"]);
  });

  test("the name, the first two threats and the place, on a dot of its own; one with no village is left out", () => {
    const [mark] = nationMarks([warning("92.03", 3), warning("32.01", 3, ["BNJ", "LSR", "CEX"])]);
    const [x, y] = placeOf("32.01");
    expect(mark).toMatchObject({ code: "32.01", name: "Kab. 32.01", level: 3, threats: ["BNJ", "LSR"], x, y });
  });

  test("three at most, one in each third of the country, the one of most villages", () => {
    const marks = nationMarks(CODES.map((code) => warning(code, 3)));
    expect(marks).toHaveLength(3);
    expect(marks.map(({ x }) => Math.floor((x / NATION.width) * 3)).sort()).toEqual([0, 1, 2]);
  });

  test("one with no open sea near it for its words is named all the same, with no place on the map", () => {
    // Humbang Hasundutan lies in the middle of Sumatra.
    const [mark, ...others] = nationMarks([
      { ...warning("12.16", 3, ["GEL", "ROB", "CEX"]), regencyName: "Kab. Humbang Hasundutan" },
    ]);
    expect(mark).toMatchObject({ code: "12.16", threats: ["GEL", "ROB"], label: null });
    expect(others).toEqual([]);
    // Fak Fak has no village in the place data, so no point on the map either.
    expect(nationMarks([warning("92.03", 3)])).toEqual([]);
  });

  // Every day's outlook is another: many made-up ones, always the same.
  let seed = 7;
  const random = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const THREATS = ["BNJ", "LSR", "API", "ASP", "GEL", "ROB", "CEX"];
  const days = Array.from({ length: 120 }, (_, day) =>
    CODES.filter(() => random() < ([0.004, 0.05, 0.4][day % 3] as number)).map((code) => ({
      ...warning(
        code,
        3,
        THREATS.filter(() => random() < 0.3)
          .concat("BNJ")
          .slice(0, 3),
      ),
      regencyName: day % 2 === 0 ? "Kab. Mempawah" : "Kab. Pangkajene Dan Kepulauan",
    })),
  );
  const isLand = (x: number, y: number) =>
    shapes.land.rows[Math.floor(y / shapes.land.size)]?.[Math.floor(x / shapes.land.size)] === "1";
  // The room each name takes on the narrowest map with words on it, 64rem wide: as measured in a browser, with its gap.
  const roomOf = ({ name, label }: NationMark) => {
    if (label === null) return [];
    const width = ((name === "Kab. Mempawah" ? 128 : 238) * NATION.width) / 1024;
    const height = (38 * NATION.width) / 1024;
    return [
      {
        left: label.side === "right" ? label.x : label.x - width,
        right: label.side === "right" ? label.x + width : label.x,
        top: label.up ? label.y - height : label.y,
        bottom: label.up ? label.y : label.y + height,
      },
    ];
  };

  test("words lie on open sea, on the sheet, clear of the counts and of each other", () => {
    let named = 0;
    const onLand: string[] = [];
    for (const day of days) {
      const boxes = nationMarks(day).flatMap(roomOf);
      named += boxes.length;
      for (const [index, box] of boxes.entries()) {
        expect(Math.min(box.left, box.top)).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(NATION.width);
        expect(box.bottom).toBeLessThanOrEqual(NATION.height);
        expect(box.right > 760 && box.top < 150).toBe(false);
        for (let x = box.left; x <= box.right; x += 10)
          for (let y = box.top; y <= box.bottom; y += 10) if (isLand(x, y)) onLand.push(`${x} ${y}`);
        for (const other of boxes.slice(index + 1))
          expect(
            box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom,
          ).toBe(false);
      }
    }
    expect(onLand).toEqual([]);
    // Most days name three.
    expect(named).toBeGreaterThan(200);
  });
});

test("beside the regencies the map names stands another: the highest level, then most villages, with its own map", () => {
  const all = [
    warning("32.01", 3),
    warning("16.04", 2),
    warning("11.08", 2, ["LSR", "BNJ", "ROB"]),
    warning("73.71", 1),
  ];
  const marks = nationMarks(all);
  expect(marks.map((one) => one.code)).toEqual(["32.01"]);
  // Aceh Utara has more villages than Lahat.
  expect(besideMarks(all, marks)).toEqual({
    code: "11.08",
    name: "Kab. 11.08",
    level: 2,
    threats: ["LSR", "BNJ"],
    ratio: regencyRatio("11.08"),
  });
  expect(besideMarks(all, [])?.code).toBe("32.01");
  // Never one at Waspada, nor one not in the place data.
  expect(besideMarks([warning("73.71", 1), warning("99.99", 3)], [])).toBeUndefined();
});
