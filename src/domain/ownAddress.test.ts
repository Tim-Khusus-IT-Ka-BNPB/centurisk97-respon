import { expect, test } from "vitest";
import { isOwnAddress } from "./ownAddress";

test.each([
  ["/", true],
  ["/desk?view=map#list", true],
  ["/%2F/other.test", true],
  ["//other.test/desk", false],
  ["/\\other.test", false],
  ["/\t/other.test", false],
  ["/\n/other.test", false],
  ["/\r\\other.test", false],
  ["//", false],
  ["desk", false],
  ["https://respon.test/desk", false],
  ["https://other.test/", false],
  ["", false],
  [null, false],
])("%j is a page of this site: %s", (address, own) => {
  expect(isOwnAddress(address, "https://respon.test/info?regency=11.08")).toBe(own);
});
