import { Icon } from "@centurisk97/platform/kit";
import { Link } from "react-router";
import type { Nation } from "../../../src/contract/outlook";
import { dateTimeText } from "../../../src/copy/time";
import { cn } from "../../lib/cn";
import { useOfflineEmergency } from "../../lib/hooks";
import { sigapSmall } from "../../lib/sigap";
import { useText } from "../../lib/text";
import { NationCounts } from "./NationLegend";
import { NationMap } from "./NationMap";

const button =
  "inline-flex min-h-target-main items-center justify-center gap-2 rounded-control px-3.5 text-[1.0625rem] font-bold tracking-[-0.015em] no-underline transition-colors duration-150 motion-reduce:transition-none";

// Sigap leans over the report button and waves: who the report is told to. A picture and no control, which does not
// grow with the reader's text. Below lg he has the room between the question and the panel, and steps out where that is
// lower than he stands; a phone on its side has none for him. The counts' note keeps clear of him, and so do the names
// on the map (GREETER in src/domain/nationMap.ts), but not a name with no place on it: that one stands where he would.
function Greeter({ nameBelow }: { readonly nameBelow: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none relative z-1 max-lg:col-1 max-lg:row-[2/4] max-lg:[container-type:size]"
    >
      <span
        className={cn(
          "absolute end-5 -bottom-4 block h-[calc(var(--sigap)*0.475)] w-[calc(var(--sigap)*0.51)] overflow-hidden md:end-7 md:-bottom-6 lg:end-2 lg:bottom-0 side:hidden [@container_(max-height:33px)]:hidden",
          "[--sigap:118px] [@media(min-width:60rem)_and_(max-width:71.99rem)]:end-0 [@media(min-width:60rem)_and_(max-width:71.99rem)]:[--sigap:84px] [@media(min-width:72rem)_and_(min-height:54.5rem)]:[--sigap:134px]",
          nameBelow && "min-[66rem]:hidden",
        )}
      >
        <img
          src={sigapSmall("sapa")}
          alt=""
          width={118}
          height={118}
          decoding="async"
          className="absolute top-[calc(var(--sigap)*-0.12)] left-1/2 size-(--sigap) max-w-none -translate-x-[47%]"
        />
      </span>
    </div>
  );
}

// What to press, on one white panel docked to the map: the report first and largest, then what cannot wait for one,
// then a missing person. The names keep the ids the tour points at. Its parts are rows of the opening's own grid, so
// the first screen ends under the calls whatever stands above and below them; on a wide screen it is one card.
const PART = "col-1 max-lg:bg-surface max-lg:px-4 max-lg:md:px-6";
function Actions({ closed, nameBelow }: { readonly closed: boolean; readonly nameBelow: boolean }) {
  const t = useText();
  // With no signal the emergency door opens the one-tap page this phone keeps, as a page of its own:
  // a page asked of the server would not come.
  const offline = useOfflineEmergency();
  return (
    <div className="contents text-ink [--focus:var(--focus-page)] lg:block lg:rounded-dock lg:bg-surface lg:px-4 lg:pt-4 lg:pb-1 lg:in-data-[theme=dark]:ring-1 lg:in-data-[theme=dark]:ring-line">
      <Greeter nameBelow={nameBelow} />
      <div
        className={cn(
          PART,
          "row-4 pt-4 pb-2 max-lg:rounded-t-dock max-lg:in-data-[theme=dark]:ring-1 max-lg:in-data-[theme=dark]:ring-line max-lg:md:pt-6 abreast:col-span-full side:pt-4 abreast:pe-[calc(40%+0.25rem)] lg:pt-0",
        )}
      >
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
        <p className="pt-4 text-pretty text-meta text-muted">
          <b id="emergency-heading" className="block text-body font-bold text-ink md:max-lg:inline">
            {t("about.emergency.title")}
          </b>{" "}
          {t("about.emergency.body")}
        </p>
      </div>
      {/* The calls first, for eye and ear; the emergency report beside them where all three fit on one line. A second
            line is a row of its own, which the first screen does without. */}
      <section
        aria-labelledby="emergency-heading"
        className={cn(
          PART,
          "row-[5/7] flex flex-wrap content-start gap-2 abreast:col-2 abreast:row-4 abreast:bg-transparent abreast:ps-1 abreast:pt-4",
        )}
      >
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
      </section>
      <div className={cn(PART, "row-7 pt-1.5 abreast:col-span-full max-lg:pb-1", closed && "short:rounded-b-dock")}>
        <Link
          to="/missing"
          aria-labelledby="door-missing"
          className="flex min-h-target items-center gap-2.5 rounded-control font-semibold text-ink no-underline underline-offset-4 hover:underline"
        >
          <Icon name="userSearch" className="size-6 shrink-0" />
          <span id="door-missing" className="min-w-0 flex-1 wrap-anywhere">
            {t("home.door.missing")}
          </span>
          <Icon name="chevronRight" className="size-5 shrink-0" />
        </Link>
      </div>
    </div>
  );
}

// A question this long takes three lines and more, so a wide screen and all but the tallest phones set it smaller.
const LONG = 28;

// The opening is one column of rows: the question, the country, its counts, the report, the calls, what of them takes
// a second line, a missing person, and, on a short phone, the counts here instead. An empty box as tall as the first
// screen, less what the page's frame takes of it, reaches from the question to the calls (before:), and only the
// country gives and takes: the report and the calls stand above the bar on any phone, in any language, whatever the
// height of the rest. On the tallest screens the missing person's row is above it too.
const COLUMN = cn(
  "grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto_auto_var(--spacing-target-main)]",
  // An older browser knows only the tallest its screen gets.
  "[--screen:100vh] supports-[height:1svh]:[--screen:100svh]",
  // On its side a phone has the calls beside the report, in one row of the two.
  "abreast:grid-cols-[3fr_2fr] abreast:grid-rows-[auto_minmax(0,1fr)_auto_auto] abreast:before:[grid-area:1/1/5/3]",
  "before:[grid-area:1/1/6/2] before:h-[calc(var(--screen)-max(61px,3rem)-var(--spacing-dock)-env(safe-area-inset-top)-0.25rem)]",
  // A screen taller than it is wide shows the next part rather than an empty sea.
  "lg:flex lg:min-h-[min(100svh-118px,90vw)] lg:flex-col lg:before:hidden",
);
const TALLEST = "[@media(min-height:56rem)]:before:[grid-row-end:8]";
// The country fills its row, never more than its width asks. A short phone draws it in what the words leave it, or not
// at all: under 3rem it goes to a column of its own beside the empty first one, out of sight.
const COUNTRY_ROW = cn(
  "col-1 row-2 abreast:col-span-full max-lg:my-3 max-lg:flex max-lg:flex-col max-lg:justify-center",
  "short:my-0 short:h-0 short:min-h-full short:flex-wrap short:overflow-hidden short:before:w-full short:*:mb-2.5",
);
// It names a regency at the end of a line, which needs a map of its full size: only where the row, as the words leave
// it, is high enough for that map and the name under it, on a tablet with the margins' help. A short phone has no such
// room.
const NAMES = cn(
  "short:**:data-named:hidden max-lg:[@media(min-height:48.01rem)]:[container-type:size]",
  "max-md:[@container_(min-aspect-ratio:197/100)]:**:data-named:hidden",
  "md:[@container_(min-aspect-ratio:240/100)]:**:data-named:hidden",
  "[@container_(max-aspect-ratio:240/100)]:*:first:min-h-[calc(100cqw*18/47)]",
  // Larger text may leave the row less than the smallest map.
  "max-lg:[@container_(max-height:47.99px)]:*:hidden",
);
// On a wide screen the country is as wide as it can be with the question and the panel under it on one screen, but
// never too small to name regencies on, unless the reader's text is so large that the panel would leave the screen.
const COUNTRY = cn(
  "lg:mx-auto lg:w-[min(97vw,max(64rem,calc((100svh-118px-22.5rem)*2.61)))]",
  "[@media(min-width:60rem)_and_(max-height:41rem)]:w-[min(97vw,max(1024px,calc((100svh-118px-22.5rem)*2.61)))]",
);

// The opening of the site: its one question, the country as the forecast sees it, and what to press. The words and
// the panel come first in the page and need neither the forecast nor a script; without a forecast the country stays
// quiet and nothing is said of it.
export function HomeHero({ nation }: { readonly nation: Nation | null }) {
  const t = useText();
  const ask = t("home.hero.ask");
  const long = ask.length > LONG;
  return (
    <section aria-labelledby="home-heading" className={cn("navy", COLUMN, !long && TALLEST)}>
      <div
        className={cn(
          "contents lg:order-2 lowest:order-0 lowest:pt-12 lg:mx-auto lg:grid lg:w-full lg:max-w-[72rem] lg:grid-cols-[minmax(0,1fr)_min(26rem,38%)] lg:items-end lg:gap-x-8 lg:px-6 lg:pb-7 low:items-start",
          // Where the panel beside it may end below the screen, a question this long does not wait for its foot.
          long && "[@media(min-width:60rem)_and_(max-height:58rem)]:items-start",
        )}
      >
        <div className="col-1 row-1 abreast:col-span-full px-4 pt-4.5 short:pt-3.5 short:pb-3 md:px-6 md:pt-8 side:pt-3.5 lg:p-0">
          <h1
            id="home-heading"
            className={cn(
              "text-headline text-balance low:pt-7 low:text-[min(3rem,4.2vw)] side:text-[min(2rem,12.5vw)]!",
              !long && "short:md:text-[3rem]",
              long &&
                "side:text-[min(2rem,10vw)]! lg:text-[min(4.25rem,4.4vw)] [@media(min-width:60rem)_and_(min-height:58.01rem)]:text-[min(4.25rem,6.2vw)] [@media(max-width:59.99rem)_and_(max-height:55.99rem)]:text-[min(2.5rem,10vw)] abreast:text-[min(2rem,4.4vw)]!",
            )}
          >
            {ask}
          </h1>
          <p className="mt-3 hidden max-w-[60ch] text-balance text-card text-on-hero-muted md:block lg:mt-5 side:hidden">
            {t("home.hero.lead")}
          </p>
        </div>
        {/* The counts stand under it on a short phone. */}
        <Actions closed={nation !== null} nameBelow={nation?.marks[0]?.label === null} />
      </div>
      <div className="contents lg:relative lg:order-1 lg:flex lg:flex-1 lg:flex-col lg:pt-3 lg:max-[66rem]:pb-8 [@media(min-width:66rem)_and_(min-height:54.5rem)]:pb-12">
        <NationMap nation={nation} className={cn(COUNTRY, COUNTRY_ROW, NAMES)} />
        {nation === null ? null : (
          <Link
            to="/feed?mode=peringatan"
            // Over the map from lg, in the open sea at its top, inside the page's column however much wider the map is.
            className="group/counts col-1 row-3 abreast:col-span-full mt-1 block rounded-control px-4 pb-3 text-map-text no-underline short:row-8 short:mt-0 short:py-5 md:px-6 min-[48rem]:flex min-[48rem]:flex-wrap min-[48rem]:items-end min-[48rem]:gap-x-8 min-[48rem]:gap-y-1 lg:absolute lg:top-2 lg:right-[calc((100%-min(69rem,100vw-3rem))/2)] lg:mt-0 lg:flex-nowrap lg:items-start lg:gap-7 lg:p-0 lg:[text-shadow:0_0_3px_var(--hero),0_0_6px_var(--hero)]"
          >
            <div className="shrink-0">
              <b className="flex items-center gap-1 text-meta text-white underline-offset-4 group-hover/counts:underline">
                {t("feed.mode.watch")}
                <Icon name="chevronRight" className="size-4" />
              </b>
              <NationCounts nation={nation} />
            </div>
            <p className="mt-1 text-balance text-meta min-[48rem]:mt-0 min-[48rem]:grow min-[48rem]:basis-[20.5rem] lg:w-80 lg:flex-none lg:text-right">
              <span className="block">
                {t("info.outlook.madeAt", { time: dateTimeText(t, { utc: nation.madeAt, zone: "WIB" }) })}
              </span>{" "}
              {/* Sigap stands beside these lines wherever they lie on the panel. A sentence has lines of its own. */}
              <span className="block pe-16 max-lg:min-h-7 short:min-h-0 short:pe-0 lg:pe-0">
                {t("sigap.info.text")
                  .split(". ")
                  .map((sentence, index, all) => (
                    <span key={sentence} className="block text-balance lg:inline">
                      {index < all.length - 1 ? `${sentence}. ` : sentence}
                    </span>
                  ))}
              </span>
            </p>
          </Link>
        )}
      </div>
    </section>
  );
}
