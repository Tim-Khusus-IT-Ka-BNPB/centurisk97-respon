import { referenceFile } from "../adapters/postgres/reports";
import type { Education } from "../contract/education";
import type { LanguageId } from "../copy/languages";
import type { TopicTranslations } from "../copy/topicCheck";
import { TOPIC_TRANSLATIONS } from "../copy/topicTranslations";
import {
  awaitingReview,
  checkEducationFile,
  type EducationTopic,
  shownTopics,
  TOPIC_HAZARDS,
  topicKind,
  topicLists,
  topicText,
} from "../domain/education";
import type { Database } from "../platform/database";
import { textVersion } from "../platform/keys";

type Topic = Education["topics"][number];

// A source is linked only over https; any other is named with no address. The file never says what
// a link opens, so a PDF is told by its address.
function sourceOf({ lembaga, judul, url }: EducationTopic["sumber"][number]): Topic["sources"][number] {
  const linked = url.startsWith("https://");
  return {
    organisation: lembaga,
    title: judul,
    url: linked ? url : null,
    pdf: linked && new URL(url).pathname.toLowerCase().endsWith(".pdf"),
  };
}

// A topic in the language asked for when a translation made from this very text exists; else in
// Indonesian. A line the translation lacks stays Indonesian and its place is named.
async function topicIn(topic: EducationTopic, language: LanguageId, made: TopicTranslations): Promise<Topic> {
  const hash = await textVersion(topicText(topic));
  const lists = topicLists(topic);
  const original = {
    title: topic.judul,
    summary: topic.ringkas,
    lists: lists.map(({ kind, lines }) => ({ kind, items: [...lines] })),
  };
  const shared = {
    id: topic.id,
    hash,
    kind: topicKind(topic),
    hazardType: TOPIC_HAZARDS[topic.id] ?? null,
    sources: topic.sumber.map(sourceOf),
  };
  const translated = made[hash] ?? null;
  if (translated === null)
    return {
      ...shared,
      language: "id",
      title: original.title,
      summary: original.summary,
      lists: original.lists.map((list) => ({ ...list, untranslated: [] })),
      original: null,
    };
  return {
    ...shared,
    language,
    title: translated.title,
    summary: translated.summary,
    lists: lists.map(({ kind, lines }) => {
      const told = translated.lists[kind] ?? [];
      return {
        kind,
        items: lines.map((line, at) => told[at] ?? line),
        untranslated: lines.flatMap((_, at) => ((told[at] ?? null) === null ? [at] : [])),
      };
    }),
    original,
  };
}

// The preparedness topics as the pages draw them, or null when none can be shown: no file is
// stored, it breaks its contract, or it holds nothing but the numbers topic.
export async function educationIn(
  db: Database,
  language: LanguageId,
  translations: ReadonlyMap<string, TopicTranslations> = TOPIC_TRANSLATIONS,
): Promise<Education | null> {
  const file = checkEducationFile(await referenceFile(db, "education"));
  if (file === null) return null;
  const shown = shownTopics(file);
  if (shown.length === 0) return null;
  const made = translations.get(language) ?? {};
  const topics = await Promise.all(shown.map((topic) => topicIn(topic, language, made)));
  return {
    dataDate: file.dibuat,
    version: await textVersion(topics.map((topic) => topic.hash).join(",")),
    awaitingReview: awaitingReview(file),
    language,
    topics,
  };
}
