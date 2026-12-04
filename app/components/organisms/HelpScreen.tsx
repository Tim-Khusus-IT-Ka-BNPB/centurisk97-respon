import { Link } from "react-router";
import { localDateText } from "../../../src/copy/time";
import {
  ANSWER_LINKS,
  type Education,
  type EducationTopic,
  type HelpHit,
  hazardId,
  questionId,
  RETIRED_SECTIONS,
  searchHelp,
  topicsFor,
} from "../../lib/help";
import { useText } from "../../lib/text";
import { buttonStyles } from "../atoms/Button";
import { Icon } from "../atoms/Icon";
import { FaqItem, Marked } from "../molecules/FaqItem";
import { SEARCH_FIELD } from "../molecules/HelpSearch";
import { Notice } from "../molecules/Notice";
import { StatusRegion } from "../molecules/StatusRegion";
import { HelpClosing, HelpDoors, TopicDirectory, topicCount } from "./HelpDoors";
import { DocSection, SectionNav } from "./SectionNav";

// A sentence holding the visitor's term as typed: the term is put in after the catalogue fills the
// rest, so a term that happens to be a catalogue key is never read as one.
const withTerm = (t: ReturnType<typeof useText>, key: string, query: string, count = 0) =>
  t(key, { count, query: "{query}" }).replace("{query}", () => query);

// A hazard's guidance: what it is, its lists (sign, before, during, after), and where it comes from.
function HazardAnswer({ hazard, query }: { readonly hazard: EducationTopic; readonly query: string | null }) {
  const t = useText();
  return (
    <>
      <p className="max-w-[65ch]">
        <Marked text={hazard.summary} query={query} />
      </p>
      {hazard.lists.map((list) => (
        <div key={list.kind} className="flex flex-col gap-1">
          <h3 className="font-bold">{t(`help.education.${list.kind}`)}</h3>
          <ul className="flex list-disc flex-col gap-1 ps-5">
            {list.items.map((item) => (
              <li key={item}>
                <Marked text={item} query={query} />
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="flex flex-col gap-1 text-meta">
        <h3 className="font-bold">{t("help.education.sources")}</h3>
        <ul className="flex flex-col gap-1">
          {hazard.sources.map((source) => (
            <li key={source.url + source.title}>
              <a href={source.url} rel="noreferrer" className="underline underline-offset-4 [overflow-wrap:anywhere]">
                {source.organisation}: {source.title}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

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
    <FaqItem id={id} open={open === id} topic={topic} question={<Marked text={t(`help.${stem}.q`)} query={query} />}>
      <p className="max-w-[65ch]">
        <Marked text={t(`help.${stem}.a`)} query={query} />
      </p>
      {next ? (
        <Link to={next.to} className={buttonStyles({ variant: "link", className: "-ms-2 self-start" })}>
          {t(next.label)}
          <Icon name="chevronRight" className="size-5" />
        </Link>
      ) : null}
    </FaqItem>
  );
}

function Hazard({
  hazard,
  open,
  query,
  topic,
}: {
  hazard: EducationTopic;
  open: string | null;
  query: string | null;
  topic?: string;
}) {
  const id = hazardId(hazard);
  return (
    <FaqItem id={id} open={open === id} topic={topic} question={<Marked text={hazard.title} query={query} />}>
      <HazardAnswer hazard={hazard} query={query} />
    </FaqItem>
  );
}

// The way back to every question; with script the field empties too.
function ClearSearch() {
  const t = useText();
  const clear = () => {
    const field = document.getElementById(SEARCH_FIELD) as HTMLInputElement | null;
    if (field) field.value = "";
  };
  return (
    <Link to="/help" onClick={clear} className={buttonStyles({ variant: "link", className: "-ms-2" })}>
      <Icon name="x" />
      {t("help.search.clear")}
    </Link>
  );
}

function SearchResults({ hits, query, open }: { hits: readonly HelpHit[]; query: string; open: string | null }) {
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
          <ClearSearch />
        </div>
      </section>
    );
  return (
    <section aria-labelledby="help-results" className="flex max-w-[68ch] flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="help-results" className="text-page font-bold tabular-nums [overflow-wrap:anywhere]">
          {withTerm(t, "help.search.count", query, hits.length)}
        </h2>
        <ClearSearch />
      </div>
      <div className="flex flex-col gap-2">
        {hits.map((hit) => {
          const topic = t("help.search.in", { topic: `help.group.${hit.topic}` });
          return hit.kind === "question" ? (
            <Question key={hit.stem} stem={hit.stem} open={open} query={query} topic={topic} />
          ) : (
            <Hazard key={hit.hazard.id} hazard={hit.hazard} open={open} query={query} topic={topic} />
          );
        })}
      </div>
    </section>
  );
}

function EducationItems({ education, open }: { education: Education | null; open: string | null }) {
  const t = useText();
  if (education === null) return <Notice kind="limit">{t("help.education.unavailable")}</Notice>;
  return (
    <>
      <div className="flex flex-col gap-2">
        {education.topics.map((hazard) => (
          <Hazard key={hazard.id} hazard={hazard} open={open} query={null} />
        ))}
      </div>
      <p className="text-meta text-muted">
        {t("help.education.dataDate", { dataDate: localDateText(education.dataDate) })}
      </p>
    </>
  );
}

// The help centre: what to do now, the map of topics, the questions beside a sticky index, and a
// desk to call at the end. A search replaces the map and the questions with its results.
export function HelpScreen({
  education,
  query,
  open,
  warnings = true,
}: {
  readonly education: Education | null;
  readonly query: string | null;
  readonly open: string | null;
  // Whether this service can send warnings to phones; when not, help never sends anyone to them.
  readonly warnings?: boolean;
}) {
  const t = useText();
  const topics = topicsFor(warnings);
  const results = query !== null ? { query, hits: searchHelp(t, education, query, topics) } : null;
  const items = topics.map((topic) => ({
    id: `help-${topic.id}`,
    label: t(`help.group.${topic.id}`),
    icon: topic.icon,
  }));
  return (
    <div className="flex flex-col gap-10 md:gap-14">
      <HelpDoors />
      {results ? (
        <SearchResults hits={results.hits} query={results.query} open={open} />
      ) : (
        <>
          <TopicDirectory education={education} topics={topics} />
          <SectionNav label={t("help.nav.label")} hint={t("help.nav.more")} items={items}>
            {topics.map((topic) => (
              <DocSection
                key={topic.id}
                id={`help-${topic.id}`}
                title={t(`help.group.${topic.id}`)}
                icon={topic.icon}
                count={topicCount(t, topic, education)}
                retired={RETIRED_SECTIONS[topic.id]}
              >
                {topic.id === "education" ? (
                  <>
                    <p className="text-muted">{t("help.education.lead")}</p>
                    <EducationItems education={education} open={open} />
                  </>
                ) : (
                  <div className="flex flex-col gap-2">
                    {topic.questions.map((stem) => (
                      <Question key={stem} stem={stem} open={open} query={null} />
                    ))}
                  </div>
                )}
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
