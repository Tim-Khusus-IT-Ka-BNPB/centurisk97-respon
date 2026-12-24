import { expect, test } from "vitest";
import { movesApart, namesBeside } from "./apart";

const at = (x: number, y = 100) => ({ x, y, size: 40 });
const small = (x: number, y: number, size = 10) => ({ x, y, size });

test("marks with room between them stay where they are", () => {
  expect(movesApart([small(0, 0), small(10, 0)])).toEqual([
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ]);
});

test("two that lie on one another each give half of what they lack, away from the other", () => {
  expect(movesApart([small(50, 50), small(50, 44)])).toEqual([
    { x: 0, y: 2 },
    { x: 0, y: -2 },
  ]);
});

test("two at one place part to the left and the right, by the room the two need", () => {
  expect(movesApart([small(5, 5), small(5, 5)])).toEqual([
    { x: -5, y: 0 },
    { x: 5, y: 0 },
  ]);
});

test("in a crowd none goes further than half its own width: each still covers its place", () => {
  const crowd = Array.from({ length: 12 }, (_, index) => small(100 + index, 100 - (index % 3), 40));
  for (const { x, y } of movesApart(crowd)) expect(Math.hypot(x, y)).toBeLessThanOrEqual(20.001);
});

test("a name stands to the right of its mark, or to the left where the map ends", () => {
  expect(namesBeside([at(50), at(270, 160)], [100, 100], 300)).toEqual(["right", "left"]);
});

test("a name keeps clear of other marks and of the names before it", () => {
  // The second mark takes the first name's right side; the third's right is the edge, and its left that second mark.
  expect(namesBeside([at(150), at(190), at(280)], [100, 0, 100], 300)).toEqual(["left", null, null]);
  // One line below, both names have room; on the same line the second has none left.
  expect(namesBeside([at(30), at(30, 143)], [100, 100], 300)).toEqual(["right", "right"]);
  expect(namesBeside([at(30), at(210)], [100, 90], 240)).toEqual(["right", null]);
});
