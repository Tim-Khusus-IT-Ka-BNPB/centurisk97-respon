import type { Education } from "../../../src/contract/education";
import type { Instant } from "../../../src/copy/time";
import { topicAnchor, topicGroups, topicIcon } from "../../lib/prepare";
import { useText } from "../../lib/text";
import { Notice } from "../molecules/Notice";
import { SavedNotice } from "../molecules/SavedNotice";
import { TopicCard } from "./PrepareCards";
import { AnswerFor, LifeBlock, PrepareFailed } from "./PrepareNotices";
import { SectionNav } from "./SectionNav";

const GROUP_NAME = { hazard: "prepare.group.hazards", ready: "prepare.group.ready" } as const;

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
      {groups.map(({ kind, topics }) => (
        <section key={kind} aria-labelledby={`prepare-group-${kind}`} className="flex flex-col gap-12">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 id={`prepare-group-${kind}`} className="text-page font-bold">
                {t(GROUP_NAME[kind])}
              </h2>
              <span className="text-meta text-muted tabular-nums">
                {t("prepare.group.count", { count: topics.length })}
              </span>
            </div>
            <p className="max-w-[60ch] text-body text-muted">{t(`${GROUP_NAME[kind]}.lead`)}</p>
          </div>
          {topics.map((topic) => (
            <TopicCard key={topic.id} topic={topic} page={education.language} backToList={many} />
          ))}
        </section>
      ))}
      <AnswerFor dataDate={education.dataDate} />
    </>
  );
  if (!many) return <div className="flex max-w-[68ch] flex-col gap-12">{content}</div>;
  return (
    <div id="prepare-nav" className="scroll-mt-20">
      <SectionNav
        label={t("prepare.nav.label")}
        hint={t("prepare.nav.more")}
        items={drawn.map((topic) => ({
          id: topicAnchor(topic.id),
          label: topic.title,
          icon: topicIcon(topic),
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
  const translated = education?.topics.some((topic) => topic.language !== "id") ?? false;
  return (
    <div className="flex flex-col gap-6 md:gap-10">
      <LifeBlock />
      <SavedNotice savedAt={savedAt} />
      {translated ? (
        <Notice kind="info">
          <p>{t("prepare.machine")}</p>
        </Notice>
      ) : null}
      {education?.awaitingReview ? (
        <Notice kind="info">
          <p>{t("prepare.review")}</p>
        </Notice>
      ) : null}
      {education === null ? <PrepareFailed /> : <Topics education={education} />}
    </div>
  );
}
