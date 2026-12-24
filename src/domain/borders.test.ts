import { describe, expect, test } from "vitest";
import { type Border, type Corner, NOBODY, pathOf, ringsOf, simplified, traceBorders } from "./borders";

// A grid written as a picture: a letter is an owner, a dot nobody's.
function gridOf(...rows: readonly string[]) {
  const cells = rows.join("").split("");
  const owners = Int32Array.from(cells, (cell) => (cell === "." ? NOBODY : cell.charCodeAt(0) - 97));
  return traceBorders(owners, rows[0]?.length as number, rows.length);
}
const letter = (owner: number) => (owner === NOBODY ? "." : String.fromCharCode(97 + owner));
// A border as its owner on the left, the one on the right, and its corners.
const told = (borders: readonly Border[]) =>
  borders.map(({ left, right, corners }) => `${letter(left)}${letter(right)} ${corners.join(" ")}`);
const landOf = (borders: readonly Border[], owners: string) =>
  ringsOf(borders, (owner) => owners.includes(letter(owner))).map((ring) => ring.join(" "));

describe("borders on a grid", () => {
  test("each is traced once, from one meeting of three to the next, turning only where it turns", () => {
    expect(told(gridOf("aabb", "aabb"))).toEqual([".b 2,0 4,0 4,2 2,2", "ba 2,0 2,2", "a. 2,0 0,0 0,2 2,2"]);
  });

  test("one that meets no other closes on itself", () => {
    expect(told(gridOf("aaaa", "abba", "aaaa"))).toEqual([".a 0,0 4,0 4,3 0,3 0,0", "ab 1,1 3,1 3,2 1,2 1,1"]);
    expect(told(gridOf("..a", "...", "b.."))).toEqual([".a 2,0 3,0 3,1 2,1 2,0", ".b 0,2 1,2 1,3 0,3 0,2"]);
  });

  test("one along the grid's foot or its right side, or that leaves both its meetings upwards, is whole", () => {
    expect(told(gridOf("aaaa", "abca"))).toContain("b. 1,2 2,2");
    expect(told(gridOf("aa", "ab", "ac", "aa"))).toContain(".b 2,1 2,2");
    expect(told(gridOf(".b.", "aaa"))).toContain(".b 1,1 1,0 2,0 2,1");
  });

  test("regions that touch at a corner alone keep apart", () => {
    const borders = gridOf("ab", "ba");
    expect(told(borders)).toEqual([
      ".b 1,0 2,0 2,1",
      "ba 1,0 1,1",
      "a. 1,0 0,0 0,1",
      "ab 0,1 1,1",
      "b. 0,1 0,2 1,2",
      "ba 1,1 2,1",
      "ab 1,1 1,2",
      ".a 2,1 2,2 1,2",
    ]);
  });
});

describe("the land of some owners", () => {
  test("neighbours join without a seam, and what lies inside them and is not theirs is a hole", () => {
    const borders = gridOf("aabb", "accb", "aabb");
    // The land's own ring walks round it to the right, the hole's to the left.
    expect(landOf(borders, "ab")).toEqual(["4,0 4,3 2,3 0,3 0,0 2,0", "3,2 3,1 2,1 1,1 1,2 2,2"]);
    expect(landOf(borders, "c")).toEqual(["3,1 3,2 2,2 1,2 1,1 2,1"]);
    expect(landOf(borders, "")).toEqual([]);
  });

  test("lands apart are rings apart, also where they touch at a corner", () => {
    expect(landOf(gridOf("a.b", "..."), "ab")).toEqual(["1,0 1,1 0,1 0,0", "3,0 3,1 2,1 2,0"]);
    expect(landOf(gridOf(".a.", "a.a", ".a."), "a")).toEqual([
      "3,1 3,2 2,2 2,3 1,3 1,2 2,2 2,1",
      "1,1 1,0 2,0 2,1",
      "1,2 0,2 0,1 1,1",
    ]);
  });
});

describe("a simpler border", () => {
  const line = (...corners: readonly Corner[]): Border => ({ left: 0, right: 1, corners });
  const stairs = line([0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [30, 2], [30, 40]);

  test("small corners go, large ones and the ends stay", () => {
    expect(simplified(stairs, 2)).toEqual(line([0, 0], [2, 2], [30, 2], [30, 40]));
  });

  test("a corner goes when it cuts off no more than it may", () => {
    const corner = line([3, 7], [5, 8], [7, 11]);
    expect(simplified(corner, 1)).toEqual(corner);
    expect(simplified(corner, 2)).toEqual(line([3, 7], [7, 11]));
  });

  test("a corner that may not go stays", () => {
    expect(simplified(stairs, 2, (_a, [x, y]) => x !== 1 || y !== 1)).toEqual(
      line([0, 0], [1, 1], [2, 2], [30, 2], [30, 40]),
    );
  });

  test("a border closed on itself keeps a triangle, whatever its size", () => {
    expect(simplified(line([1, 1], [3, 1], [3, 2], [1, 2], [1, 1]), 1000)).toEqual(
      line([1, 1], [3, 2], [1, 2], [1, 1]),
    );
    // One that ends in the row or the column it began in is not closed.
    expect(simplified(line([1, 1], [3, 1], [3, 2], [1, 2]), 1000)).toEqual(line([1, 1], [1, 2]));
    expect(simplified(line([1, 1], [1, 2], [3, 2], [3, 1]), 1000)).toEqual(line([1, 1], [3, 1]));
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
