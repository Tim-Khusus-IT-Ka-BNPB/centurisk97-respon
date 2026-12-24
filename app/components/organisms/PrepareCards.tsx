import { buttonStyles, Icon } from "@centurisk97/platform/kit";
import type { TOPIC_LISTS } from "../../../src/domain/education";
import { cn } from "../../lib/cn";
import { hasSign } from "../../lib/hazardSigns";
import { SECTION_TITLE } from "../../lib/look";
import { type PrepareTopic, topicAnchor } from "../../lib/prepare";
import { useText } from "../../lib/text";
import { HazardPictogram } from "./HazardSign";

type ListKind = (typeof TOPIC_LISTS)[number];
type TopicList = PrepareTopic["lists"][number];
const STAGES: readonly ListKind[] = ["sebelum", "saat", "sesudah"];

// The Indonesian text inside another language's page is marked as such for assistive tech.
const indonesian = (yes: boolean) => (yes ? "id" : undefined);

// Whether a line of a list is shown in Indonesian on this page.
type InIndonesian = (list: TopicList, index: number) => boolean;

// A list's lines; a line with no checked translation stays Indonesian and says so.
function Lines({
  list,
  inIndonesian,
  className,
}: {
  readonly list: TopicList;
  readonly inIndonesian: InIndonesian;
  readonly className: string;
}) {
  return (
    <ul className={className}>
      {list.items.map((item, index) => (
        <li key={item} lang={indonesian(inIndonesian(list, index))}>
          {item}
        </li>
      ))}
    </ul>
  );
}

// Things to tick off: a printed checkbox per point, not an input.
function Checklist({ list, inIndonesian }: { readonly list: TopicList; readonly inIndonesian: InIndonesian }) {
  const t = useText();
  return (
    <div className="flex flex-col gap-3">
      <h4 className="text-heading">{t("help.education.butir")}</h4>
      <ul className="flex flex-col">
        {list.items.map((item, index) => (
          <li
            key={item}
            lang={indonesian(inIndonesian(list, index))}
            className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 border-t border-line py-3"
          >
            <Icon name="squareCheck" className="mt-px size-6 text-primary" />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Where the advice comes from. Names and titles are never translated; a source that cannot be linked
// over https is named as text, and a PDF says so.
function Sources({ sources }: { readonly sources: PrepareTopic["sources"] }) {
  const t = useText();
  return (
    <div className="flex flex-col gap-1">
      <h4 className="text-meta font-semibold text-muted">{t("help.education.sources")}</h4>
      <ul className="flex flex-col gap-1">
        {sources.map((source) => {
          const name = (
            <span>
              <span className="font-semibold">{source.organisation}</span>, {source.title}
            </span>
          );
          return (
            <li key={`${source.organisation}-${source.title}`}>
              {source.url === null ? (
                <p className="inline-flex min-h-target-min items-start gap-2 py-2.5 text-meta text-ink [overflow-wrap:anywhere]">
                  {name}
                  <span className="sr-only">, {t("prepare.source.noLink")}</span>
                </p>
              ) : (
                <a
                  href={source.url}
                  className="inline-flex min-h-target-min items-start gap-2 py-2.5 text-meta text-primary no-underline [overflow-wrap:anywhere]"
                >
                  <span className="underline underline-offset-4">{name}</span>
                  {source.pdf ? (
                    <>
                      <span
                        aria-hidden="true"
                        className="shrink-0 rounded-chip border border-line px-1.5 font-semibold text-muted"
                      >
                        {t("prepare.source.pdf")}
                      </span>
                      <span className="sr-only">, {t("prepare.source.pdfOpens")}</span>
                    </>
                  ) : null}
                  <Icon name={source.pdf ? "fileText" : "arrowUpRight"} className="mt-0.5 size-4 shrink-0" />
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Under a translated topic, closed: its Indonesian text, readable with no script and from the kept copy.
function Original({ original }: { readonly original: NonNullable<PrepareTopic["original"]> }) {
  const t = useText();
  return (
    <details className="border-y border-line">
      <summary className="flex min-h-target-main cursor-pointer items-center gap-2 font-semibold text-primary">
        <Icon name="fileText" className="size-4 shrink-0" />
        {t("prepare.machine.original")}
      </summary>
      <div lang="id" className="flex flex-col gap-3 pt-1 pb-5">
        <p className="font-bold">{original.title}</p>
        <p>{original.summary}</p>
        {original.lists.map((list) => (
          <div key={list.kind} className="flex flex-col gap-1">
            <p className="font-semibold">{t(`help.education.${list.kind}`)}</p>
            <ul className="flex list-disc flex-col gap-1 ps-5">
              {list.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </details>
  );
}

// What to do before, during and after, as one way walked from top to bottom: a line joins the stages, and the hours
// of the disaster itself are the filled one.
function Stages({
  stages,
  inIndonesian,
}: {
  readonly stages: readonly TopicList[];
  readonly inIndonesian: InIndonesian;
}) {
  const t = useText();
  return (
    <ol className="flex flex-col">
      {stages.map((list, index) => (
        <li
          key={list.kind}
          className="stage-line relative grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 pb-8 last:pb-0 not-last:before:bg-primary/40! md:grid-cols-[auto_11rem_minmax(0,1fr)]"
        >
          <span
            aria-hidden="true"
            className={cn(
              "flex size-8 items-center justify-center rounded-full border-2 border-primary text-meta font-bold tabular-nums",
              list.kind === "saat" ? "bg-primary text-on-primary" : "bg-bg text-primary",
            )}
          >
            {index + 1}
          </span>
          <h4 className="self-center text-heading md:self-start">{t(`help.education.${list.kind}`)}</h4>
          <Lines
            list={list}
            inIndonesian={inIndonesian}
            className="col-start-2 flex list-disc flex-col gap-2 ps-5 marker:text-muted md:col-start-3 md:pt-1"
          />
        </li>
      ))}
    </ol>
  );
}

// One topic: its sign and name, summary, warning signs, stages and points, sources, the Indonesian original when
// translated, and the way back to the list.
export function TopicCard({
  topic,
  page,
  backToList,
}: {
  readonly topic: PrepareTopic;
  // The language the page was asked in; a topic shown in Indonesian on another language's page says so.
  readonly page: string;
  readonly backToList: boolean;
}) {
  const t = useText();
  const anchor = topicAnchor(topic.id);
  const stale = page !== "id" && topic.language === "id";
  const listOf = (kind: ListKind) => topic.lists.find((list) => list.kind === kind);
  const signs = listOf("tanda");
  const stages = STAGES.flatMap((kind) => listOf(kind) ?? []);
  const points = listOf("butir");
  const inIndonesian: InIndonesian = (list, index) => stale || (page !== "id" && list.untranslated.includes(index));
  return (
    <section
      id={anchor}
      aria-labelledby={`${anchor}-title`}
      className="flex scroll-mt-20 flex-col gap-6 border-t border-line pt-10 lg:scroll-mt-0"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
        {topic.hazardType !== null && hasSign(topic.hazardType) ? (
          <span className="flex size-20 shrink-0 items-center justify-center rounded-dock bg-hero text-on-hero [--plate:var(--hero)] md:size-24">
            <HazardPictogram hazard={topic.hazardType} className="size-[68%]" />
          </span>
        ) : null}
        <div className="flex min-w-0 flex-col gap-1.5">
          {/* A word wider than its room (large text, a small phone) breaks at the edge. */}
          <h3 id={`${anchor}-title`} lang={indonesian(stale)} className={cn(SECTION_TITLE, "wrap-anywhere")}>
            {topic.title}
          </h3>
          <p lang={indonesian(stale)} className="max-w-[60ch] text-pretty md:text-card">
            {topic.summary}
          </p>
        </div>
      </div>
      {stale ? <p className="text-meta text-muted">{t("prepare.stale")}</p> : null}
      {signs ? (
        <div className="flex flex-col gap-2.5 rounded-dock bg-warn-tint p-4 md:p-6">
          <h4 className="flex items-center gap-2.5 text-heading">
            <Icon name="triangleAlert" className="size-6 shrink-0 text-warn-icon" />
            {t("help.education.tanda")}
          </h4>
          <Lines list={signs} inIndonesian={inIndonesian} className="flex list-disc flex-col gap-1.5 ps-5" />
        </div>
      ) : null}
      {stages.length > 0 ? <Stages stages={stages} inIndonesian={inIndonesian} /> : null}
      {points ? <Checklist list={points} inIndonesian={inIndonesian} /> : null}
      <Sources sources={topic.sources} />
      {topic.original ? <Original original={topic.original} /> : null}
      {backToList ? (
        <a
          href="#prepare-nav"
          className={buttonStyles({ variant: "link", size: "min", className: "-ms-2 self-start" })}
        >
          <Icon name="chevronRight" className="-rotate-90" />
          {t("prepare.toList")}
        </a>
      ) : null}
    </section>
  );
}
