import { expect, test } from "vitest";
import { ownCookieName } from "./cookies";

test("a cookie that says who someone is is locked to its host only under a parent others share", () => {
  expect(ownCookieName("device_key", "https://respon.bnpb.go.id")).toBe("__Host-device_key");
  expect(ownCookieName("device_key", "https://respon.ksbnpb.io")).toBe("device_key");
  expect(ownCookieName("device_key", "http://localhost:5173")).toBe("device_key");
  expect(ownCookieName("device_key", "http://127.0.0.1:5173")).toBe("device_key");
});
