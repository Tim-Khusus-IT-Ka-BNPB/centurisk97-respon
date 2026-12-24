import { expect, test } from "vitest";
import { movesApart } from "./apart";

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
