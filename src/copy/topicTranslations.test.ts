import { describe, expect, test } from "vitest";
import seeded from "../../db/reference/education.json";
import { type EducationFile, shownTopics, topicLists, topicText } from "../domain/education";
import { textVersion } from "../platform/keys";
import { LANGUAGES } from "./languages";
import { topicLineProblem } from "./topicCheck";
import { TOPIC_TRANSLATIONS } from "./topicTranslations";

const languages = LANGUAGES.map(([id]) => id as string).filter((id) => id !== "id");
// The shown topics of the text in use, each with the version its translations are filed under.
const topics = await Promise.all(
  shownTopics(seeded as EducationFile).map(async (topic) => ({ topic, version: await textVersion(topicText(topic)) })),
);

describe("the machine translations of the preparedness topics", () => {
  test("there is one file for each language but Indonesian", () => {
    expect([...TOPIC_TRANSLATIONS.keys()].sort()).toEqual([...languages].sort());
  });

  test("every topic of the text in use was tried in every language", () => {
    for (const language of languages) {
      const made = TOPIC_TRANSLATIONS.get(language) ?? {};
      const missing = topics.filter(({ version }) => !(version in made)).map(({ topic }) => topic.id);
      expect(missing, language).toEqual([]);
    }
  });

  test("every stored line keeps its place and passes the checks against its Indonesian line", () => {
    const problems: string[] = [];
    for (const language of languages)
      for (const { topic, version } of topics) {
        // A topic given up is shown in Indonesian: nothing of it is stored.
        const made = TOPIC_TRANSLATIONS.get(language)?.[version] ?? null;
        if (made === null) continue;
        const check = (where: string, source: string, translated: string | null) => {
          const problem = translated === null ? null : topicLineProblem(source, translated, language);
          if (problem !== null) problems.push(`${language} ${topic.id} ${where}: ${problem}`);
        };
        check("title", topic.judul, made.title);
        check("summary", topic.ringkas, made.summary);
        const lists = topicLists(topic);
        if (Object.keys(made.lists).join() !== lists.map((list) => list.kind).join())
          problems.push(`${language} ${topic.id}: its lists are not the Indonesian ones`);
        for (const { kind, lines } of lists) {
          const told = made.lists[kind] ?? [];
          if (told.length !== lines.length) problems.push(`${language} ${topic.id} ${kind}: not line for line`);
          lines.forEach((line, at) => {
            check(`${kind}.${at}`, line, told[at] ?? null);
          });
        }
      }
    expect(problems).toEqual([]);
  });
});
