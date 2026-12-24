import { Icon } from "@centurisk97/platform/kit";
import { Link } from "react-router";
import type { Nation } from "../../../src/contract/outlook";
import { dateTimeText } from "../../../src/copy/time";
import { cn } from "../../lib/cn";
import { useOfflineEmergency } from "../../lib/hooks";
import { useText } from "../../lib/text";
import { NationCounts } from "./NationLegend";
import { NationMap } from "./NationMap";

const button =
  "inline-flex min-h-target-main items-center justify-center gap-2 rounded-control px-3.5 text-[1.0625rem] font-bold tracking-[-0.015em] no-underline transition-colors duration-150 motion-reduce:transition-none";

// What to press, on one white panel docked to the map: the report first and largest, then what cannot wait for one,
// then a missing person. The names keep the ids the tour points at.
function Actions() {
  const t = useText();
  // With no signal the emergency door opens the one-tap page this phone keeps, as a page of its own:
  // a page asked of the server would not come.
  const offline = useOfflineEmergency();
  return (
    <div className="flex flex-col rounded-t-dock bg-surface px-4 pt-4 pb-1 text-ink in-data-[theme=dark]:ring-1 in-data-[theme=dark]:ring-line [--focus:var(--focus-page)] md:px-6 md:pt-6 lg:rounded-dock lg:px-4 lg:pt-4">
      <Link
        to="/report"
        aria-labelledby="door-report"
        aria-describedby="door-report-note"
        className="flex min-h-[4.5rem] items-center gap-3.5 rounded-control bg-accent px-4 py-2.5 text-on-accent no-underline transition-colors duration-150 hover:bg-[color-mix(in_oklab,var(--accent),white_18%)] motion-reduce:transition-none"
      >
        <Icon name="send" className="size-6 shrink-0" />
        <span className="flex min-w-0 flex-col wrap-anywhere">
          <span id="door-report" className="text-[min(1.3125rem,9.5vw)] leading-tight font-bold tracking-[-0.02em]">
            {t("home.door.report")}
          </span>
          <span id="door-report-note" className="mt-0.5 text-meta leading-snug font-medium text-balance">
            {t("home.door.report.note")}
          </span>
        </span>
      </Link>
      <section aria-labelledby="emergency-heading" className="flex flex-col gap-2 pt-4">
        <p className="text-meta text-muted">
          <b id="emergency-heading" className="block text-body font-bold text-ink md:max-lg:inline">
            {t("about.emergency.title")}
          </b>{" "}
          {t("about.emergency.body")}
        </p>
        {/* The calls first, for eye and ear; the emergency report beside them where all three fit on one line. */}
        <div className="flex flex-wrap gap-2">
          <a
            href={`tel:${t("about.emergency.112")}`}
            aria-label={`${t("about.emergency.112")} ${t("about.emergency.112Label")}`}
            className={cn(button, "grow-[999] basis-[8.5rem] bg-signal text-on-signal hover:bg-signal-deep")}
          >
            <Icon name="phone" className="size-6" />
            {t("about.emergency.112")}
          </a>
          <a
            href={`tel:${t("about.emergency.117")}`}
            aria-label={`${t("about.emergency.117")} ${t("about.emergency.117Label")}`}
            className={cn(button, "grow border-[1.5px] border-control px-3 text-ink hover:bg-sunken")}
          >
            {t("about.emergency.117")}
          </a>
          <Link
            to={offline ? "/emergency" : "/report?emergency=1"}
            aria-labelledby="door-emergency"
            className={cn(
              button,
              "min-w-0 grow border-[1.5px] border-signal-ink px-3 text-body text-signal-ink hover:bg-sunken",
            )}
          >
            <span id="door-emergency" className="min-w-0 wrap-anywhere">
              {t("home.door.emergency")}
            </span>
          </Link>
        </div>
      </section>
      <Link
        to="/missing"
        aria-labelledby="door-missing"
        className="mt-1.5 flex min-h-target items-center gap-2.5 rounded-control font-semibold text-ink no-underline underline-offset-4 hover:underline"
      >
        <Icon name="userSearch" className="size-6 shrink-0" />
        <span id="door-missing" className="min-w-0 flex-1 wrap-anywhere">
          {t("home.door.missing")}
        </span>
        <Icon name="chevronRight" className="size-5 shrink-0" />
      </Link>
    </div>
  );
}

// The room the page's frame leaves above the fold: under the header, and over a phone's bar. On a short phone the fold
// falls right under the report button: what stands below it in the panel is at least 11rem tall, 15rem where the
// emergency report has a line of its own, and the map has only the height the words leave it (NationMap in a column).
const FOLD = cn(
  "min-h-[calc(100svh-61px-var(--spacing-dock))] lg:min-h-[calc(100svh-118px)]",
  "short:min-h-[calc(100svh-61px-var(--spacing-dock)+11rem)] short:max-[24rem]:min-h-[calc(100svh-61px-var(--spacing-dock)+15rem)]",
);
// There it names no regency either: its line needs a map of its full size.
const SHORT = "short:flex short:flex-1 short:flex-col short:justify-center short:**:data-named:hidden";
// A question this long takes three lines and more on a phone, so all but the tallest set it smaller.
const LONG = 28;
// On a wide screen the country is as wide as it can be with the question and the panel under it on one screen, but
// never too small to name regencies on.
const COUNTRY = "lg:mx-auto lg:w-[min(97vw,max(64rem,calc((100svh-118px-19.5rem)*2.61)))]";

// The opening of the site: its one question, the country as the forecast sees it, and what to press. The words and
// the panel come first in the page and need neither the forecast nor a script; without a forecast the country stays
// quiet and nothing is said of it.
export function HomeHero({ nation }: { readonly nation: Nation | null }) {
  const t = useText();
  const ask = t("home.hero.ask");
  return (
    <section aria-labelledby="home-heading" className={cn("navy flex flex-col", FOLD)}>
      <div className="contents lg:order-2 lg:mx-auto lg:grid lg:w-full lg:max-w-[72rem] lg:grid-cols-[minmax(0,1fr)_min(26rem,38%)] lg:items-end lg:gap-x-8 lg:px-6 lg:pb-7 low:items-start">
        <div className="px-4 pt-4.5 short:pt-3.5 md:px-6 md:pt-8 lg:p-0">
          <h1
            id="home-heading"
            className={cn(
              "text-headline text-balance low:pt-7 low:text-[min(3rem,4.2vw)]",
              ask.length > LONG && "[@media(max-width:59.99rem)_and_(max-height:52rem)]:text-[min(2.5rem,10vw)]",
            )}
          >
            {ask}
          </h1>
          <p className="mt-3 hidden max-w-[60ch] text-balance text-card text-on-hero-muted md:block lg:mt-5">
            {t("home.hero.lead")}
          </p>
        </div>
        <div className="order-3">
          <Actions />
        </div>
      </div>
      <div className="order-2 flex flex-1 flex-col justify-center py-3 short:py-2.5 lg:order-1 lg:justify-start lg:pt-3 lg:pb-0 lg:max-[66rem]:pb-8">
        <NationMap nation={nation} className={cn(COUNTRY, SHORT)}>
          {nation === null ? null : (
            <Link
              to="/feed?mode=peringatan"
              // Over the map from lg, in the open sea at its top, inside the page's column however much wider the map is.
              className="group/counts mt-4 block rounded-control px-4 text-map-text no-underline short:mt-2 md:flex md:items-end md:gap-8 md:px-6 lg:absolute lg:-top-1 lg:right-[calc((100cqw-min(69rem,100vw-3rem))/2)] lg:mt-0 lg:items-start lg:gap-7 lg:px-0"
            >
              <div className="shrink-0">
                <b className="flex items-center gap-1 text-meta text-white underline-offset-4 group-hover/counts:underline">
                  {t("feed.mode.watch")}
                  <Icon name="chevronRight" className="size-4" />
                </b>
                <NationCounts nation={nation} />
              </div>
              <p className="mt-1 text-pretty text-meta md:mt-0 lg:w-80 lg:text-right">
                <span className="block">
                  {t("info.outlook.madeAt", { time: dateTimeText(t, { utc: nation.madeAt, zone: "WIB" }) })}
                </span>{" "}
                {t("sigap.info.text")}
              </p>
            </Link>
          )}
        </NationMap>
      </div>
    </section>
  );
}
