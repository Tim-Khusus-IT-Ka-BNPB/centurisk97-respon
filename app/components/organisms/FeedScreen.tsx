import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import type { Feed, FeedEntry } from "../../../src/contract/publicFeed";
import { hazardKey } from "../../../src/copy/hazardKey";
import type { Instant } from "../../../src/copy/time";
import type { FeedPeriod } from "../../../src/domain/feedPeriod";
import { provinceRings } from "../../../src/domain/provinceRings";
import { cn } from "../../lib/cn";
import { feedMarkers } from "../../lib/deskMap";
import { isLimit } from "../../lib/envelope";
import { type Followed, followed, toggleFollow } from "../../lib/follow";
import { hazardIcon } from "../../lib/hazardIcons";
import { useOnline } from "../../lib/hooks";
import { useKept } from "../../lib/kept";
import { limitText } from "../../lib/status";
import { useText } from "../../lib/text";
import { buttonStyles } from "../atoms/Button";
import { Icon } from "../atoms/Icon";
import { Notice } from "../molecules/Notice";
import { SavedNotice } from "../molecules/SavedNotice";
import { eventShort, Impact, StatusDot, whenShort } from "./desk/parts";
import { FeedModes, FeedPrivacy, Filters, feedQuery } from "./FeedFilters";
import { FeedMap } from "./FeedMap";

// Follow an event on this device (D86); a status changed since it was followed is marked.
function FollowButton({
  entry,
  follows,
  onToggle,
}: {
  readonly entry: FeedEntry;
  readonly follows: Followed;
  readonly onToggle: (next: Followed) => void;
}) {
  const t = useText();
  const on = follows[entry.id] !== undefined;
  return (
    <button
      type="button"
      aria-pressed={on}
      title={t("feed.follow.hint")}
      onClick={() => onToggle(toggleFollow(entry.id, entry.status))}
      className={buttonStyles({ variant: "secondary", size: "min", className: "px-3" })}
    >
      <Icon name={on ? "check" : "plus"} className="size-4" />
      {on ? t("feed.follow.on") : t("feed.follow.off")}
    </button>
  );
}

// One event's card; on the list it leads to its own page with the residents' news (row 30).
// The photos of the work come from the service and the map's tiles from another site: neither is kept on
// the phone. On a kept copy, or with no signal, they give way to a line saying so, and the list keeps every
// entry (IM5, IM6).
const useMedia = () => {
  const kept = useKept();
  return useOnline() && !kept;
};

export function FeedCard({
  entry,
  follow,
  commentsLink = true,
}: {
  readonly entry: FeedEntry;
  readonly follow: { readonly follows: Followed; readonly onToggle: (next: Followed) => void } | null;
  readonly commentsLink?: boolean;
}) {
  const t = useText();
  const changed =
    follow !== null && follow.follows[entry.id] !== undefined && follow.follows[entry.id] !== entry.status;
  const hazard = t(hazardKey(entry.hazardType));
  const subtype = entry.hazardSubtype ? t(`hazardSubtype.${entry.hazardType}.${entry.hazardSubtype}.label`) : null;
  const media = useMedia();
  return (
    <li>
      <article
        id={`feed-${entry.id}`}
        tabIndex={-1}
        aria-labelledby={`feed-${entry.id}-title`}
        className="flex flex-col gap-3 card-surface p-4 outline-offset-2 md:p-5"
      >
        <div className="flex flex-wrap items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-sunken text-primary">
            <Icon name={hazardIcon(entry.hazardType)} />
          </span>
          {/* The status moves under the name where both do not fit beside the icon. */}
          <div className="flex min-w-48 flex-1 flex-col gap-0.5">
            <h3 id={`feed-${entry.id}-title`} className="text-body font-bold">
              {hazard}
              {subtype ? <span className="font-normal text-muted">, {subtype}</span> : null}
            </h3>
            <p className="text-meta text-muted">
              {t("feed.place", {
                village: entry.place.villageName,
                district: entry.place.districtName,
                regency: entry.place.regencyName,
                province: entry.place.provinceName,
              })}
            </p>
          </div>
          {/* Alone on its line, a status longer than the card (large text) wraps inside its chip. */}
          <span className="flex min-w-0 max-w-full flex-col items-end gap-1 wrap-anywhere">
            <span className="inline-flex items-center gap-1.5 rounded-chip border border-line bg-surface px-2 py-0.5 text-meta font-semibold">
              <StatusDot status={entry.status} />
              {t(`feed.status.${entry.status}`)}
            </span>
            {changed ? (
              <span className="rounded-chip bg-warn-tint px-2 py-0.5 text-meta font-semibold">
                {t("feed.follow.changed")}
              </span>
            ) : null}
          </span>
        </div>
        <Impact impact={entry.impact} />
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-meta text-muted">
          {entry.eventTime ? <span>{t("feed.event", { when: eventShort(t, entry.eventTime) })}</span> : null}
          <span>{t("feed.sent", { when: whenShort(t, entry.sentAt) })}</span>
        </p>
        {entry.reporters ? (
          <p className="inline-flex items-center gap-2 text-meta font-semibold">
            <Icon name="users" className="size-4 text-muted" />
            {t("feed.reporters", { count: entry.reporters })}
          </p>
        ) : null}
        {media && entry.proofs.length > 0 ? (
          <figure className="flex flex-col gap-2">
            <figcaption className="text-meta text-muted">{t("feed.proofs.title")}</figcaption>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {entry.proofs.map((proofId, index) => (
                <img
                  key={proofId}
                  src={`/api/feed/proofs/${proofId}`}
                  alt={t("feed.proofs.alt", { n: index + 1, hazard, village: entry.place.villageName })}
                  loading="lazy"
                  className="aspect-[4/3] w-full rounded-control bg-sunken object-cover"
                />
              ))}
            </div>
          </figure>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          {follow === null ? null : <FollowButton entry={entry} follows={follow.follows} onToggle={follow.onToggle} />}
          {commentsLink ? (
            <Link
              to={`/feed/${entry.id}`}
              className={buttonStyles({ variant: "secondary", size: "min", className: "px-3 no-underline" })}
            >
              <Icon name="messageSquare" className="size-4" />
              {t("feed.comments.link")}
            </Link>
          ) : null}
        </div>
      </article>
    </li>
  );
}

// Nothing to show, said by why: a time picked with nothing in it, a hazard with nothing handled, or
// nothing handled yet. Never the words of a feed that failed.
function Empty({ hazard, period }: { readonly hazard: string | null; readonly period: FeedPeriod }) {
  const t = useText();
  const quietPeriod = period !== "all";
  return (
    <section
      aria-labelledby="feed-empty"
      className="flex flex-col items-start gap-3 card-surface p-6 wrap-anywhere md:p-7"
    >
      <span className="grid size-10 place-items-center rounded-control bg-sunken text-ink">
        <Icon name={quietPeriod ? "clock" : "inbox"} />
      </span>
      <h2 id="feed-empty" className="text-page font-bold">
        {quietPeriod
          ? t("feed.empty.period")
          : hazard === null
            ? t("feed.empty.title")
            : t("feed.empty.filtered", { hazard: hazardKey(hazard) })}
      </h2>
      <p className="text-body text-muted">{t(quietPeriod ? "feed.empty.periodLead" : "feed.empty.lead")}</p>
      <div className="flex flex-wrap gap-3">
        {quietPeriod ? (
          <Link to={`/feed${feedQuery(hazard, "all")}`} className={buttonStyles({ variant: "secondary" })}>
            {t("feed.empty.periodAll")}
          </Link>
        ) : hazard === null ? null : (
          <Link to="/feed" className={buttonStyles({ variant: "secondary" })}>
            {t("feed.empty.all")}
          </Link>
        )}
        <Link to="/report" className={buttonStyles({ variant: "primary" })}>
          {t("feed.report")}
        </Link>
      </div>
    </section>
  );
}

// Why the feed could not be read: too many opens from this network, or the service. Retrying opens
// the same page again.
export function Unavailable({
  envelope,
  retry = "/feed",
}: {
  readonly envelope: ErrorEnvelope | null;
  readonly retry?: string;
}) {
  const t = useText();
  const limited = envelope !== null && isLimit(envelope) ? limitText(t, envelope, Date.now()) : null;
  return (
    <section
      aria-labelledby="feed-unavailable"
      className="flex flex-col items-start gap-3 rounded-card bg-warn-tint p-6 text-ink md:p-7"
    >
      <Icon name="triangleAlert" className="size-6 text-warn-icon" />
      <h2 id="feed-unavailable" className="text-page font-bold">
        {t("feed.unavailable.title")}
      </h2>
      <p className="text-body">{limited ?? t("feed.unavailable.lead")}</p>
      <a href={retry} className={buttonStyles({ variant: "secondary" })}>
        <Icon name="rotateCw" className="size-5" />
        {t("feed.unavailable.retry")}
      </a>
    </section>
  );
}

// The map's province rings: the handled reports shown.
export function ringsOf(entries: readonly FeedEntry[]) {
  return provinceRings(
    entries.map((entry) => ({
      provinceName: entry.place.provinceName,
      hazardType: entry.hazardType,
      point: entry.centre,
    })),
  );
}

export type FeedLoad =
  | { readonly kind: "feed"; readonly feed: Feed }
  | { readonly kind: "unavailable"; readonly envelope: ErrorEnvelope | null };

export function FeedScreen({
  load,
  hazard,
  period = "all",
  savedAt,
}: {
  readonly load: FeedLoad;
  readonly hazard: string | null;
  readonly period?: FeedPeriod;
  readonly savedAt: Instant;
}) {
  const t = useText();
  const all = load.kind === "feed" ? load.feed.entries : [];
  // Read once the page runs in the browser: the server knows nothing of what this device follows.
  const [follows, setFollows] = useState<Followed | null>(null);
  const [onlyFollowed, setOnlyFollowed] = useState(false);
  useEffect(() => setFollows(followed()), []);
  const mine = follows === null ? [] : all.filter((entry) => follows[entry.id] !== undefined);
  const entries = onlyFollowed && mine.length > 0 ? mine : all;
  const follow = follows === null ? null : { follows, onToggle: setFollows };
  const media = useMedia();
  return (
    <div className="flex flex-col gap-6">
      <SavedNotice savedAt={savedAt} />
      <FeedPrivacy />
      <FeedModes mode="events" />
      <Filters hazard={hazard} period={period} />
      {mine.length > 0 ? (
        <button
          type="button"
          aria-pressed={onlyFollowed}
          onClick={() => setOnlyFollowed(!onlyFollowed)}
          className={buttonStyles({ variant: "secondary", size: "min", className: "px-3" })}
        >
          <Icon name="check" className="size-4" />
          {t("feed.follow.only", { count: mine.length })}
        </button>
      ) : null}
      {load.kind === "unavailable" ? (
        <Unavailable envelope={load.envelope} />
      ) : entries.length === 0 ? (
        <Empty hazard={hazard} period={period} />
      ) : (
        <div className={cn("grid gap-6", media && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]")}>
          {media ? (
            <div
              className={cn(
                "relative h-72 overflow-hidden rounded-card border border-line md:h-96",
                "lg:sticky lg:top-20 lg:order-2 lg:h-[calc(100dvh-8rem)]",
              )}
            >
              <FeedMap markers={feedMarkers(entries, t)} rings={ringsOf(entries)} />
            </div>
          ) : (
            <Notice kind="info">
              <p>{t("feed.offline.media")}</p>
            </Notice>
          )}
          <section aria-labelledby="feed-count" className="flex min-w-0 flex-col gap-3 lg:order-1">
            <h2 id="feed-count" className="text-meta font-semibold text-muted">
              {t("feed.count", { count: entries.length })}
            </h2>
            <ul className="flex flex-col gap-3">
              {entries.map((entry) => (
                <FeedCard key={entry.id} entry={entry} follow={follow} />
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
