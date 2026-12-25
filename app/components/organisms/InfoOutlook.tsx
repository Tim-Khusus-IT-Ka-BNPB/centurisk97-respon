import { Icon, type IconName } from "@centurisk97/platform/kit";
import { useEffect, useState } from "react";
import type { OutlookView } from "../../../src/contract/outlook";
import { dateTimeText, weekdayText } from "../../../src/copy/time";
import { cn } from "../../lib/cn";
import { LEVEL_FILL, type Level } from "../../lib/levels";
import { SECTION_TITLE } from "../../lib/look";
import { useText } from "../../lib/text";
import { InfoSearch } from "./InfoSearch";
import { LevelTag } from "./LevelTag";
import { NationMap } from "./NationMap";
import { landOf, RegencyMap } from "./RegencyMap";

type Day = OutlookView["days"][number];
type Threat = Day["threats"][number];

// A day's highest level, of its rain and its threats.
const dayLevel = (day: Day): Level =>
  Math.max(day.rainLevel ?? 0, ...day.threats.map((threat) => threat.level)) as Level;

// Each threat of the three days once, at its highest level, highest first.
function threatsOf(outlook: OutlookView): readonly Threat[] {
  const byLevel = outlook.days.flatMap((day) => day.threats).sort((a, b) => b.level - a.level);
  return byLevel.filter((threat, index) => byLevel.findIndex((one) => one.code === threat.code) === index);
}

const THREAT_ICONS: Readonly<Record<string, IconName>> = {
  BNJ: "droplets",
  LSR: "mountain",
  API: "flame",
  ASP: "gauge",
  GEL: "waves",
  ROB: "waves",
  CEX: "tornado",
};

const rainText = (t: ReturnType<typeof useText>, { rainMm }: Day): string =>
  rainMm === null ? t("info.day.rainUnknown") : t("info.day.rain", { mm: rainMm });

// One threat of a day, or its rain, with its level: the word on the level's colour, broken over two lines where
// the two are too long for one.
function LevelRow({ words, level }: { readonly words: string; readonly level: Level }) {
  const t = useText();
  return (
    <span
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-3 rounded-chip px-3 py-1.5 text-meta",
        LEVEL_FILL[level],
      )}
    >
      {words} <b className="font-bold">{t(`info.level.${level}`)}</b>
    </span>
  );
}

// A day as a radio: picked, the regency's land above takes its level's colour, with no script.
function DayRow({ day, picked }: { readonly day: Day; readonly picked: boolean }) {
  const t = useText();
  const named = weekdayText(t, day.date);
  const comma = named.indexOf(", ");
  const rain = rainText(t, day);
  return (
    <label className="group/day grid flex-1 cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-t border-line py-3 @min-[19rem]:grid-cols-[auto_minmax(0,5fr)_minmax(0,9fr)]">
      <input
        type="radio"
        name="day"
        defaultChecked={picked}
        data-level={dayLevel(day)}
        className="size-[1.125rem] shrink-0 cursor-pointer appearance-none rounded-full border-2 border-control bg-surface checked:border-ink checked:bg-accent forced-colors:appearance-auto"
      />
      <span className="flex min-w-0 flex-col wrap-break-word">
        {/* Read out as one date, drawn as two lines. */}
        <span className="sr-only">{named}</span>
        <b
          aria-hidden="true"
          className="font-bold text-card leading-tight tracking-[-0.01em] group-hover/day:underline"
        >
          {named.slice(0, comma)}
        </b>
        <span aria-hidden="true" className="text-meta text-muted">
          {named.slice(comma + 2)}
        </span>{" "}
        {day.rainLevel ? null : <span className="text-meta">{rain}</span>}
      </span>
      <span className="col-start-2 flex min-w-0 flex-col gap-1 @min-[19rem]:col-start-3">
        {day.threats.map((threat) => (
          <LevelRow key={threat.code} words={t(`info.threat.${threat.code}`)} level={threat.level} />
        ))}
        {day.rainLevel ? <LevelRow words={rain} level={day.rainLevel} /> : null}
        {day.threats.length === 0 && !day.rainLevel ? (
          <span className="text-meta text-muted">{t("info.day.calm")}</span>
        ) : null}
      </span>
    </label>
  );
}

// The land in the colour of the day picked: the radios' levels, read by the stage's own rule.
const PICKED = [
  "transition-colors duration-300 motion-reduce:transition-none",
  "group-has-[[data-level='0']:checked]/stage:text-map-dot",
  "group-has-[[data-level='1']:checked]/stage:text-map-waspada",
  "group-has-[[data-level='2']:checked]/stage:text-map-siaga",
  "group-has-[[data-level='3']:checked]/stage:text-map-awas",
];

// A picture that takes longer than this is waited for in sight.
const LATE_MS = 400;

// True while a picture is late, and for good when it cannot be had. The parts drawn from it never say so themselves.
function useMissing(picture: string): boolean {
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    const image = new Image();
    const late = setTimeout(() => setMissing(true), LATE_MS);
    const settle = (gone: boolean) => () => {
      clearTimeout(late);
      setMissing(gone);
    };
    image.onload = settle(false);
    image.onerror = settle(true);
    image.src = picture;
    return () => {
      clearTimeout(late);
      image.onload = image.onerror = null;
    };
  }, [picture]);
  return missing;
}

// The regency's land in the room it keeps, where the country at rest stands in for it as long as it is missing.
function Land({ code, ratio, level }: { readonly code: string; readonly ratio: number; readonly level: Level }) {
  const missing = useMissing(landOf(code));
  return (
    <div className="relative">
      <RegencyMap code={code} ratio={ratio} level={level} className={cn("max-h-72 lg:max-h-[30rem]", PICKED)} />
      {missing ? <NationMap className="absolute! inset-x-0 top-1/2 -translate-y-1/2" /> : null}
    </div>
  );
}

// A regency's opening: its name, its highest level and what it is for, its land, the search to change place, and
// the three days docked on the navy.
export function OutlookStage({
  code,
  outlook,
  lost,
}: {
  readonly code: string;
  readonly outlook: OutlookView;
  // The word searched for from here that did not get through.
  readonly lost?: string;
}) {
  const t = useText();
  const levels = outlook.days.map(dayLevel);
  const top = Math.max(0, ...levels) as Level;
  const first = levels.indexOf(top);
  const threats = threatsOf(outlook).filter((threat) => threat.level === top);
  // Heavy rain alone can stand above every threat: then the rain is what the level is for.
  const highest =
    threats.length > 0 || top === 0
      ? threats.map((threat) => t(`info.threat.${threat.code}`))
      : [rainText(t, outlook.days[first] as Day)];
  return (
    <section
      aria-labelledby="info-place"
      className="navy group/stage lg:min-h-[min(calc(100dvh-7.375rem),52rem)] lg:content-stretch"
    >
      <div className="mx-auto grid max-w-[72rem] grid-cols-[minmax(0,1fr)] gap-x-12 pt-4 lg:min-h-[inherit] lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:grid-rows-[auto_1fr] lg:gap-y-4 lg:px-6 lg:pt-9 lg:pb-10">
        <div className="px-4 md:px-6 lg:col-start-2 lg:px-0">
          <InfoSearch query={lost ?? ""} refusal={lost === undefined ? null : "unreachable"} change />
        </div>
        <div className="flex min-w-0 flex-col gap-3 px-4 pt-5 pb-6 md:px-6 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:gap-5 lg:p-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1 md:justify-start">
            <h1
              id="info-place"
              tabIndex={-1}
              className={cn(
                "text-balance wrap-break-word",
                outlook.regencyName.length > 14 ? "text-display" : "text-headline",
              )}
            >
              {outlook.regencyName}
            </h1>
            <p className="text-card text-on-hero-muted lg:text-page">{outlook.provinceName}</p>
          </div>
          <div className="@container flex flex-1 flex-col">
            <div className="grid flex-1 items-center gap-x-5 gap-y-5 @min-[20rem]:grid-cols-[minmax(0,3fr)_minmax(0,7fr)] @min-[30rem]:grid-cols-1 @min-[30rem]:grid-rows-[auto_1fr]">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-on-hero-muted max-lg:text-meta lg:text-card">
                {/* A level beside a place's name reads as how it stands now: said whose level it is. */}
                <span>{t("watch.forecast.title")}</span>
                <LevelTag level={top} />
                <span>
                  {highest.length === 0
                    ? t("info.analysis.calm")
                    : t("info.analysis.threats", { threats: highest.join(", ") })}
                </span>
              </p>
              {outlook.mapRatio === null ? <NationMap /> : <Land code={code} ratio={outlook.mapRatio} level={top} />}
            </div>
          </div>
        </div>
        <div className="@container flex flex-col rounded-t-dock border-line bg-surface p-4 text-ink [--focus:var(--focus-page)] max-lg:border-t md:p-6 lg:col-start-2 lg:rounded-dock lg:border">
          <fieldset className="flex flex-1 flex-col">
            <legend className="pb-3 text-heading text-balance">
              <h2>{t("info.outlook.title", { regency: outlook.regencyName })}</h2>
            </legend>
            {outlook.days.map((day, index) => (
              <DayRow key={day.date} day={day} picked={index === first} />
            ))}
          </fieldset>
          <p className="flex gap-3 border-t border-line pt-3 text-meta text-muted">
            <Icon name="info" className="mt-0.5 size-5 shrink-0" />
            <span>
              {t("info.outlook.madeAt", { time: dateTimeText(t, { utc: outlook.madeAt, zone: "WIB" }) })}.{" "}
              {t("sigap.info.text")}
            </span>
          </p>
        </div>
      </div>
    </section>
  );
}

// What to do about each threat of the three days, the highest first.
export function OutlookAdvice({ outlook }: { readonly outlook: OutlookView }) {
  const t = useText();
  const threats = threatsOf(outlook);
  if (threats.length === 0) return null;
  return (
    <section aria-labelledby="info-advice" className="flex min-w-0 flex-col gap-6 lg:gap-8">
      <h2 id="info-advice" className={SECTION_TITLE}>
        {t("info.advice.title")}
      </h2>
      <ul className="flex flex-col gap-7 lg:gap-9">
        {threats.map((threat) => (
          <li key={threat.code} className="flex flex-col gap-2">
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-card font-semibold">
              <Icon name={THREAT_ICONS[threat.code] as IconName} className="size-6 shrink-0" />
              {t(`info.threat.${threat.code}`)}
              <LevelTag level={threat.level} />
            </span>
            <span className="max-w-[38ch] text-pretty text-heading font-medium">{t(`info.advice.${threat.code}`)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
