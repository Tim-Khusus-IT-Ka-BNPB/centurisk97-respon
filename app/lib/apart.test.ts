import { expect, test } from "vitest";
import { movesApart, namesBeside } from "./apart";

const ten = () => 10;

test("marks with room between them stay where they are", () => {
  expect(
    movesApart(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      ten,
    ),
  ).toEqual([
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ]);
});

test("one that lies on another moves away on its own side, just enough", () => {
  expect(
    movesApart(
      [
        { x: 50, y: 50 },
        { x: 50, y: 44 },
      ],
      ten,
    ),
  ).toEqual([
    { x: 0, y: 0 },
    { x: 0, y: -4 },
  ]);
});

test("two at one place part to the right, each by the room the two need", () => {
  expect(
    movesApart(
      [
        { x: 5, y: 5 },
        { x: 5, y: 5 },
      ],
      (one, other) => 20 + one + other,
    ),
  ).toEqual([
    { x: 0, y: 0 },
    { x: 21, y: 0 },
  ]);
});

const at = (x: number, y = 100) => ({ x, y, size: 40 });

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
