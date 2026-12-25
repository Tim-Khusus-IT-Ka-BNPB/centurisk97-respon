import { buttonStyles, Icon, Notice, useHydrated } from "@centurisk97/platform/kit";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import type { Nation } from "../../../src/contract/outlook";
import type { Feed, FeedEntry } from "../../../src/contract/publicFeed";
import { hazardKey } from "../../../src/copy/hazardKey";
import type { Text } from "../../../src/copy/text";
import { dateTimeText, type Instant } from "../../../src/copy/time";
import { FEED_MOST, type FeedPeriod } from "../../../src/domain/feedPeriod";
import { NATION, onNation } from "../../../src/domain/nationProjection";
import { provinceRings } from "../../../src/domain/provinceRings";
import { cn } from "../../lib/cn";
import { feedMarkers, STATUS_GROUPS } from "../../lib/deskMap";
import { isLimit } from "../../lib/envelope";
import { type Followed, followed, toggleFollow } from "../../lib/follow";
import { hazardIcon } from "../../lib/hazardIcons";
import { useOnline } from "../../lib/hooks";
import { useKept } from "../../lib/kept";
import { limitText } from "../../lib/status";
import { useText } from "../../lib/text";
import { AtlasStage } from "./AtlasStage";
import { eventShort, Impact, whenShort } from "./desk/parts";
import { FeedModes, FeedPrivacy, Filters, feedQuery } from "./FeedFilters";
import { FeedMap } from "./FeedMap";
import { NationMap } from "./NationMap";
import { SavedNotice } from "./SavedNotice";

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
      className={buttonStyles({ variant: "link", size: "min" })}
    >
      <Icon name={on ? "check" : "plus"} className="size-4" />
      {on ? t("feed.follow.on") : t("feed.follow.off")}
    </button>
  );
}

// The photos of the work come from the service and the map's tiles from another site: neither is kept on
// the phone. On a kept copy, or with no signal, they give way to a line saying so, and the list keeps every
// entry (IM5, IM6).
const useMedia = () => {
  const kept = useKept();
  return useOnline() && !kept;
};

// What the disc and the words say of an entry's status.
const STANDING = {
  in_handling: { icon: "circleDot", ink: "text-primary" },
  closed: { icon: "circleCheck", ink: "text-muted" },
} as const;

// "Over 30 days ago" is a sentence of its own; a day or an hour is told as the event's.
const eventWhen = (t: Text, time: NonNullable<FeedEntry["eventTime"]>) =>
  time.kind === "olderThan30Days" ? eventShort(t, time) : t("feed.event", { when: eventShort(t, time) });

// One event: what and where it was, how it stands, what it did and when, then to follow it or to read the
// residents' news. No box of its own: a line parts one from the next.
export function FeedCard({
  entry,
  follow,
  commentsLink = true,
  onPoint,
}: {
  readonly entry: FeedEntry;
  readonly follow: { readonly follows: Followed; readonly onToggle: (next: Followed) => void } | null;
  readonly commentsLink?: boolean;
  // Told the entry's anchor while it is pointed at, for its mark on the map.
  readonly onPoint?: (anchor: string | null) => void;
}) {
  const t = useText();
  const changed =
    follow !== null && follow.follows[entry.id] !== undefined && follow.follows[entry.id] !== entry.status;
  const hazard = t(hazardKey(entry.hazardType));
  const name = entry.hazardSubtype ? t(`hazardSubtype.${entry.hazardType}.${entry.hazardSubtype}.label`) : hazard;
  // Its kind is told only where its name does not begin with it: "Banjir genangan" is a flood already.
  const kind = name.toLowerCase().startsWith(hazard.toLowerCase()) ? null : hazard;
  const media = useMedia();
  const anchor = `feed-${entry.id}`;
  const { icon, ink } = STANDING[entry.status];
  // On its own page the event leads what follows it.
  const Title = commentsLink ? "h3" : "h2";
  return (
    // With large words on a small phone the disc stands over them, not beside them.
    <li className="@container border-t border-line first:border-t-0">
      <article
        id={anchor}
        tabIndex={-1}
        aria-labelledby={kind === null ? `${anchor}-title` : `${anchor}-title ${anchor}-kind`}
        onPointerEnter={() => onPoint?.(anchor)}
        onPointerLeave={() => onPoint?.(null)}
        onFocus={() => onPoint?.(anchor)}
        onBlur={() => onPoint?.(null)}
        className="grid scroll-mt-24 grid-cols-1 gap-x-3 gap-y-2 rounded-control py-5 @min-[17rem]:grid-cols-[auto_minmax(0,1fr)] outline-focus outline-offset-4 data-found:outline-2 md:gap-x-4"
      >
        <span aria-hidden="true" className={`feed-disc feed-disc-${STATUS_GROUPS[entry.status]} mt-0.5`}>
          <Icon name={hazardIcon(entry.hazardType)} />
        </span>
        <div className="flex min-w-0 flex-col gap-2">
          {/* The name first in every item, level with its sign. */}
          <div className="flex flex-wrap items-baseline gap-x-2.5">
            <Title
              id={`${anchor}-title`}
              className={cn("text-balance", commentsLink ? "text-page font-bold tracking-[-0.02em]" : "text-heading")}
            >
              {name}
            </Title>
            {kind === null ? null : (
              <p id={`${anchor}-kind`} className="text-meta text-muted">
                {kind}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <p className={cn("flex items-center gap-1.5 text-meta font-bold", ink)}>
              <Icon name={icon} className="size-4 shrink-0" />
              {t(`feed.status.${entry.status}`)}
            </p>
            {changed ? (
              <span className="rounded-chip bg-warn-tint px-2 py-0.5 text-meta font-semibold">
                {t("feed.follow.changed")}
              </span>
            ) : null}
            <Impact impact={entry.impact} />
          </div>
          <p className="text-pretty">
            {t("feed.place", {
              village: entry.place.villageName,
              district: entry.place.districtName,
              regency: entry.place.regencyName,
              province: entry.place.provinceName,
            })}
          </p>
          <p className="flex flex-wrap gap-x-4 gap-y-0.5 text-meta text-muted">
            {entry.eventTime ? <span>{eventWhen(t, entry.eventTime)}</span> : null}
            <span>{t("feed.sent", { when: whenShort(t, entry.sentAt) })}</span>
          </p>
          {entry.reporters ? (
            <p className="flex items-center gap-2 text-meta font-semibold">
              <Icon name="users" className="size-4 shrink-0 text-muted" />
              {t("feed.reporters", { count: entry.reporters })}
            </p>
          ) : null}
          {media && entry.proofs.length > 0 ? (
            <figure className="flex flex-col gap-2 pt-1">
              <figcaption className="text-meta text-muted">{t("feed.proofs.title")}</figcaption>
              <div className="grid grid-cols-2 gap-2">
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
          {commentsLink ? (
            <div className="-ms-2 -mb-2 flex flex-wrap items-center gap-x-2">
              {follow === null ? null : (
                <FollowButton entry={entry} follows={follow.follows} onToggle={follow.onToggle} />
              )}
              <Link
                to={`/feed/${entry.id}`}
                className={buttonStyles({ variant: "link", size: "min", className: "no-underline hover:underline" })}
              >
                <Icon name="messageSquare" className="size-4" />
                {t("feed.comments.link")}
              </Link>
            </div>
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
    <section aria-labelledby="feed-empty" className="flex flex-col items-start gap-3 py-4 wrap-anywhere lg:py-8">
      <Icon name={quietPeriod ? "clock" : "inbox"} className="size-8 text-muted" />
      <h2 id="feed-empty" className="text-balance text-heading">
        {quietPeriod
          ? t("feed.empty.period")
          : hazard === null
            ? t("feed.empty.title")
            : t("feed.empty.filtered", { hazard: hazardKey(hazard) })}
      </h2>
      <p className="text-body text-muted">{t(quietPeriod ? "feed.empty.periodLead" : "feed.empty.lead")}</p>
      <div className="flex flex-wrap gap-3 pt-2">
        {quietPeriod ? (
          <Link to={`/feed${feedQuery(hazard, "all")}`} className={buttonStyles({ variant: "secondary" })}>
            {t("feed.empty.periodAll")}
          </Link>
        ) : hazard === null ? null : (
          <Link to="/feed" className={buttonStyles({ variant: "secondary" })}>
            {t("feed.empty.all")}
          </Link>
        )}
        <Link to="/report" className={buttonStyles({ variant: "accent" })}>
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
      className="flex flex-col items-start gap-3 rounded-card bg-warn-tint p-5 text-ink md:p-6"
    >
      <Icon name="triangleAlert" className="size-6 text-warn-icon" />
      <h2 id="feed-unavailable" className="text-balance text-heading">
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

// The map's province rings: the handled reports shown. One alone in its province keeps its own mark, which says
// more than a 1 and leads straight to it.
export function ringsOf(entries: readonly FeedEntry[]) {
  return provinceRings(
    entries.map((entry) => ({
      provinceName: entry.place.provinceName,
      hazardType: entry.hazardType,
      point: entry.centre,
    })),
  ).filter((ring) => ring.total > 1);
}

export type FeedLoad =
  | { readonly kind: "feed"; readonly feed: Feed }
  | { readonly kind: "unavailable"; readonly envelope: ErrorEnvelope | null };

// The way to the other view: how many regencies the three-day outlook puts at Awas and Siaga, on their map.
function WatchGate({ nation }: { readonly nation: Nation }) {
  const t = useText();
  return (
    <Link
      to="/feed?mode=peringatan"
      className="navy group/gate relative mt-2 flex min-h-36 flex-col justify-center rounded-dock p-5 text-on-hero no-underline outline-offset-2 [--focus:var(--focus-page)]"
    >
      {/* Only the picture is cut at the card's edge, never the words. */}
      <span aria-hidden="true" className="absolute inset-0 rounded-dock contain-paint">
        <NationMap nation={{ ...nation, marks: [] }} className="absolute -top-8 left-[52%] w-[min(150%,40rem)]" />
        <span className="absolute inset-0 bg-linear-to-r from-hero from-45% to-transparent to-75%" />
      </span>
      <span className="relative flex items-center gap-1 text-meta font-semibold text-map-text">
        {t("feed.mode.watch")}
        <Icon
          name="chevronRight"
          className="size-4 group-hover/gate:translate-x-0.5 motion-safe:transition-transform"
        />
      </span>
      <span className="relative text-page leading-tight font-semibold tracking-[-0.02em]">
        <span className="block">
          {nation.counts.awas} {t("map.regions", { level: "info.level.3" })},
        </span>{" "}
        <span className="block">
          {nation.counts.siaga} {t("map.regions", { level: "info.level.2" })}
        </span>
      </span>
      <span className="relative mt-1.5 max-w-[24ch] text-pretty text-meta text-map-text">
        {t("info.outlook.madeAt", { time: dateTimeText(t, { utc: nation.madeAt, zone: "WIB" }) })}.{" "}
        {t("sigap.info.text")}
      </span>
    </Link>
  );
}

// Where the entries are, for the navy stage: a spot each on the nation's quiet map, drawn with no script, and over it
// the large map where there is signal and something to show.
export function EntriesMap({
  entries,
  pointed = null,
}: {
  readonly entries: readonly FeedEntry[];
  readonly pointed?: string | null;
}) {
  const t = useText();
  const media = useMedia();
  return (
    <div className="group/map relative h-(--band) [--band:max(11rem,min(17rem,40svh))] lg:h-auto lg:min-h-72 lg:flex-1">
      <div className="absolute inset-0 flex items-center px-2 pb-6 transition-opacity duration-500 group-has-data-ready/map:opacity-0 motion-reduce:transition-none lg:px-6">
        {/* No higher than its band, so on a phone on its side it stays under the title's words. */}
        <NationMap className="mx-auto w-full max-w-[calc((var(--band)-1.5rem)*47/18)] lg:max-w-none">
          <div aria-hidden="true" className="absolute inset-0">
            {entries.flatMap(({ id, centre }) => {
              if (centre === null) return [];
              const { x, y } = onNation(centre.lon, centre.lat);
              return (
                <span
                  key={id}
                  className="absolute size-3 -translate-1/2 rounded-full border-2 border-white bg-map-here"
                  // biome-ignore lint/style/noInlineStyles: where a spot stands is worked out from its village's centre
                  style={{ left: `${(x / NATION.width) * 100}%`, top: `${(y / NATION.height) * 100}%` }}
                />
              );
            })}
          </div>
        </NationMap>
      </div>
      {media && entries.some((entry) => entry.centre !== null) ? (
        // The map is drawn once from its entries: another filter draws another.
        <FeedMap
          key={entries.map((entry) => entry.id).join()}
          markers={feedMarkers(entries, t)}
          rings={ringsOf(entries)}
          pointed={pointed}
        />
      ) : null}
    </div>
  );
}

export function FeedScreen({
  load,
  hazard,
  period = "all",
  nation = null,
  savedAt,
}: {
  readonly load: FeedLoad;
  readonly hazard: string | null;
  readonly period?: FeedPeriod;
  // The country's three days, for the way to the warnings.
  readonly nation?: Nation | null;
  readonly savedAt: Instant;
}) {
  const t = useText();
  const all = load.kind === "feed" ? load.feed.entries : [];
  const hydrated = useHydrated();
  const { key, state } = useLocation();
  const [read, setRead] = useState<string | null>(null);
  const [follows, setFollows] = useState<Followed | null>(null);
  const [onlyFollowed, setOnlyFollowed] = useState(false);
  const [pointed, setPointed] = useState<string | null>(null);
  // Read once the page runs in the browser, before it is drawn: the server knows nothing of what this device follows,
  // nor of the switch, which stays with its page in the browser's history, so Back brings the list as it was left.
  if (hydrated && read !== key) {
    setRead(key);
    setFollows(follows ?? followed());
    setOnlyFollowed(state?.onlyFollowed ?? onlyFollowed);
  }
  useEffect(() => {
    // Only a change is written: WebKit stops a gliding scroll there, and Back glides to where the page was.
    if (read !== key || onlyFollowed === (history.state?.usr?.onlyFollowed ?? false)) return;
    history.replaceState({ ...history.state, usr: { ...history.state?.usr, onlyFollowed } }, "");
  }, [read, key, onlyFollowed]);
  const mine = follows === null ? [] : all.filter((entry) => follows[entry.id] !== undefined);
  // With none left the switch is gone from the page, and off: an event followed later leaves the list as it is.
  if (onlyFollowed && mine.length === 0) setOnlyFollowed(false);
  const entries = onlyFollowed ? mine : all;
  const onToggle = (next: Followed) => {
    // One let go leaves the list of those followed, and the keyboard goes on from the one beside it.
    const at = mine.findIndex((entry) => next[entry.id] === undefined);
    const beside = mine[at + 1] ?? mine[at - 1];
    if (onlyFollowed && beside !== undefined)
      document.querySelector<HTMLElement>(`#feed-${beside.id} button`)?.focus({ preventScroll: true });
    setFollows(next);
  };
  const follow = follows === null ? null : { follows, onToggle };
  const media = useMedia();
  return (
    <AtlasStage title={t("feed.title")} lead={t("feed.lead")} map={<EntriesMap entries={entries} pointed={pointed} />}>
      <SavedNotice savedAt={savedAt} />
      <FeedModes mode="events" />
      <Filters hazard={hazard} period={period} />
      {mine.length > 0 ? (
        <button
          type="button"
          aria-pressed={onlyFollowed}
          onClick={() => setOnlyFollowed(!onlyFollowed)}
          className={buttonStyles({
            variant: "secondary",
            size: "min",
            className: "self-start px-3 py-2 text-meta aria-pressed:border-primary aria-pressed:bg-selected",
          })}
        >
          <Icon name={onlyFollowed ? "check" : "plus"} className="size-4" />
          {t("feed.follow.only", { count: mine.length })}
        </button>
      ) : null}
      {load.kind === "unavailable" ? (
        <Unavailable envelope={load.envelope} />
      ) : entries.length === 0 ? (
        <Empty hazard={hazard} period={period} />
      ) : (
        <section aria-labelledby="feed-count" className="flex min-w-0 flex-col">
          {media ? null : (
            <Notice kind="info">
              <p>{t("feed.offline.media")}</p>
            </Notice>
          )}
          <h2 id="feed-count" className="pt-1 pb-2 text-meta font-semibold text-muted">
            {t("feed.count", { count: entries.length < FEED_MOST ? entries.length : `${FEED_MOST}+` })}
          </h2>
          <ul className="flex flex-col">
            {entries.map((entry) => (
              <FeedCard key={entry.id} entry={entry} follow={follow} onPoint={setPointed} />
            ))}
          </ul>
        </section>
      )}
      {nation === null ? null : <WatchGate nation={nation} />}
      <FeedPrivacy />
    </AtlasStage>
  );
}
