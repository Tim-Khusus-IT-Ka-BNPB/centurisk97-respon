import type { TopicTranslations } from "./topicCheck.ts";
import { SPEAKER_CHECKED } from "./translated.ts";

const FILES = import.meta.glob<TopicTranslations>("./education/*.json", { eager: true, import: "default" });

// The machine translations of the preparedness topics, one file per language, made by
// pnpm education:translate. Read on the server only, like the catalogue's languages.
export const TOPIC_TRANSLATIONS: ReadonlyMap<string, TopicTranslations> = new Map(
  Object.entries(FILES).map(([path, topics]) => [path.slice("./education/".length, -".json".length), topics]),
);

// The ones shown: a language no speaker has checked shows the Indonesian, and its page says so.
export const SHOWN_TRANSLATIONS: ReadonlyMap<string, TopicTranslations> = new Map(
  [...TOPIC_TRANSLATIONS].filter(([language]) => SPEAKER_CHECKED.includes(language)),
);
