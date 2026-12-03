import { expect, test } from "vitest";
import { shakingAt } from "./shaking";

test("how strongly a quake was felt, as the research script that tested the rule has it", () => {
  expect(shakingAt(5, 10, 20)).toBeCloseTo(4.1636, 4);
  expect(shakingAt(4.1, 12, 5)).toBeCloseTo(3.7179, 4);
  expect(shakingAt(7.1, 30, 200)).toBeCloseTo(3.9499, 4);
  expect(shakingAt(6, 10, 0)).toBeCloseTo(6.3737, 4);
  expect(shakingAt(3.2, 12, 21.4)).toBeCloseTo(2.351, 3);
  expect(shakingAt(5.1, 10, 34)).toBeCloseTo(3.8006, 4);
});

test("no depth told is the usual one", () => {
  expect(shakingAt(5, null, 20)).toBe(shakingAt(5, 10, 20));
});
