import {
  buttonStyles,
  DocSection,
  FaqItem,
  Icon,
  Marked,
  Notice,
  SectionNav,
  StatusRegion,
} from "@centurisk97/platform/kit";
import type { MouseEvent } from "react";
import { Link } from "react-router";
import {
  ANSWER_LINKS,
  type HelpEducation,
  type HelpHit,
  type HelpTopicText,
  questionHref,
  questionId,
  RETIRED_SECTIONS,
  searchHelp,
  topicsFor,
} from "../../lib/help";
import { wholeLoadProps } from "../../lib/nav";
import { topicAnchor, topicIcon } from "../../lib/prepare";
import { useText } from "../../lib/text";
import { HelpClosing, HelpDoors, TopicDirectory, topicCount } from "./HelpDoors";

// A sentence holding the visitor's term as typed: the term is put in after the catalogue fills the
// rest, so a term that happens to be a catalogue key is never read as one.
const withTerm = (t: ReturnType<typeof useText>, key: string, query: string, count = 0) =>
  t(key, { count, query: "{query}" }).replace("{query}", () => query);

function Question({
  stem,
  open,
  query,
  topic,
}: {
  stem: string;
  open: string | null;
  query: string | null;
  topic?: string;
}) {
  const t = useText();
  const id = questionId(stem);
  const next = ANSWER_LINKS[stem];
  return (
    <FaqItem
      id={id}
      open={open === id}
      topic={topic}
      question={<Marked text={t(`help.${stem}.q`)} query={query} />}
      link={{ href: questionHref(id), label: t("help.q.link"), copied: t("help.q.copied") }}
      className="scroll-mt-20 lg:scroll-mt-6"
    >
      <p className="max-w-[65ch]">
        <Marked text={t(`help.${stem}.a`)} query={query} />
      </p>
      {next ? (
        <Link
          to={next.to}
          {...wholeLoadProps(next.to)}
          className={buttonStyles({ variant: "link", className: "-ms-2 self-start" })}
        >
          {t(next.label)}
          <Icon name="chevronRight" className="size-5" />
        </Link>
      ) : null}
    </FaqItem>
  );
}

// An Edukasi siaga topic found: one row that leaves for the topic on /prepare, showing the line that
// holds the term. A whole page load, so it opens the kept page with no signal too.
function AdviceHit({
  advice,
  line,
  query,
  topic,
}: {
  advice: HelpTopicText;
  line: string;
  query: string;
  topic: string;
}) {
  const t = useText();
  return (
    <Link
      to={`/prepare#${topicAnchor(advice.id)}`}
      {...wholeLoadProps("/prepare")}
      className="flex min-h-target-main items-start gap-4 card-surface p-4 text-ink no-underline transition-colors duration-100 hover:border-control motion-reduce:transition-none"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-control bg-selected text-primary">
        <Icon name={topicIcon(advice)} className="size-5" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-meta text-muted">{topic}</span>
        <span className="text-body font-bold">
          <Marked text={advice.title} query={query} />
        </span>
        <span className="line-clamp-3 text-meta text-ink">
          <Marked text={line} query={query} />
        </span>
        <span className="inline-flex items-center gap-1 text-meta font-semibold text-primary">
          {t("help.education.hit")}
          <Icon name="chevronRight" className="size-4" />
        </span>
      </span>
    </Link>
  );
}

// The way back to every question: with script the page drops its term in place, asking nothing.
function ClearSearch({ onClear }: { readonly onClear: () => void }) {
  const t = useText();
  const clear = (event: MouseEvent) => {
    event.preventDefault();
    onClear();
  };
  return (
    <Link to="/help" onClick={clear} className={buttonStyles({ variant: "link", className: "-ms-2" })}>
      <Icon name="x" />
      {t("help.search.clear")}
    </Link>
  );
}

function SearchResults({
  hits,
  query,
  open,
  onClear,
}: {
  hits: readonly HelpHit[];
  query: string;
  open: string | null;
  onClear: () => void;
}) {
  const t = useText();
  if (hits.length === 0)
    return (
      <section aria-labelledby="help-results" className="flex flex-col items-start gap-4 card-surface p-6 md:p-8">
        <span className="grid size-12 place-items-center rounded-control bg-sunken text-ink">
          <Icon name="search" />
        </span>
        <h2 id="help-results" className="text-page font-bold [overflow-wrap:anywhere]">
          {withTerm(t, "help.search.none.title", query)}
        </h2>
        <p className="max-w-[60ch] text-muted">{t("help.search.none.body")}</p>
        <div className="flex flex-wrap items-center gap-3">
          <a href="tel:112" className={buttonStyles({ variant: "signal", size: "main" })}>
            <Icon name="phone" />
            {t("notice.lifeLine.call")}
          </a>
          <a href="tel:117" className={buttonStyles({ variant: "secondary", size: "main" })}>
            <Icon name="headset" />
            {t("nav.call117")}
          </a>
          <Link to="/report" className={buttonStyles({ variant: "primary", size: "main" })}>
            {t("help.search.report")}
          </Link>
          <ClearSearch onClear={onClear} />
        </div>
      </section>
    );
  return (
    <section aria-labelledby="help-results" className="flex max-w-[68ch] flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="help-results" className="text-page font-bold tabular-nums [overflow-wrap:anywhere]">
          {withTerm(t, "help.search.count", query, hits.length)}
        </h2>
        <ClearSearch onClear={onClear} />
      </div>
      <div className="flex flex-col gap-2">
        {hits.map((hit) => {
          const topic = t("help.search.in", { topic: `help.group.${hit.topic}` });
          return hit.kind === "question" ? (
            <Question key={hit.stem} stem={hit.stem} open={open} query={query} topic={topic} />
          ) : (
            <AdviceHit key={hit.advice.id} advice={hit.advice} line={hit.line} query={query} topic={topic} />
          );
        })}
      </div>
    </section>
  );
}

// The help centre: what to do now, the map of topics, the questions beside a sticky index, and a
// desk to call at the end. A search replaces the map and the questions with its results.
export function HelpScreen({
  education,
  query,
  open,
  warnings = true,
  onClear,
}: {
  readonly education: HelpEducation | null;
  readonly query: string | null;
  readonly open: string | null;
  // Whether this service can send warnings to phones; when not, help never sends anyone to them.
  readonly warnings?: boolean;
  // Drops the search's term, back to every question.
  readonly onClear: () => void;
}) {
  const t = useText();
  const topics = topicsFor(warnings);
  const results = query !== null ? { query, hits: searchHelp(t, education, query, topics) } : null;
  // Edukasi siaga is a page of its own: a card in the map, never a section here.
  const sections = topics.filter((topic) => topic.id !== "education");
  const items = sections.map((topic) => ({
    id: `help-${topic.id}`,
    label: t(`help.group.${topic.id}`),
    icon: topic.icon,
  }));
  return (
    <div className="flex flex-col gap-10 md:gap-14">
      <HelpDoors />
      {education === null ? (
        <Notice kind="info">
          <p>{t("help.education.unavailable")}</p>
        </Notice>
      ) : null}
      {results ? (
        <SearchResults hits={results.hits} query={results.query} open={open} onClear={onClear} />
      ) : (
        <>
          <TopicDirectory education={education} topics={topics} />
          <SectionNav label={t("help.nav.label")} hint={t("help.nav.more")} items={items}>
            {sections.map((topic) => (
              <DocSection
                key={topic.id}
                id={`help-${topic.id}`}
                title={t(`help.group.${topic.id}`)}
                icon={topic.icon}
                count={topicCount(t, topic, education)}
                retired={RETIRED_SECTIONS[topic.id]}
              >
                <div className="flex flex-col gap-2">
                  {topic.questions.map((stem) => (
                    <Question key={stem} stem={stem} open={open} query={null} />
                  ))}
                </div>
                {topic.id === "privacy" ? (
                  <Link to="/privacy" className={buttonStyles({ variant: "link", className: "-ms-2 self-start" })}>
                    <Icon name="shield" />
                    {t("help.privacy.fullLink")}
                  </Link>
                ) : null}
              </DocSection>
            ))}
          </SectionNav>
        </>
      )}
      <HelpClosing />
      <StatusRegion message={results ? withTerm(t, "help.search.count", results.query, results.hits.length) : ""} />
    </div>
  );
}
