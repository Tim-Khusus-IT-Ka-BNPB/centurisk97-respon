import { Icon, type IconName, useScrollRow } from "@centurisk97/platform/kit";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { hazardKey } from "../../../src/copy/hazardKey";
import { FEED_PERIODS, type FeedPeriod } from "../../../src/domain/feedPeriod";
import { SELECTABLE_HAZARD_TYPES } from "../../../src/domain/hazards";
import { cn } from "../../lib/cn";
import { hazardIcon } from "../../lib/hazardIcons";
import { useText } from "../../lib/text";

export const chip =
  "inline-flex min-h-target-min shrink-0 items-center gap-2 rounded-control border border-line bg-surface px-3 text-ink no-underline transition-colors duration-100 motion-reduce:transition-none hover:border-control aria-[current=true]:border-primary aria-[current=true]:bg-selected aria-[current=true]:font-semibold aria-[current=true]:text-primary";

// The feed's query: a hazard, a period other than all, or neither. Each filter keeps the other.
export function feedQuery(hazard: string | null, period: FeedPeriod): string {
  const parts = [...(hazard === null ? [] : [`hazard=${hazard}`]), ...(period === "all" ? [] : [`period=${period}`])];
  return parts.length === 0 ? "" : `?${parts.join("&")}`;
}

// One filter choice: picked by fill, a check in place of its icon, weight, and a word to a screen reader.
function FilterLink({
  to,
  picked,
  icon,
  label,
}: {
  readonly to: string;
  readonly picked: boolean;
  readonly icon: IconName | null;
  readonly label: string;
}) {
  const t = useText();
  const shown = picked ? "check" : icon;
  return (
    <Link
      to={to}
      aria-current={picked ? "true" : undefined}
      data-picked={picked ? "" : undefined}
      className={cn(chip, "max-w-[calc(100vw-2rem)] snap-start py-1.5 text-pretty")}
    >
      {shown ? <Icon name={shown} className="size-4 shrink-0" /> : null}
      {label}
      {picked ? <span className="sr-only">, {t("feed.filter.selected")}</span> : null}
    </Link>
  );
}

// Whether a row holds more than it shows; with no script it is taken to, which is honest on a phone.
function useOverflow() {
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(true);
  useEffect(() => {
    const element = row.current as HTMLDivElement;
    const measure = () => setMore(element.scrollWidth > element.clientWidth);
    measure();
    // The picked choice (one always is) is brought into the row's view once.
    const picked = element.querySelector("[data-picked]") as HTMLElement;
    element.scrollLeft = Math.max(0, picked.offsetLeft - 16);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { row, more };
}

// The time filter wraps, so the picked one is always on screen; the hazard row scrolls on a phone with
// a cue that more waits, and wraps from 960 px where every choice fits.
export function Filters({ hazard, period }: { readonly hazard: string | null; readonly period: FeedPeriod }) {
  const t = useText();
  const { row, more } = useOverflow();
  useScrollRow(row);
  return (
    <div className="flex flex-col gap-3">
      <nav aria-label={t("feed.period.label")} className="flex flex-wrap gap-2 wrap-anywhere">
        {FEED_PERIODS.map((id) => (
          <FilterLink
            key={id}
            to={`/feed${feedQuery(hazard, id)}`}
            picked={period === id}
            icon="clock"
            label={t(`feed.period.${id}`)}
          />
        ))}
      </nav>
      <nav aria-label={t("feed.filter.label")} aria-describedby={more ? "feed-hazard-more" : undefined}>
        <div
          ref={row}
          className={cn(
            "-mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 md:-mx-6 md:px-6 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0",
            more && "fade-x lg:[mask-image:none]",
          )}
        >
          <FilterLink
            to={`/feed${feedQuery(null, period)}`}
            picked={hazard === null}
            icon={null}
            label={t("feed.filter.all")}
          />
          {SELECTABLE_HAZARD_TYPES.map((id) => (
            <FilterLink
              key={id}
              to={`/feed${feedQuery(id, period)}`}
              picked={hazard === id}
              icon={hazardIcon(id)}
              label={t(hazardKey(id))}
            />
          ))}
        </div>
        {more ? (
          <p id="feed-hazard-more" className="flex items-center gap-1.5 pt-1 text-meta text-muted lg:hidden">
            <Icon name="chevronRight" className="size-4" />
            {t("feed.hazard.more")}
          </p>
        ) : null}
      </nav>
    </div>
  );
}

const MODES = [
  { id: "events", to: "/feed", icon: "map" },
  { id: "watch", to: "/feed?mode=peringatan", icon: "bell" },
] as const;

// The Alun-alun's two views (upstream DP-11), what is happening and what is on watch, as one
// segmented switch; the picked half carries a check, weight and the raised thumb. A longer word takes more than
// its half; where large text leaves the two no room side by side (a screen under 20rem of that text), they stack.
export function FeedModes({ mode }: { readonly mode: "events" | "watch" }) {
  const t = useText();
  return (
    <nav
      aria-label={t("feed.mode.label")}
      className="grid w-full grid-cols-[repeat(2,minmax(auto,1fr))] gap-1 rounded-control border border-control bg-sunken p-1 max-[20rem]:grid-cols-1 md:inline-grid md:w-auto md:self-start"
    >
      {MODES.map(({ id, to, icon }) => (
        <Link
          key={id}
          to={to}
          aria-current={id === mode ? "true" : undefined}
          className="inline-flex min-h-target-min items-center justify-center gap-2 rounded-chip px-2 font-medium text-muted no-underline transition-colors duration-100 hover:text-ink motion-reduce:transition-none md:px-4 aria-[current=true]:bg-thumb aria-[current=true]:font-bold aria-[current=true]:text-ink aria-[current=true]:shadow-card"
        >
          <Icon name={id === mode ? "check" : icon} className="size-4" />
          {t(`feed.mode.${id}`)}
        </Link>
      ))}
    </nav>
  );
}

// The standing fact under Alun-alun's band: what is never shown of a reporter.
export function FeedPrivacy() {
  const t = useText();
  return (
    <p className="flex items-start gap-2 text-meta text-muted">
      <Icon name="shield" className="mt-0.5 size-4 shrink-0" />
      {t("feed.privacy")}
    </p>
  );
}
