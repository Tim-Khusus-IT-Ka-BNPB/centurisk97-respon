import { expect, test } from "vitest";
import { topicAnchor, topicGroups } from "./prepare";

test("a topic's place on the page is named by its id", () => {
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
