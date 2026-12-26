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
  placeFor,
  regencyPoint,
  regencyRatio,
  wordsSize,
} from "./nationMap";
import { NATION, OCEANS, onNation } from "./nationProjection";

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
  test("Siaga's regencies and Awas's, each in its colour; Waspada has none", () => {
    const path = (level: 2 | 3, code: string) => `<path fill="${MAP_FILL[level]}" d="${landPath([code])}"/>`;
    expect(nationSvg([warning("32.01", 3), warning("11.08", 2), warning("73.71", 1)])).toBe(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9400 3600">${path(2, "11.08")}${path(3, "32.01")}</svg>`,
    );
  });

  test("neighbours are one land, and a code with no land draws nothing", () => {
    const starts = (path: string) => path.split("M").length - 1;
    // Tarakan, a small island.
    expect(landPath(["65.71"])).toBe("M4646 614l-30 63-32-65 10-18z");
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

const isLand = (x: number, y: number) =>
  shapes.land.rows[Math.floor(y / shapes.land.size)]?.[Math.floor(x / shapes.land.size)] === "1";

test("the oceans' names lie on open sea", () => {
  expect(OCEANS.map(({ id }) => id)).toEqual(["south", "north"]);
  expect(OCEANS.flatMap(({ line }) => line.filter(([x, y]) => isLand(x, y)))).toEqual([]);
});

test("words take the room of the longer of their two lines, on the narrowest map with words on it", () => {
  // 1024 pixels show the map's 2350.
  const pixels = (width: number, height: number) => ({ width: (width * 2350) / 1024, height: (height * 2350) / 1024 });
  const near = ({ width, height }: { width: number; height: number }) => [width.toFixed(6), height.toFixed(6)];
  expect(near(wordsSize("Kab. Mempawah", ["BNJ"]))).toEqual(near(pixels(13 * 7.8 + 21 + 6, 38)));
  expect(near(wordsSize("Kota Ambon", ["GEL", "ROB"]))).toEqual(near(pixels(38 + 139 + 145 + 6, 38)));
});

describe("a place for the words of a mark in open sea", () => {
  const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
  const OCEAN = { x: 300, y: 750 };
  const place = (boxes: ReturnType<typeof box>[], width = 100, height = 40, mark = OCEAN) =>
    placeFor(mark, { width, height }, { boxes, lines: [] });
  // What is found when nothing is in the way: the words above a short steep line, from 312 to 412 and 641 to 681.
  const FIRST = { x: 312, y: 681, side: "right", up: true };
  const LEFT = { x: 288, y: 681, side: "left", up: true };

  test("near, up and to the right, else to the left, else down", () => {
    expect(place([])).toEqual(FIRST);
    expect(place([box(305, 0, 2350, 900)])).toEqual(LEFT);
    expect(place([box(0, 0, 2350, 700)])).toEqual({ x: 361, y: 715, side: "right", up: false });
  });

  test("10 clear of what is there on every side, never nearer", () => {
    const [right, above, left, below] = [
      box(422, 631, 430, 691),
      box(302, 600, 422, 631),
      box(290, 631, 302, 691),
      box(330, 691, 422, 700),
    ];
    for (const one of [right, above, left, below]) expect(place([one])).toEqual(FIRST);
    expect(place([{ ...right, left: 421 }])).toEqual(LEFT);
    expect(place([{ ...above, bottom: 632 }])).toEqual(LEFT);
    expect(place([{ ...left, right: 303 }])).toEqual({ x: 324, y: 684, side: "right", up: true });
    expect(place([{ ...below, top: 690 }])).toEqual(LEFT);
  });

  test("12 from the edges of the sheet, never nearer", () => {
    const right = [box(305, 0, 2350, 900)];
    expect([place(right, 276), place(right, 277)]).toEqual([LEFT, null]);
    const [north, left] = [{ x: 2000, y: 150 }, [box(0, 0, 1995, 900)]];
    const up = { x: 2012, y: 81, side: "right", up: true };
    expect([place(left, 326, 40, north), place(left, 327, 40, north)]).toEqual([up, null]);
    expect([place([], 100, 69, north), place([], 100, 70, north)]).toEqual([up, { ...up, x: 2024, y: 84 }]);
    const above = [box(0, 0, 2350, 745)];
    const down = { x: 366, y: 774, side: "right", up: false };
    expect([place(above, 100, 114), place(above, 100, 115)]).toEqual([
      down,
      { x: 525, y: 880, side: "right", up: true },
    ]);
  });

  test("its line crosses nothing, but may leave from the side of a box", () => {
    expect(place([box(303, 710, 311, 720)])).toEqual(LEFT);
    expect(place([box(250, 740, 300, 760)])).toEqual(FIRST);
    expect(place([box(300, 740, 350, 760)])).toEqual(LEFT);
    expect(place([box(280, 750, 320, 790)])).toEqual(FIRST);
    expect(place([box(200, 650, 400, 750)])).toEqual({ x: 366, y: 774, side: "right", up: false });
  });

  test("no other mark's line goes through them, starts in them or ends in them", () => {
    const past = (from: readonly [number, number], to: readonly [number, number]) =>
      placeFor(
        OCEAN,
        { width: 100, height: 40 },
        {
          boxes: [],
          lines: [
            [
              { x: from[0], y: from[1] },
              { x: to[0], y: to[1] },
            ],
          ],
        },
      );
    expect(past([350, 600], [380, 700])).toEqual(LEFT);
    expect(past([500, 660], [421, 660])).toEqual(LEFT);
    expect(past([421, 660], [500, 660])).toEqual(LEFT);
    expect(past([500, 660], [422, 660])).toEqual(FIRST);
  });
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

  // The names have one length, so only the places tell the regencies apart.
  const named = (codes: readonly string[], threats?: readonly string[]) =>
    nationMarks(codes.map((code) => ({ ...warning(code, 3, threats), regencyName: "Kab. Mempawah" })));
  const codesOf = (...codes: string[]) => named(codes).map(({ code }) => code);

  test("in a third of the country the one of most villages, whichever comes first", () => {
    // Purbalingga has 239 villages, Pesawaran 144.
    expect(codesOf("18.09", "33.03")).toEqual(["33.03"]);
    expect(codesOf("33.03", "18.09")).toEqual(["33.03"]);
  });

  test("the first, which a phone shows, has the least land straight below it", () => {
    expect(codesOf("15.05", "74.06")).toEqual(["74.06", "15.05"]);
    expect(codesOf("18.04", "62.08")).toEqual(["18.04", "62.08"]);
  });

  test("two of them stand 250 apart or more", () => {
    // 140 and 215 apart: too near, also where the second's words had room.
    expect(codesOf("33.23", "35.75")).toEqual(["33.23"]);
    expect(codesOf("32.01", "33.14")).toEqual(["32.01"]);
    // 250.4 apart. The second's words go up: down, their line would run over the first's dot.
    expect(named(["32.74", "62.08"]).map(({ code, label }) => [code, label?.x, label?.y])).toEqual([
      ["32.74", 726, 789],
      ["62.08", 633, 101],
    ]);
  });

  test("the second threat is left out where both find no room", () => {
    expect(named(["11.01"], ["GEL", "ROB", "CEX"])[0]?.threats).toEqual(["GEL"]);
    expect(named(["33.08"], ["GEL", "ROB", "CEX"])[0]?.threats).toEqual(["GEL", "ROB"]);
  });

  test("three at most, one in each third of the country, the one of most villages", () => {
    const marks = nationMarks(CODES.map((code) => warning(code, 3)));
    expect(marks).toHaveLength(3);
    expect(marks.map(({ x }) => Math.floor((x / NATION.width) * 3)).sort()).toEqual([0, 1, 2]);
  });

  test("each one's words stand on the open sea near it, at the foot of a line over little land", () => {
    const placeOfWords = (code: string) => {
      const label = named([code])[0]?.label;
      return label && `${label.x} ${label.y} ${label.side} ${label.up ? "up" : "down"}`;
    };
    const WORDS = {
      "11.01": "208 106 right up",
      "11.08": "216 25 right down",
      "12.04": "215 121 right up",
      "13.01": "511 755 right down",
      "17.01": "513 791 right down",
      "18.04": "522 764 right down",
      "51.01": "954 787 left down",
      "52.01": "1021 791 left down",
      "53.01": "1551 862 right up",
      "61.02": "635 142 left up",
      "73.05": "1078 793 left down",
      "93.01": "2228 756 left down",
    };
    expect(Object.fromEntries(Object.keys(WORDS).map((code) => [code, placeOfWords(code)]))).toEqual(WORDS);
  });

  // Without him their words would stand further right, under his feet: at "1982 755 right" and "2226 800 left".
  test("words in the far east leave Sigap his place at the map's foot", () => {
    const placeOf = (code: string, regencyName: string, threats: string[]) =>
      nationMarks([{ ...warning(code, 3, threats), regencyName }])[0]?.label;
    expect(placeOf("96.04", "Kab. Tambrauw", ["BNJ"])).toMatchObject({ x: 1844, y: 755, side: "left" });
    expect(placeOf("91.03", "Kab. Jayapura", ["API", "CEX"])).toMatchObject({ x: 2112, y: 758, side: "left" });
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
  const days = Array.from({ length: 6 }, (_, day) =>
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

  test("words lie on open sea, on the sheet, clear of the counts, of Sigap and of each other", () => {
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
        // Where he leans over the panel, in a window 72rem wide and in a narrower one (measured in a browser).
        expect(box.right > 2243 && box.bottom > 780).toBe(false);
        expect(box.right > 2223 && box.bottom > 854).toBe(false);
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
    expect(named).toBeGreaterThan(10);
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
