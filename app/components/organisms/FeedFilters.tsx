import { Icon, type IconName } from "@centurisk97/platform/kit";
import { useRef } from "react";
import { Link } from "react-router";
import { hazardKey } from "../../../src/copy/hazardKey";
import { FEED_PERIODS, type FeedPeriod } from "../../../src/domain/feedPeriod";
import { SELECTABLE_HAZARD_TYPES } from "../../../src/domain/hazards";
import { cn } from "../../lib/cn";
import { hazardIcon } from "../../lib/hazardIcons";
import { useText } from "../../lib/text";

// The feed's query: a hazard, a period other than all, or neither. Each filter keeps the other.
export function feedQuery(hazard: string | null, period: FeedPeriod): string {
  const parts = [...(hazard === null ? [] : [`hazard=${hazard}`]), ...(period === "all" ? [] : [`period=${period}`])];
  return parts.length === 0 ? "" : `?${parts.join("&")}`;
}

// One filter choice: picked by its ground and weight, and a word to a screen reader.
function FilterLink({
  to,
  picked,
  icon,
  label,
  className,
  onPick,
}: {
  readonly to: string;
  readonly picked: boolean;
  readonly icon: IconName | null;
  readonly label: string;
  readonly className: string;
  readonly onPick?: () => void;
}) {
  const t = useText();
  return (
    <Link
      to={to}
      onClick={onPick}
      preventScrollReset
      aria-current={picked ? "true" : undefined}
      className={cn(
        "flex min-h-target-min min-w-target-min items-center gap-2 rounded-chip px-2.5 py-1.5 text-meta text-ink no-underline transition-colors duration-100 motion-reduce:transition-none aria-[current=true]:font-bold",
        className,
      )}
    >
      {icon === null ? null : <Icon name={icon} className="size-4 shrink-0" />}
      {label}
      {picked ? <span className="sr-only">, {t("feed.filter.selected")}</span> : null}
    </Link>
  );
}

// The two filters in one quiet row: the time as a segmented row, and the hazard, named, as a disclosure that opens
// its choices under it, with no script too. Picking one closes them, and the keyboard goes on from the name.
export function Filters({ hazard, period }: { readonly hazard: string | null; readonly period: FeedPeriod }) {
  const t = useText();
  const choices = useRef<HTMLDetailsElement>(null);
  const close = () => {
    const box = choices.current as HTMLDetailsElement;
    box.open = false;
    box.querySelector("summary")?.focus();
  };
  return (
    <div className="flex flex-wrap items-start gap-2">
      <nav
        aria-label={t("feed.period.label")}
        className="flex grow flex-wrap rounded-control border border-control bg-surface p-px"
      >
        {FEED_PERIODS.map((id) => (
          <FilterLink
            key={id}
            to={`/feed${feedQuery(hazard, id)}`}
            picked={period === id}
            icon={null}
            label={t(`feed.period.${id}`)}
            className="grow justify-center px-2 hover:underline aria-[current=true]:bg-selected aria-[current=true]:text-primary forced-colors:aria-[current=true]:underline"
          />
        ))}
      </nav>
      <details ref={choices} className="group/hazard min-w-0 grow open:basis-full">
        <summary className="flex min-h-target cursor-pointer list-none items-center justify-between gap-2 rounded-control border border-control bg-surface px-3 py-2 text-meta font-semibold hover:bg-sunken [&::-webkit-details-marker]:hidden">
          <span className="sr-only">{t("feed.filter.label")}: </span>
          <span className="flex min-w-0 items-center gap-2">
            {hazard === null ? null : <Icon name={hazardIcon(hazard)} className="size-4 shrink-0" />}
            {hazard === null ? t("feed.filter.all") : t(hazardKey(hazard))}
          </span>
          <Icon
            name="chevronRight"
            className="size-4 shrink-0 rotate-90 text-muted group-open/hazard:-rotate-90 motion-safe:transition-transform"
          />
        </summary>
        <nav
          aria-label={t("feed.filter.label")}
          className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-x-2 rounded-control bg-shoal p-2"
        >
          <FilterLink
            to={`/feed${feedQuery(null, period)}`}
            picked={hazard === null}
            icon={hazard === null ? "check" : null}
            label={t("feed.filter.all")}
            className="hover:bg-surface"
            onPick={close}
          />
          {SELECTABLE_HAZARD_TYPES.map((id) => (
            <FilterLink
              key={id}
              to={`/feed${feedQuery(id, period)}`}
              picked={hazard === id}
              icon={hazard === id ? "check" : hazardIcon(id)}
              label={t(hazardKey(id))}
              className="hover:bg-surface"
              onPick={close}
            />
          ))}
        </nav>
      </details>
    </div>
  );
}

const MODES = [
  { id: "events", to: "/feed", icon: "map" },
  { id: "watch", to: "/feed?mode=peringatan", icon: "bell" },
] as const;

// The Alun-alun's two views (upstream DP-11), what is happening and what is on watch, as one
// segmented switch; the picked half carries a check, weight and the raised thumb. A longer word takes more than
// its half; where large text leaves the two no room side by side, they stack.
export function FeedModes({ mode }: { readonly mode: "events" | "watch" }) {
  const t = useText();
  return (
    <nav aria-label={t("feed.mode.label")} className="flex w-full flex-wrap gap-1 rounded-control bg-shoal p-1">
      {MODES.map(({ id, to, icon }) => (
        <Link
          key={id}
          to={to}
          aria-current={id === mode ? "true" : undefined}
          // The other view takes the pressed link with it: the page is told by this half (useToldPage).
          data-told={id === mode ? "" : undefined}
          className="inline-flex min-h-target grow basis-28 items-center justify-center gap-2 rounded-chip px-2 font-medium text-muted no-underline transition-colors duration-100 hover:text-ink motion-reduce:transition-none md:px-4 aria-[current=true]:bg-thumb aria-[current=true]:font-bold aria-[current=true]:text-ink aria-[current=true]:shadow-card"
        >
          <Icon name={id === mode ? "check" : icon} className="size-4" />
          {t(`feed.mode.${id}`)}
        </Link>
      ))}
    </nav>
  );
}

// The standing fact at the foot of Alun-alun's list: what is never shown of a reporter.
export function FeedPrivacy() {
  const t = useText();
  return (
    <p className="flex items-start gap-2 text-meta text-muted">
      <Icon name="shield" className="mt-0.5 size-4 shrink-0" />
      {t("feed.privacy")}
    </p>
  );
}
