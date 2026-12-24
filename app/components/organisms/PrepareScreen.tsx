import { Icon, SectionNav } from "@centurisk97/platform/kit";
import type { Education } from "../../../src/contract/education";
import type { Instant } from "../../../src/copy/time";
import { cn } from "../../lib/cn";
import { hasSign } from "../../lib/hazardSigns";
import { READING, SECTION_TITLE } from "../../lib/look";
import { type PrepareTopic, topicAnchor, topicGroups } from "../../lib/prepare";
import { useText } from "../../lib/text";
import { HazardSign, signStyles } from "./HazardSign";
import { TopicCard } from "./PrepareCards";
import { AnswerFor, LifeBlock, PrepareFailed } from "./PrepareNotices";
import { SavedNotice } from "./SavedNotice";

const GROUP_NAME = { hazard: "prepare.group.hazards", ready: "prepare.group.ready" } as const;

// Which topic is in Indonesian on another language's page is said to assistive tech, as in the topic itself.
const spokenIn = (topic: PrepareTopic, page: string) => (topic.language === page ? undefined : topic.language);

// The hazards picked from their signs, only those there is advice for. One with no sign of its own wears the warning.
function HazardPicks({ topics, page }: { readonly topics: readonly PrepareTopic[]; readonly page: string }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,8.5rem),1fr))] gap-2.5">
      {topics.map((topic) => (
        <li key={topic.id} lang={spokenIn(topic, page)} className="flex min-w-0">
          <a href={`#${topicAnchor(topic.id)}`} className={signStyles}>
            {topic.hazardType !== null && hasSign(topic.hazardType) ? (
              <HazardSign hazard={topic.hazardType} label={topic.title} />
            ) : (
              <span className="flex min-w-0 flex-1 flex-col justify-between gap-2 leading-[1.15] font-bold tracking-[-0.02em] wrap-break-word @[9rem]:flex-row @[9rem]:items-center @[9rem]:justify-start">
                <Icon name="triangleAlert" className="size-10.5 shrink-0" />
                <span className="min-w-0">{topic.title}</span>
              </span>
            )}
          </a>
        </li>
      ))}
    </ul>
  );
}

// What to have ready at home, by name, a line each.
function ReadyPicks({ topics, page }: { readonly topics: readonly PrepareTopic[]; readonly page: string }) {
  return (
    <ul className="grid grid-cols-[minmax(0,1fr)] gap-x-8 sm:grid-cols-2">
      {topics.map((topic) => (
        <li key={topic.id} lang={spokenIn(topic, page)} className="flex border-t border-line">
          <a
            href={`#${topicAnchor(topic.id)}`}
            className="group flex min-h-target-main flex-1 items-center justify-between gap-3 py-2.5 font-semibold text-ink no-underline"
          >
            <span className="min-w-0 underline-offset-4 group-hover:underline">{topic.title}</span>
            <Icon name="chevronRight" className="size-5 shrink-0 rotate-90 text-muted" />
          </a>
        </li>
      ))}
    </ul>
  );
}

const PICKS = { hazard: HazardPicks, ready: ReadyPicks } as const;

// The topics in their two groups, hazards first, under a jump list that marks the one in view. The list
// is made from the topics drawn, in their order, so a topic the page does not draw (an answer newer than
// the page) has no jump that lands nowhere. One topic needs no list and no way back to it.
function Topics({ education }: { readonly education: Education }) {
  const t = useText();
  const groups = topicGroups(education.topics);
  const drawn = groups.flatMap((group) => group.topics);
  // Not one topic this page can draw: the same as a source that cannot be read.
  if (drawn.length === 0) return <PrepareFailed />;
  const many = drawn.length > 1;
  const content = (
    <>
      {groups.map(({ kind, topics }) => {
        const Picks = PICKS[kind];
        return (
          <section key={kind} aria-labelledby={`prepare-group-${kind}`} className="flex flex-col gap-12 lg:gap-16">
            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-baseline gap-x-4">
                  <h2 id={`prepare-group-${kind}`} className={SECTION_TITLE}>
                    {t(GROUP_NAME[kind])}
                  </h2>
                  <span className="text-meta text-muted tabular-nums">
                    {t("prepare.group.count", { count: topics.length })}
                  </span>
                </div>
                <p className="max-w-[60ch] text-pretty text-muted lg:text-card">{t(`${GROUP_NAME[kind]}.lead`)}</p>
              </div>
              {many ? <Picks topics={topics} page={education.language} /> : null}
            </div>
            {topics.map((topic) => (
              <TopicCard key={topic.id} topic={topic} page={education.language} backToList={many} />
            ))}
          </section>
        );
      })}
      <AnswerFor dataDate={education.dataDate} />
    </>
  );
  if (!many) return <div className="flex max-w-[68ch] flex-col gap-12">{content}</div>;
  return (
    <div id="prepare-nav" className={cn("scroll-mt-20", READING)}>
      <SectionNav
        label={t("prepare.nav.label")}
        hint={t("prepare.nav.more")}
        items={drawn.map((topic) => ({
          id: topicAnchor(topic.id),
          label: topic.title,
        }))}
        groups={groups.map(({ kind, topics }) => ({
          first: topicAnchor((topics[0] as Education["topics"][number]).id),
          label: t(GROUP_NAME[kind]),
        }))}
        wrap
        stickyFrom="30em"
      >
        {content}
      </SectionNav>
    </div>
  );
}

// Edukasi siaga: the life line first, then whether this copy is kept, how the advice is translated and
// whether it is reviewed, then the topics; or, when the source cannot be read, a plain notice.
export function PrepareScreen({
  education,
  savedAt,
}: {
  readonly education: Education | null;
  readonly savedAt: Instant;
}) {
  const t = useText();
  const told = [
    ...(education?.topics.some((topic) => topic.language !== "id") ? ["prepare.machine"] : []),
    ...(education?.awaitingReview ? ["prepare.review"] : []),
  ];
  return (
    <div className="flex flex-col gap-6 md:gap-8">
      <LifeBlock />
      <SavedNotice savedAt={savedAt} />
      {told.length === 0 ? null : (
        <div className="flex max-w-[76ch] flex-col gap-2">
          {told.map((key) => (
            <p key={key} className="flex gap-2.5 text-pretty">
              <Icon name="info" className="mt-0.5 size-5 shrink-0 text-muted" />
              {t(key)}
            </p>
          ))}
        </div>
      )}
      {education === null ? <PrepareFailed /> : <Topics education={education} />}
    </div>
  );
}
