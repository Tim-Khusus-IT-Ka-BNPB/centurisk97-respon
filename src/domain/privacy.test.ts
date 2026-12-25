import { expect, test } from "vitest";
import { agreedVersion, PRIVACY } from "./privacy";

test("the version agreed to is the page's own, up to the newest; a page that tells none is from before 10", () => {
  expect([1, 9, PRIVACY.version].map(agreedVersion)).toEqual([1, 9, PRIVACY.version]);
  expect([PRIVACY.version + 1, 2 ** 40].map(agreedVersion)).toEqual([PRIVACY.version, PRIVACY.version]);
  expect([undefined, null, Number.NaN, 0, -1, 1.5].map(agreedVersion)).toEqual([9, 9, 9, 9, 9, 9]);
});
