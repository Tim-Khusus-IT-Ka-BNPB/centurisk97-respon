import { afterEach, expect, test, vi } from "vitest";
import { dropLink, keepLink, keptLink } from "./trackedLink";

afterEach(() => vi.unstubAllGlobals());

test("the link last opened in this tab is kept, for this tab alone", () => {
  sessionStorage.clear();
  expect(keptLink()).toBeNull();
  keepLink("#t=one");
  keepLink("#t=two");
  expect(keptLink()).toBe("#t=two");
  expect(localStorage).toHaveLength(0);
  dropLink();
  expect(keptLink()).toBeNull();
});

test("a browser that refuses storage keeps none, and nothing breaks", () => {
  const refuse = () => {
    throw new Error("refused");
  };
  vi.stubGlobal("sessionStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
  keepLink("#t=one");
  dropLink();
  expect(keptLink()).toBeNull();
});
