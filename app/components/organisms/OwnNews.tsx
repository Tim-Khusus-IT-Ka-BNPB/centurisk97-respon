import { Button, Icon, type IconName, Notice } from "@centurisk97/platform/kit";
import { type ReactNode, useEffect, useRef } from "react";
import { Form, useFetcher, useSearchParams } from "react-router";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import type { NewsItem, OwnReportDetail } from "../../../src/contract/ownReport";
import { clockTime, longDate } from "../../../src/copy/time";
import { isLimit } from "../../lib/envelope";
import { useBusy } from "../../lib/hooks";
import { REPORT_PART } from "../../lib/look";
import { limitText } from "../../lib/status";
import { useText } from "../../lib/text";
import { intoView } from "./ReportFile";
import { ChangeList } from "./VersionList";

const ICON: Readonly<Record<Exclude<NewsItem["kind"], "status">, IconName>> = {
  reply: "messageSquare",
  actions: "wrench",
  correction: "clipboardCheck",
  doubt: "circleHelp",
};

// An item's heading: the status reached, or what came to the report.
function headingOf(item: NewsItem): string {
  if (item.kind === "status") return `stage.long.${item.status}`;
  return item.kind === "doubt" ? `news.doubt.${item.step}` : `news.${item.kind}`;
}

function iconOf(item: NewsItem): IconName {
  if (item.kind !== "status") return ICON[item.kind];
  return item.status === "invalid" ? "circleX" : "circleCheck";
}

// What an item says beyond its heading.
function Told({ item, hazardType }: { readonly item: NewsItem; readonly hazardType: string }) {
  const t = useText();
  switch (item.kind) {
    case "reply":
      return <p className="rounded-control bg-shoal px-3 py-2 break-words whitespace-pre-line">{item.text}</p>;
    case "actions":
      return (
        <ul className="flex flex-col">
          {item.actions.map((action) => (
            <li key={action} className="break-words">
              {action}
            </li>
          ))}
        </ul>
      );
    case "correction":
      return <ChangeList changes={item.changes} hazardType={hazardType} />;
    case "doubt":
      return null;
    default:
      return item.reason === null ? null : (
        <p className="break-words">{t("tracking.rejected", { reason: item.reason })}</p>
      );
  }
}

function Item({ item, hazardType }: { readonly item: NewsItem; readonly hazardType: string }) {
  const t = useText();
  return (
    <li className="flex gap-3 py-3.5 first:pt-0 last:pb-0">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-shoal text-primary">
        <Icon name={iconOf(item)} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold">{t(headingOf(item))}</span>
          {item.isNew ? (
            <span className="rounded-chip bg-primary px-1.5 py-0.5 text-meta font-bold text-on-primary">
              {t("news.new")}
            </span>
          ) : null}
        </p>
        <p className="text-meta text-muted tabular-nums">
          {t("stage.reachedAt", { date: longDate(t, item.at), time: clockTime(item.at), zone: item.at.zone })}
        </p>
        <Told item={item} hazardType={hazardType} />
      </div>
    </li>
  );
}

// With script the news is read once it is drawn, and keeps its marks for this visit; without, a
// button reads it.
function MarkRead({ unread }: { readonly unread: boolean }) {
  const t = useText();
  const { submit } = useFetcher();
  const posted = useRef(false);
  useEffect(() => {
    if (!unread || posted.current) return;
    posted.current = true;
    submit({ action: "newsRead" }, { method: "post" });
  }, [unread, submit]);
  return unread ? (
    <noscript>
      <Form method="post">
        <Button name="action" value="newsRead">
          {t("news.read")}
        </Button>
      </Form>
    </noscript>
  ) : null;
}

// An act on this page that was refused, by its button's value, or that got no answer: then it has no envelope.
export type Refusal = { readonly action: string; readonly envelope: ErrorEnvelope | null };

// What came of an act, told over its button, where the reader is looking. With no script the page loads again from its
// top, and the browser goes to these words.
const TOLD = { tabIndex: -1, autoFocus: true, className: "outline-none", ref: withButton } as const;

// Words over a button push it down: at the foot of the screen both come up again, the button last.
function withButton(line: HTMLElement | null) {
  const parts = line?.closest("form, section")?.querySelectorAll("button, a");
  intoView((parts?.[parts.length - 1] as HTMLElement | undefined) ?? line);
}

export function Refused({
  envelope,
  lost,
  children,
}: Pick<Refusal, "envelope"> & {
  // The words for no answer at all.
  readonly lost: string;
  readonly children?: ReactNode;
}) {
  const t = useText();
  const limit = envelope !== null && isLimit(envelope);
  return (
    <Notice kind={limit ? "limit" : "error"}>
      <p role={limit ? "alert" : undefined} {...TOLD}>
        {envelope === null
          ? t(lost)
          : limit
            ? limitText(t, envelope, Date.now())
            : t(envelope.error.copyKey, envelope.error.params)}
      </p>
      {children}
    </Notice>
  );
}

const SAVED = { newsStop: "news.saved.stop", newsStart: "news.saved.start" } as const;

// Stopping the news, or wanting it again; what stays either way is said first.
function Switch({ stopped, refusal }: { readonly stopped: boolean; readonly refusal: Refusal | null }) {
  const t = useText();
  const [search] = useSearchParams();
  const saved = search.get("saved");
  const act = stopped ? "newsStart" : "newsStop";
  const busy = useBusy(act, "action");
  return (
    // In place of the page before it, so Back never says of the last press what this one undid.
    <Form
      method="post"
      replace
      preventScrollReset
      className="flex flex-col items-start gap-3 border-t border-line pt-4"
    >
      <p className="text-meta text-muted">{t(stopped ? "news.stopped" : "news.lead")}</p>
      {refusal !== null ? (
        <Refused envelope={refusal.envelope} lost="info.warn.failed" />
      ) : saved !== null && Object.hasOwn(SAVED, saved) ? (
        <div role="status" {...TOLD}>
          <Notice kind="info">{t(SAVED[saved as keyof typeof SAVED])}</Notice>
        </div>
      ) : null}
      <Button name="action" value={act} size="min" busyLabel={busy ? t("news.busy") : null}>
        <Icon name={stopped ? "bell" : "bellOff"} className="size-5" />
        {t(stopped ? "news.start" : "news.stop")}
      </Button>
    </Form>
  );
}

export const unreadIn = (news: OwnReportDetail["news"]) => news.items.filter((item) => item.isNew).length;

// What staff answered and did, the newest first.
export function OwnNews({
  report,
  refusal = null,
}: {
  readonly report: OwnReportDetail;
  readonly refusal?: Refusal | null;
}) {
  const t = useText();
  const { items, stopped } = report.news;
  const unread = unreadIn(report.news);
  return (
    <section aria-labelledby="own-news" className={REPORT_PART}>
      <h2 id="own-news" className="flex scroll-mt-6 flex-wrap items-center gap-x-2 gap-y-1 text-heading">
        {t("news.title")}
        {unread === 0 ? null : (
          <span className="text-meta font-semibold text-muted">{t("news.unread", { count: unread })}</span>
        )}
      </h2>
      {items.length === 0 ? (
        <p className="flex items-center gap-3 text-muted">
          <Icon name="inbox" className="shrink-0" />
          {t("news.empty")}
        </p>
      ) : (
        <ol className="flex flex-col divide-y divide-line">
          {items.map((item, index) => (
            // Two things done at one moment share a time, so their order is their key.
            // biome-ignore lint/suspicious/noArrayIndexKey: the list only grows and is never reordered
            <Item key={index} item={item} hazardType={report.tracking.hazardType} />
          ))}
        </ol>
      )}
      <MarkRead unread={unread > 0} />
      <Switch stopped={stopped} refusal={refusal} />
    </section>
  );
}
