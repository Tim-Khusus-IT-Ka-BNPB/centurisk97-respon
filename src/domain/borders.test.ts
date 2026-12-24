import { describe, expect, test } from "vitest";
import { type Border, type Corner, NOBODY, pathOf, ringsOf, simplified, traceBorders } from "./borders";

// A grid written as a picture: a letter is an owner, a dot nobody's.
function gridOf(...rows: readonly string[]) {
  const cells = rows.join("").split("");
  const owners = Int32Array.from(cells, (cell) => (cell === "." ? NOBODY : cell.charCodeAt(0) - 97));
  return traceBorders(owners, rows[0]?.length as number, rows.length);
}
const [A, B, C] = [0, 1, 2];
const between = (borders: readonly Border[], one: number, other: number) =>
  borders.filter(({ left, right }) => [left, right].sort().join() === [one, other].sort().join());
// Twice the area inside a ring, told by its corners; negative the other way round.
const area = (ring: readonly Corner[]) =>
  ring.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = ring[(index + 1) % ring.length] as Corner;
    return sum + (x * nextY - nextX * y) / 2;
  }, 0);

describe("borders on a grid", () => {
  test("each is traced once, from one meeting of three to the next, turning only where it turns", () => {
    const borders = gridOf("aabb", "aabb");
    expect(borders).toHaveLength(3);
    const [middle] = between(borders, A, B) as [Border];
    expect(middle.corners.toSorted(([, a], [, b]) => a - b)).toEqual([
      [2, 0],
      [2, 2],
    ]);
    expect(between(borders, A, NOBODY)).toHaveLength(1);
    expect(between(borders, B, NOBODY)).toHaveLength(1);
  });

  test("one region inside another has a border that closes on itself", () => {
    const [round] = between(gridOf("aaaa", "abba", "aaaa"), A, B) as [Border];
    expect(round.corners).toHaveLength(5);
    expect(round.corners[0]).toEqual(round.corners.at(-1));
  });

  test("regions that touch at a corner alone keep apart", () => {
    const borders = gridOf("ab", "ba");
    expect(between(borders, A, B)).toHaveLength(4);
    expect(ringsOf(borders, (owner) => owner === A).reduce((sum, ring) => sum + Math.abs(area(ring)), 0)).toBe(2);
  });
});

describe("the land of some owners", () => {
  test("neighbours join without a seam, and what lies inside them and is not theirs is a hole", () => {
    const borders = gridOf("aabb", "accb", "aabb");
    const rings = ringsOf(borders, (owner) => owner === A || owner === B);
    expect(rings.map(area).toSorted((a, b) => b - a)).toEqual([12, -2]);
    expect(ringsOf(borders, (owner) => owner === C).map(area)).toEqual([2]);
    expect(ringsOf(borders, () => false)).toEqual([]);
  });
});

describe("a simpler border", () => {
  const stairs: Border = {
    left: A,
    right: B,
    corners: [
      [0, 0],
      [1, 0],
      [1, 1],
      [2, 1],
      [2, 2],
      [30, 2],
      [30, 40],
    ],
  };

  test("small corners go, large ones and the ends stay", () => {
    expect(simplified(stairs, 2).corners).toEqual([
      [0, 0],
      [2, 2],
      [30, 2],
      [30, 40],
    ]);
  });

  test("a corner that may not go stays", () => {
    const corners = simplified(stairs, 2, (_a, [x, y]) => x !== 1 || y !== 1).corners;
    expect(corners).toContainEqual([1, 1]);
  });

  test("a border closed on itself keeps a triangle, whatever its size", () => {
    const [round] = between(gridOf("aaaa", "abba", "aaaa"), A, B) as [Border];
    expect(simplified(round, 1000).corners).toHaveLength(4);
  });
});

test("a path is written by its steps, closed or open", () => {
  const line: Corner[] = [
    [10, 5],
    [12, 5],
    [12, 1],
  ];
  expect(pathOf([line], true)).toBe("M10 5l2 0 0-4z");
  expect(pathOf([line, line], false)).toBe("M10 5l2 0 0-4M10 5l2 0 0-4");
});
