import { expect, test } from "vitest";
import { topicAnchor, topicGroups, topicIcon } from "./prepare";

test("each topic has its mark: a known hazard its own, an unknown one a warning, never the unknown mark", () => {
  expect(topicIcon({ id: "gempa", kind: "hazard", hazardType: "earthquake" })).toBe("activity");
  expect(topicIcon({ id: "baru", kind: "hazard", hazardType: null })).toBe("triangleAlert");
  expect(topicIcon({ id: "hoaks", kind: "ready", hazardType: null })).toBe("messageCircleX");
  expect(topicIcon({ id: "lain", kind: "ready", hazardType: null })).toBe("circleHelp");
  expect(topicAnchor("tas-siaga")).toBe("prepare-tas-siaga");
});

test("hazards come first, each group in the source's order, and an empty group is left out", () => {
  const topic = (id: string, kind: "hazard" | "ready") => ({ id, kind }) as Parameters<typeof topicGroups>[0][number];
  const groups = topicGroups([topic("tas", "ready"), topic("gempa", "hazard"), topic("banjir", "hazard")]);
  expect(groups.map((group) => [group.kind, group.topics.map((one) => one.id)])).toEqual([
    ["hazard", ["gempa", "banjir"]],
    ["ready", ["tas"]],
  ]);
  expect(topicGroups([topic("tas", "ready")]).map((group) => group.kind)).toEqual(["ready"]);
});
