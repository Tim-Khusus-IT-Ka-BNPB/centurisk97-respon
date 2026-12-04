import type { IconName } from "../components/atoms/icons";

export type Education = {
  readonly dataDate: string;
  readonly topics: readonly EducationTopic[];
};

export type EducationTopic = {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly lists: readonly { readonly kind: string; readonly items: readonly string[] }[];
  readonly sources: readonly { readonly organisation: string; readonly title: string; readonly url: string }[];
};

// The help centre's topics in the order of a reporter's journey. Catalogue keys are flat; which
// topic a question sits in lives here, as each question's stem under "help.".
export const HELP_TOPICS = [
  {
    id: "before",
    icon: "clipboardCheck",
    questions: [
      "reporting.emergency",
      "reporting.prepare",
      "reporting.steps",
      "reporting.free",
      "reporting.limits",
      "reporting.language",
      "reporting.forOthers",
      "reporting.missing",
    ],
  },
  {
    id: "while",
    icon: "messageSquare",
    questions: [
      "reporting.sigap",
      "reporting.storyLanguage",
      "reporting.placeRequired",
      "reporting.noVillageName",
      "reporting.media",
      "reporting.correct",
      "reporting.words",
      "reporting.tips",
    ],
  },
  {
    id: "after",
    icon: "clock",
    questions: [
      "after.who",
      "reporting.official",
      "after.track",
      "after.addNews",
      "after.contact",
      "after.notActioned",
      "after.meaning",
      "after.missingStatus",
    ],
  },
  { id: "info", icon: "sun", questions: ["info.outlook", "info.warnings", "info.numbers"] },
  {
    id: "privacy",
    icon: "shield",
    questions: ["reporting.whyNumber", "privacy.who", "privacy.location", "privacy.remove", "reporting.unsent"],
  },
  {
    id: "terms",
    icon: "fileText",
    questions: [
      "terms.displaced",
      "terms.familyCard",
      "terms.houseDamage",
      "terms.shakingScale",
      "terms.levels",
      "terms.agencies",
    ],
  },
  { id: "education", icon: "lifeBuoy", questions: [] },
] as const satisfies readonly { id: string; icon: IconName; questions: readonly string[] }[];

export type TopicId = (typeof HELP_TOPICS)[number]["id"];
export type Topic = { readonly id: TopicId; readonly icon: IconName; readonly questions: readonly string[] };

// The topics as this service can answer them: when it cannot send warnings to phones, the question
// that leads to them is not asked.
export const topicsFor = (warnings: boolean): readonly Topic[] =>
  warnings
    ? HELP_TOPICS
    : HELP_TOPICS.map((topic) => ({ ...topic, questions: topic.questions.filter((stem) => stem !== "info.warnings") }));

// Section addresses that the regroup retired, kept so old links land on the topic that took them over.
export const RETIRED_SECTIONS: Partial<Record<TopicId, readonly string[]>> = {
  before: ["help-reporting"],
  after: ["help-status"],
};

// An answer that names a page of the site leads there, as the privacy topic leads to the policy.
export const ANSWER_LINKS: Readonly<Record<string, { readonly to: string; readonly label: string }>> = {
  "info.numbers": { to: "/numbers", label: "help.more.numbers" },
};

export const questionId = (stem: string) => `q-${stem.replace(".", "-")}`;
export const hazardId = (topic: EducationTopic) => `q-education-${topic.id}`;
// The address of one question: the server opens it from the query, the browser scrolls to it by the hash.
export const questionHref = (id: string) => `/help?open=${id}#${id}`;

const QUERY_MAX = 80;

// The search term of an address's query, as typed, or null when there is none.
export function queryOf(params: URLSearchParams): string | null {
  const query = (params.get("q") ?? "").trim().slice(0, QUERY_MAX);
  return query === "" ? null : query;
}

// The question an address asks to open; anything that is not a question's id is ignored.
export function openOf(url: URL): string | null {
  const open = url.searchParams.get("open") ?? "";
  return /^q-[\w-]{1,60}$/.test(open) ? open : null;
}

const pattern = (query: string, flags: string) => new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), flags);

export type TextPart = { readonly text: string; readonly match: boolean; readonly at: number };

// The text cut around each match of the term, case ignored, for marking the matches; each part keeps
// where it starts, which names it among its siblings.
export function splitMatches(text: string, query: string | null): readonly TextPart[] {
  if (query === null) return [{ text, match: false, at: 0 }];
  const parts: TextPart[] = [];
  let last = 0;
  for (const found of text.matchAll(pattern(query, "giu"))) {
    if (found.index > last) parts.push({ text: text.slice(last, found.index), match: false, at: last });
    parts.push({ text: found[0], match: true, at: found.index });
    last = found.index + found[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), match: false, at: last });
  return parts;
}

export type HelpHit =
  | { readonly kind: "question"; readonly topic: TopicId; readonly stem: string }
  | { readonly kind: "hazard"; readonly topic: "education"; readonly hazard: EducationTopic };

// The words a hazard shows: its title, summary, lists and sources.
const hazardText = (topic: EducationTopic) =>
  [
    topic.title,
    topic.summary,
    ...topic.lists.flatMap((list) => list.items),
    ...topic.sources.map((source) => `${source.organisation}: ${source.title}`),
  ].join("\n");

// Every question whose question or answer, in the language the page is read in, holds the term, and
// every hazard shown whose words hold it. Nothing is sent anywhere: the page's own words are searched.
export function searchHelp(
  text: (key: string) => string,
  education: Education | null,
  query: string,
  topics: readonly Topic[] = HELP_TOPICS,
): readonly HelpHit[] {
  const matches = (words: string) => pattern(query, "iu").test(words);
  const hits: HelpHit[] = [];
  for (const topic of topics)
    for (const stem of topic.questions)
      if (matches(`${text(`help.${stem}.q`)}\n${text(`help.${stem}.a`)}`))
        hits.push({ kind: "question", topic: topic.id, stem });
  for (const hazard of education?.topics ?? [])
    if (matches(hazardText(hazard))) hits.push({ kind: "hazard", topic: "education", hazard });
  return hits;
}
