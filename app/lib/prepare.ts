import type { Education } from "../../src/contract/education";
import type { IconName } from "../components/atoms/icons";
import { hazardIcon } from "./hazardIcons";

export type PrepareTopic = Education["topics"][number];

// The address part of a topic on /prepare, the same from a help hit, a jump or the topic list.
export const topicAnchor = (id: string) => `prepare-${id}`;

// One icon for each getting-ready topic of the source; one it does not know gets the help mark.
const READY_ICONS: Readonly<Record<string, IconName>> = {
  "tas-siaga": "clipboardCheck",
  "rencana-keluarga": "users",
  "peringatan-resmi": "bell",
  "kelompok-rentan": "heartCrack",
  "kesehatan-pengungsian": "stethoscope",
  hoaks: "messageCircleX",
  "cara-lapor": "send",
};

// A hazard the app knows has its own mark; one it does not know is a warning, never the unknown mark.
export const topicIcon = (topic: Pick<PrepareTopic, "id" | "kind" | "hazardType">): IconName =>
  topic.kind === "hazard"
    ? topic.hazardType === null
      ? "triangleAlert"
      : hazardIcon(topic.hazardType)
    : (READY_ICONS[topic.id] ?? "circleHelp");

// The two groups the page shows, hazards first, each in the source's order; an empty one is left out.
export function topicGroups(topics: readonly PrepareTopic[]) {
  return (["hazard", "ready"] as const)
    .map((kind) => ({ kind, topics: topics.filter((topic) => topic.kind === kind) }))
    .filter((group) => group.topics.length > 0);
}
