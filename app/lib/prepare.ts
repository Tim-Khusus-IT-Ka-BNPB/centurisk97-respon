import type { Education } from "../../src/contract/education";

export type PrepareTopic = Education["topics"][number];

// The address part of a topic on /prepare, the same from a help hit, a jump or the topic list.
export const topicAnchor = (id: string) => `prepare-${id}`;

// The two groups the page shows, hazards first, each in the source's order; an empty one is left out.
export function topicGroups(topics: readonly PrepareTopic[]) {
  return (["hazard", "ready"] as const)
    .map((kind) => ({ kind, topics: topics.filter((topic) => topic.kind === kind) }))
    .filter((group) => group.topics.length > 0);
}
