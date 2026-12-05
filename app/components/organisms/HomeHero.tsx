import { useEffect, useState } from "react";
import { Link } from "react-router";
import { LANGUAGES, type LanguageId } from "../../../src/copy/languages";
import type { NotedFact } from "../../../src/domain/turn/acknowledge";
import { cn } from "../../lib/cn";
import { useHydrated, useOfflineEmergency } from "../../lib/hooks";
import { factText } from "../../lib/noted";
import { useText } from "../../lib/text";
import { Icon } from "../atoms/Icon";
import type { IconName } from "../atoms/icons";
import { SigapAvatar } from "../molecules/SigapAvatar";
import { SigapTour } from "./SigapTour";

// The two ways in, each with what it is for. Their names keep the ids the tour points at. At large text
// (a column under 16rem) a door stacks, its mark over its words, and a word wider than the door breaks.
function Door({
  to,
  door,
  icon,
  look,
}: {
  readonly to: string;
  readonly door: "report" | "emergency";
  readonly icon: IconName;
  readonly look: string;
}) {
  const t = useText();
  return (
    <Link
      to={to}
      aria-labelledby={`door-${door}`}
      aria-describedby={`door-${door}-note`}
      className={cn(
        "group flex min-h-20 items-center gap-4 rounded-card px-5 py-4 no-underline shadow-float transition duration-150 ease-out wrap-anywhere motion-reduce:transition-none @max-[16rem]:flex-col @max-[16rem]:items-start @max-[16rem]:gap-3",
        look,
      )}
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-black/10">
        <Icon name={icon} className="size-6" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span id={`door-${door}`} className="text-card font-extrabold">
          {t(`home.door.${door}`)}
        </span>
        <span id={`door-${door}-note`} className="text-meta opacity-90">
          {t(`home.door.${door}.note`)}
        </span>
      </span>
      <Icon
        name="chevronRight"
        className="size-6 shrink-0 transition-transform duration-150 group-hover:translate-x-1 motion-reduce:transition-none @max-[16rem]:hidden"
      />
    </Link>
  );
}

// Words in four of the languages Sigap reads, each with what it notes of them, as the chat notes them.
const EXAMPLES: readonly {
  readonly lang: LanguageId;
  readonly hazard: string;
  readonly facts: readonly NotedFact[];
}[] = [
  {
    lang: "jv",
    hazard: "flood",
    facts: [
      { field: "waterDepth", value: "knee" },
      { field: "housesFlooded", value: 20 },
    ],
  },
  {
    lang: "su",
    hazard: "landslide",
    facts: [
      { field: "housesHeavy", value: 3 },
      { field: "injured", value: 2 },
    ],
  },
  {
    lang: "en",
    hazard: "buildingFire",
    facts: [
      { field: "housesHeavy", value: 6 },
      { field: "missing", value: 2 },
    ],
  },
  {
    lang: "min",
    hazard: "flood",
    facts: [
      { field: "displacedPeople", value: 40 },
      { field: "shelters", value: "musajik" },
    ],
  },
];
const EXAMPLE_MS = 7000;
// Each language named as the language picker names it.
const NAMES = Object.fromEntries(LANGUAGES) as Record<LanguageId, string>;
const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// The time between one line of an example and the next as they rise.
const LINE_MS = 700;

// One example's lines, only those risen so far: the card holds no empty band waiting for the rest, and
// grows as they rise. Only the example shown is drawn.
function Conversation({ example, risen }: { readonly example: (typeof EXAMPLES)[number]; readonly risen: number }) {
  const t = useText();
  const noted = [t(`hazard.${example.hazard}.label`), ...example.facts.map((fact) => factText(t, fact))];
  return (
    <ol className="flex flex-col gap-2.5 text-body">
      <li className="flex max-w-[88%] flex-col items-end gap-1 self-end motion-safe:animate-rise">
        <span className="text-meta text-muted">{NAMES[example.lang]}</span>
        <span lang={example.lang} className="rounded-[1.125rem] rounded-ee-chip bg-primary px-4 py-2.5 text-on-primary">
          {t(`home.demo.said.${example.lang}`)}
        </span>
      </li>
      {risen < 2 ? null : (
        <li className="flex max-w-[92%] flex-col gap-2 self-start rounded-[1.125rem] rounded-es-chip border border-line bg-surface px-4 py-3 motion-safe:animate-rise">
          <span>{t("reply.noted")}</span>
          <span className="flex flex-wrap gap-1.5">
            {noted.map((fact) => (
              <span
                key={fact}
                className="inline-flex items-center gap-1 rounded-chip bg-selected px-2.5 py-1 text-meta font-semibold text-primary"
              >
                <Icon name="check" className="size-4" />
                {fact}
              </span>
            ))}
          </span>
        </li>
      )}
      {risen < 3 ? null : (
        <li className="max-w-[92%] self-start rounded-[1.125rem] rounded-es-chip border border-line bg-surface px-4 py-2.5 motion-safe:animate-rise">
          {t("home.demo.next")}
        </li>
      )}
    </ol>
  );
}

// What a report looks like from the inside: words in a regional language, what Sigap noted of them,
// and the next question. An example, and named so. It turns to the next language every few seconds,
// holds while pointed at or focused, stops once one is picked, and stays put for less motion.
function SigapDemo() {
  const t = useText();
  const hydrated = useHydrated();
  const [touring, setTouring] = useState(false);
  const [at, setAt] = useState(0);
  const [turning, setTurning] = useState(true);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!turning || held || still()) return;
    const timer = setInterval(() => setAt((current) => (current + 1) % EXAMPLES.length), EXAMPLE_MS);
    return () => clearInterval(timer);
  }, [turning, held]);
  // A new example rises line by line; with less motion, or before the page runs, it shows whole.
  const [risen, setRisen] = useState(3);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new example rises again from its first line.
  useEffect(() => {
    if (!hydrated || still()) return;
    setRisen(1);
    const second = setTimeout(() => setRisen(2), LINE_MS);
    const third = setTimeout(() => setRisen(3), 2 * LINE_MS);
    return () => {
      clearTimeout(second);
      clearTimeout(third);
    };
  }, [at, hydrated]);
  const hold = () => setHeld(true);
  const release = () => setHeld(false);
  return (
    <figure
      aria-labelledby="demo-label"
      onMouseEnter={hold}
      onMouseLeave={release}
      onFocus={hold}
      onBlur={release}
      className="flex flex-col gap-3 rounded-card bg-surface p-4 text-ink shadow-float [--focus:var(--focus-page)] md:p-5"
    >
      <figcaption className="flex flex-wrap items-center gap-3 border-b border-line pb-3 wrap-anywhere">
        <SigapAvatar className="size-11" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-bold">Sigap</span>
          <span className="text-meta text-muted">{t("home.demo.role")}</span>
        </span>
        <span id="demo-label" className="rounded-chip bg-sunken px-2.5 py-1 text-meta font-semibold text-muted">
          {t("home.demo.label")}
        </span>
      </figcaption>
      <Conversation key={EXAMPLES[at]?.lang} example={EXAMPLES[at] as (typeof EXAMPLES)[number]} risen={risen} />
      {hydrated ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setTouring(true)}
            className="inline-flex min-h-target-min items-center gap-1.5 rounded-control font-semibold text-primary underline-offset-4 hover:underline"
          >
            <Icon name="circleHelp" className="size-5" />
            {t("sigap.home.tour")}
          </button>
          <fieldset aria-label={t("app.language.label")} className="-me-2.5 flex">
            {EXAMPLES.map((one, index) => (
              <button
                key={one.lang}
                type="button"
                aria-label={NAMES[one.lang]}
                aria-pressed={index === at}
                onClick={() => {
                  setAt(index);
                  setTurning(false);
                }}
                className="group flex size-target-min items-center justify-center rounded-full"
              >
                {/* A dot either way: the current one is ringed, never stretched into a pill. */}
                <span
                  className={cn(
                    "size-2 rounded-full",
                    index === at
                      ? "bg-primary ring-2 ring-primary ring-offset-2 ring-offset-surface"
                      : "bg-muted group-hover:bg-ink",
                  )}
                />
              </button>
            ))}
          </fieldset>
        </div>
      ) : null}
      {touring ? <SigapTour onClose={() => setTouring(false)} /> : null}
    </figure>
  );
}

// When a life is at risk a report waits too long: the two numbers, one press each.
function CallNow() {
  const t = useText();
  const call =
    "inline-flex min-h-target items-center gap-2 rounded-control px-4 font-extrabold tabular-nums no-underline";
  return (
    <section
      aria-labelledby="emergency-heading"
      className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-card border border-on-hero-muted/40 px-4 py-3"
    >
      <p className="min-w-0 flex-1 basis-56">
        <span id="emergency-heading" className="font-bold">
          {t("about.emergency.title")}
        </span>{" "}
        <span className="text-on-hero-muted">{t("about.emergency.body")}</span>
      </p>
      <span className="flex gap-2">
        <a
          href={`tel:${t("about.emergency.112")}`}
          aria-label={`${t("about.emergency.112")} ${t("about.emergency.112Label")}`}
          className={cn(call, "bg-signal text-on-signal hover:bg-signal-deep")}
        >
          <Icon name="phone" className="size-5" />
          {t("about.emergency.112")}
        </a>
        <a
          href={`tel:${t("about.emergency.117")}`}
          aria-label={`${t("about.emergency.117")} ${t("about.emergency.117Label")}`}
          className={cn(call, "border border-on-hero-muted/60 text-on-hero hover:bg-on-hero/8")}
        >
          <Icon name="phone" className="size-5" />
          {t("about.emergency.117")}
        </a>
      </span>
    </section>
  );
}

const quietLink =
  "inline-flex min-h-target items-center gap-1.5 rounded-control px-3 font-semibold text-on-hero underline decoration-on-hero-muted/50 underline-offset-4 hover:decoration-on-hero";

// The opening band asks the one question the site is for, offers the two ways to answer it, shows
// how a report goes, and the numbers to call when a life is at risk.
export function HomeHero({ sent }: { readonly sent: boolean }) {
  const t = useText();
  // With no signal the emergency door opens the one-tap page this phone keeps, as a page of its own:
  // a page asked of the server would not come.
  const offline = useOfflineEmergency();
  return (
    <section aria-labelledby="home-heading" className="contours border-b-2 border-band-edge text-on-hero">
      <div className="mx-auto grid max-w-[72rem] grid-cols-[minmax(0,1fr)] gap-10 px-4 py-10 md:px-6 md:py-14 lg:grid-cols-[minmax(0,1fr)_25rem] lg:items-start lg:gap-16 lg:py-20">
        <div className="flex flex-col gap-6">
          <h1 id="home-heading" className="max-w-[15ch] text-display font-extrabold tracking-[-0.025em] text-balance">
            {t("home.hero.ask")}
          </h1>
          <p className="max-w-[48ch] text-card text-on-hero-muted text-pretty">{t("home.hero.tell")}</p>
          <div className="@container grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            <Door
              to="/report"
              door="report"
              icon="send"
              look="bg-accent text-on-accent hover:bg-[color-mix(in_oklab,var(--accent),white_14%)]"
            />
            <Door
              to={offline ? "/emergency" : "/report?emergency=1"}
              door="emergency"
              icon="triangleAlert"
              look="bg-signal text-on-signal hover:bg-signal-deep"
            />
          </div>
          <CallNow />
          <div className="-mx-3 flex flex-wrap">
            <Link to="/missing" aria-labelledby="door-missing" className={quietLink}>
              <Icon name="userSearch" className="size-5" />
              <span id="door-missing">{t("home.door.missing")}</span>
            </Link>
            <Link to={sent ? "/reports" : "#steps"} className={quietLink}>
              <Icon name="chevronRight" className="size-5" />
              {t(sent ? "home.reports.check" : "home.flow.link")}
            </Link>
          </div>
        </div>
        <SigapDemo />
      </div>
    </section>
  );
}
