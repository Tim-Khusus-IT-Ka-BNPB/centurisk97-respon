import type { TOPIC_LISTS } from "../../../src/domain/education";
import { type PrepareTopic, topicAnchor, topicIcon } from "../../lib/prepare";
import { useText } from "../../lib/text";
import { buttonStyles } from "../atoms/Button";
import { Icon } from "../atoms/Icon";
import { StepNumber } from "../atoms/StepNumber";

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
      <h4 className="text-card font-bold">{t("help.education.butir")}</h4>
      <ul className="flex flex-col gap-3 card-surface p-4 md:p-5">
        {list.items.map((item, index) => (
          <li
            key={item}
            lang={indonesian(inIndonesian(list, index))}
            className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 text-body text-ink"
          >
            <Icon name="squareCheck" className="mt-0.5 size-5 text-primary" />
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
                  className="inline-flex min-h-target-min items-start gap-2 py-2.5 text-meta text-primary underline underline-offset-4 [overflow-wrap:anywhere]"
                >
                  {name}
                  {source.pdf ? (
                    <>
                      <span
                        aria-hidden="true"
                        className="rounded-chip border border-line px-1.5 font-semibold text-muted no-underline"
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
    <details className="group rounded-card border border-line">
      <summary className="flex min-h-target-min cursor-pointer items-center gap-2 px-4 text-meta font-semibold text-primary">
        <Icon name="fileText" className="size-4 shrink-0" />
        {t("prepare.machine.original")}
      </summary>
      <div lang="id" className="flex flex-col gap-3 border-t border-line p-4 text-body text-ink">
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

// One topic as a safety card: its name, summary, warning signs, numbered stages and points, sources,
// the Indonesian original when translated, and the way back to the list.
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
    <section id={anchor} aria-labelledby={`${anchor}-title`} className="flex scroll-mt-24 flex-col gap-5">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-control bg-selected text-primary">
            <Icon name={topicIcon(topic)} className="size-5" />
          </span>
          {/* A word wider than the room beside the mark (large text, a small phone) breaks at the edge. */}
          <h3
            id={`${anchor}-title`}
            lang={indonesian(stale)}
            className="text-section font-extrabold text-balance wrap-anywhere"
          >
            {topic.title}
          </h3>
        </div>
        {stale ? <p className="text-meta text-muted">{t("prepare.stale")}</p> : null}
      </div>
      <p lang={indonesian(stale)} className="max-w-[60ch] text-card text-ink">
        {topic.summary}
      </p>
      {signs ? (
        <div className="flex flex-col gap-2 rounded-card bg-warn-tint p-4 md:p-5">
          <h4 className="flex items-center gap-2 text-body font-bold">
            <Icon name="triangleAlert" className="text-warn-icon" />
            {t("help.education.tanda")}
          </h4>
          <Lines
            list={signs}
            inIndonesian={inIndonesian}
            className="flex list-disc flex-col gap-1 ps-6 text-body text-ink"
          />
        </div>
      ) : null}
      {stages.length > 0 ? (
        <ol className="flex flex-col gap-3">
          {stages.map((list, index) => (
            <li key={list.kind} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 card-surface p-4 md:p-5">
              <StepNumber value={index + 1} />
              <h4 className="self-center text-card font-bold">{t(`help.education.${list.kind}`)}</h4>
              <Lines
                list={list}
                inIndonesian={inIndonesian}
                className="col-start-2 flex list-disc flex-col gap-1.5 ps-5 text-body text-ink"
              />
            </li>
          ))}
        </ol>
      ) : null}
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
