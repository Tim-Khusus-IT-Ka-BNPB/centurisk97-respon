import type { TopicTranslations } from "./topicCheck.ts";

const FILES = import.meta.glob<TopicTranslations>("./education/*.json", { eager: true, import: "default" });

// The machine translations of the preparedness topics, one file per language, made by
// pnpm education:translate. Read on the server only, like the catalogue's languages.
export const TOPIC_TRANSLATIONS: ReadonlyMap<string, TopicTranslations> = new Map(
  Object.entries(FILES).map(([path, topics]) => [path.slice("./education/".length, -".json".length), topics]),
);
