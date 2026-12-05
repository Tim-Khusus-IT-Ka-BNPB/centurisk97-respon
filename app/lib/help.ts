import type { Education } from "../../src/contract/education";
import type { IconName } from "../components/atoms/icons";

// What help keeps of each Edukasi siaga topic: enough to find it and name it, in the visitor's
// language. The advice itself is on /prepare.
export type HelpTopicText = Pick<Education["topics"][number], "id" | "kind" | "hazardType" | "title" | "summary"> & {
  readonly lines: readonly string[];
  readonly sources: readonly string[];
};
export type HelpEducation = { readonly topics: readonly HelpTopicText[] };

// The search's share of the answer, built in the loader, so the page carries no advice it does not show.
export const helpEducation = (education: Education): HelpEducation => ({
  topics: education.topics.map((topic) => ({
    id: topic.id,
    kind: topic.kind,
    hazardType: topic.hazardType,
    title: topic.title,
    summary: topic.summary,
    lines: topic.lists.flatMap((list) => list.items),
    sources: topic.sources.map((source) => `${source.organisation}: ${source.title}`),
  })),
});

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
// The address of one question: the server opens it from the query, the browser scrolls to it by the hash.
export const questionHref = (id: string) => `/help?open=${id}#${id}`;

const QUERY_MAX = 80;

// A search term as typed, trimmed and capped, or null when there is none.
export function termOf(typed: string): string | null {
  const term = typed.trim().slice(0, QUERY_MAX);
  return term === "" ? null : term;
}

// The search term of an address's query.
export const queryOf = (params: URLSearchParams): string | null => termOf(params.get("q") ?? "");

// The question an address asks to open; anything that is not a question's id is ignored.
export function openOf(url: URL): string | null {
  const open = url.searchParams.get("open") ?? "";
  return /^q-[\w-]{1,60}$/.test(open) ? open : null;
}

// The address a theme or language picked comes back to. A help search runs in the browser, so its term is
// left out and never reaches the server; any other page comes back as it was, its own search with it.
export function backHere({ pathname, search }: { readonly pathname: string; readonly search: string }): string {
  if (!/^\/help\/?$/i.test(pathname)) return `${pathname}${search}`;
  const params = new URLSearchParams(search);
  params.delete("q");
  const kept = params.toString();
  return kept === "" ? pathname : `${pathname}?${kept}`;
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
  | { readonly kind: "advice"; readonly topic: "education"; readonly advice: HelpTopicText; readonly line: string };

// Every question whose question or answer, in the language the page is read in, holds the term, and
// every Edukasi siaga topic whose words hold it, with the first of its lines that does (its summary
// when only its name does). Nothing is sent anywhere: the page's own words are searched.
export function searchHelp(
  text: (key: string) => string,
  education: HelpEducation | null,
  query: string,
  topics: readonly Topic[] = HELP_TOPICS,
): readonly HelpHit[] {
  const matches = (words: string) => pattern(query, "iu").test(words);
  const hits: HelpHit[] = [];
  for (const topic of topics)
    for (const stem of topic.questions)
      if (matches(`${text(`help.${stem}.q`)}\n${text(`help.${stem}.a`)}`))
        hits.push({ kind: "question", topic: topic.id, stem });
  for (const advice of education?.topics ?? []) {
    const line = [advice.summary, ...advice.lines, ...advice.sources].find(matches);
    if (line !== undefined || matches(advice.title))
      hits.push({ kind: "advice", topic: "education", advice, line: line ?? advice.summary });
  }
  return hits;
}
