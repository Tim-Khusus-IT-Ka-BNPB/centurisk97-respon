import type { TopicTranslations } from "./topicCheck.ts";

const FILES = import.meta.glob<TopicTranslations>("./education/*.json", { eager: true, import: "default" });

// The machine translations of the preparedness topics, one file per language, made by
// pnpm education:translate. Read on the server only, like the catalogue's languages.
export const TOPIC_TRANSLATIONS: ReadonlyMap<string, TopicTranslations> = new Map(
  Object.entries(FILES).map(([path, topics]) => [path.slice("./education/".length, -".json".length), topics]),
);

// The languages whose topics are shown in it. The regional ones wait: a machine can turn a safety
// instruction around, so each joins only once a speaker has checked its file. Until then its page
// shows the Indonesian and says so.
const CHECKED: readonly string[] = ["en"];

export const SHOWN_TRANSLATIONS: ReadonlyMap<string, TopicTranslations> = new Map(
  [...TOPIC_TRANSLATIONS].filter(([language]) => CHECKED.includes(language)),
);
