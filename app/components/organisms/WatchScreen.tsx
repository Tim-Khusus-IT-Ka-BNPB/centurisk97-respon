import { buttonStyles, Icon, Notice, StepNumber } from "@centurisk97/platform/kit";
import { memo, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import type { Nation } from "../../../src/contract/outlook";
import type { Watch } from "../../../src/contract/publicFeed";
import type { Text } from "../../../src/copy/text";
import { dateTimeText, type Instant } from "../../../src/copy/time";
import { NATION } from "../../../src/domain/nationProjection";
import { advicePoints, reachesFarther } from "../../../src/domain/volcano";
import { cn } from "../../lib/cn";
import { isLimit } from "../../lib/envelope";
import { LEVEL_FILL, volcanoLevel } from "../../lib/levels";
import { limitText } from "../../lib/status";
import { useText } from "../../lib/text";
import { AtlasStage } from "./AtlasStage";
import { FeedModes } from "./FeedFilters";
import { LevelTag } from "./LevelTag";
import { NationLegend } from "./NationLegend";
import { NationMap } from "./NationMap";
import { SavedNotice } from "./SavedNotice";

export type WatchLoad =
  | { readonly kind: "watch"; readonly watch: Watch }
  | { readonly kind: "unavailable"; readonly envelope: ErrorEnvelope | null };

// A page kept on the phone from before the codes holds the names themselves.
const threatName = (t: Text, code: string) => (t.has(`info.threat.${code}`) ? t(`info.threat.${code}`) : code);

type Regency = NonNullable<Watch["forecast"]>["regencies"][number];

const inWib = (t: Text, utc: string) => `${dateTimeText(t, { utc, zone: "WIB" })} WIB`;

// How many regencies stand at a level, in the colour the map gives it: the words say it too.
function LevelCount({ level, count }: { readonly level: Regency["level"]; readonly count: number }) {
  const t = useText();
  return (
    <span className="flex min-w-0 items-baseline gap-2.5">
      <span aria-hidden="true" className={cn("size-3 shrink-0 rounded-full", LEVEL_FILL[level])} />
      <span className="text-page font-bold tracking-[-0.02em]">{count}</span>
      <span className="font-semibold">{t("map.regions", { level: `info.level.${level}` })}</span>
    </span>
  );
}

// A regency on watch, leading to its three days. Its province shows where its list is not of one province. There are
// near five hundred of them: their list draws them (watch-rows in app.css), so that each is little more than its words.
function RegencyRow({ one, province }: { readonly one: Regency; readonly province: boolean }) {
  const t = useText();
  return (
    <li>
      <Link to={`/info?regency=${one.regencyCode}`} data-code={one.regencyCode}>
        <p>
          <span>
            <b>{one.regencyName}</b>
            {province ? <i>{one.provinceName}</i> : null}
          </span>
          <span>{one.threats.map((code) => threatName(t, code)).join(", ")}</span>
        </p>
      </Link>
    </li>
  );
}

const ROWS = "watch-rows flex flex-col divide-y divide-line";
const SUMMARY =
  "flex cursor-pointer list-none items-center justify-between gap-3 rounded-chip [&::-webkit-details-marker]:hidden";

// The regencies at a lower level, closed until asked for: first their provinces, then the regencies of one.
function LevelGroup({ level, regencies }: { readonly level: 1 | 2; readonly regencies: readonly Regency[] }) {
  if (regencies.length === 0) return null;
  const provinces = [...new Set(regencies.map((one) => one.provinceName))].sort((a, b) => a.localeCompare(b, "id"));
  return (
    <details data-list={level} className="group/level border-t border-line">
      <summary className={cn(SUMMARY, "min-h-14 py-2 hover:text-primary")}>
        <LevelCount level={level} count={regencies.length} />
        <Icon name="chevronRight" className="size-5 shrink-0 rotate-90 text-muted group-open/level:-rotate-90" />
      </summary>
      <ul className="mb-4 rounded-card bg-shoal px-4 py-1">
        {provinces.map((name) => {
          const mine = regencies.filter((one) => one.provinceName === name);
          return (
            <li key={name} className="border-t border-line first:border-t-0">
              <details data-list={`${level} ${name}`} className="group/province">
                <summary className={cn(SUMMARY, "min-h-target py-2 hover:text-primary")}>
                  <span className="min-w-0 font-semibold">{name}</span>
                  <span className="flex shrink-0 items-center gap-2 text-meta tabular-nums">
                    {mine.length}
                    <Icon name="chevronRight" className="size-4 rotate-90 text-muted group-open/province:-rotate-90" />
                  </span>
                </summary>
                <ul className={cn(ROWS, "border-t border-line pb-2")}>
                  {mine.map((one) => (
                    <RegencyRow key={one.regencyCode} one={one} province={false} />
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

const listsIn = (section: HTMLElement) => [...section.querySelectorAll<HTMLDetailsElement>("[data-list]")];

// Which lists are open stays with their page in the browser's history, so Back brings them as they were left: opened
// again before the page goes to where it was. Only a change is written, for WebKit stops a gliding scroll there.
function useListsLeft() {
  const section = useRef<HTMLElement>(null);
  const { state } = useLocation();
  useLayoutEffect(() => {
    const box = section.current as HTMLElement;
    const left: readonly unknown[] = state?.open ?? [];
    for (const list of listsIn(box)) if (left.includes(list.dataset.list)) list.open = true;
    const keep = () => {
      const open = listsIn(box)
        .filter((list) => list.open)
        .map((list) => list.dataset.list);
      if (String(open) !== String(history.state?.usr?.open ?? []))
        history.replaceState({ ...history.state, usr: { ...history.state?.usr, open } }, "");
    };
    // Heard on its way down, for a list tells of itself alone. A row pressed is heard too: a jump within the page
    // since then has begun a new entry.
    const heard = ["toggle", "click"];
    for (const event of heard) box.addEventListener(event, keep, true);
    return () => {
      for (const event of heard) box.removeEventListener(event, keep, true);
    };
  }, [state]);
  return section;
}

// The regencies the outlook puts on watch: those at Awas open, the others by province. Pointing at one, or reaching
// it by key, tells which, for its place on the map. It stays as it is while that changes.
const Forecast = memo(function Forecast({
  forecast,
  dated,
  onPoint,
}: {
  readonly forecast: Watch["forecast"];
  // Whether the map beside it already says when the outlook was made.
  readonly dated: boolean;
  readonly onPoint: (code: string | null) => void;
}) {
  const t = useText();
  const point = ({ target }: { readonly target: EventTarget }) =>
    onPoint((target as Element).closest<HTMLElement>("[data-code]")?.dataset.code ?? null);
  const at = (level: Regency["level"]) => forecast?.regencies.filter((one) => one.level === level) ?? [];
  const highest = at(3);
  const section = useListsLeft();
  return (
    <section
      ref={section}
      aria-labelledby="watch-forecast"
      onPointerOver={point}
      onPointerLeave={() => onPoint(null)}
      onFocus={point}
      onBlur={() => onPoint(null)}
      className="flex flex-col gap-3"
    >
      <h2 id="watch-forecast" className="text-heading">
        {t("watch.forecast.title")}
      </h2>
      {forecast === null ? (
        <Notice kind="info">
          <p>{t("watch.forecast.unavailable")}</p>
        </Notice>
      ) : (
        <>
          <p className="max-w-[65ch] text-pretty text-meta text-muted">
            {dated ? t("sigap.info.text") : t("watch.forecast.lead", { time: inWib(t, forecast.madeAt) })}
          </p>
          {forecast.regencies.length === 0 ? <p className="py-2">{t("watch.forecast.none")}</p> : null}
          <div className="flex flex-col">
            {highest.length === 0 ? null : (
              <>
                <h3 className="border-t border-line py-3">
                  <LevelCount level={3} count={highest.length} />
                </h3>
                <ul className={cn(ROWS, "border-t border-line")}>
                  {highest.map((one) => (
                    <RegencyRow key={one.regencyCode} one={one} province />
                  ))}
                </ul>
              </>
            )}
            <LevelGroup level={2} regencies={at(2)} />
            <LevelGroup level={1} regencies={at(1)} />
          </div>
        </>
      )}
    </section>
  );
});

const DISTANCE = /(\d+(?:[.,]\d+)?\s?(?:km|kilometer|meter)\b)/i;

// PVMBG's words as they are, with each distance standing out. A line may end after a slash, which a browser does not
// do by itself: "pengunjung/wisatawan/pendaki" is wider than a small phone.
function Distances({ text }: { readonly text: string }) {
  const parts = text.replaceAll("/", "/\u200b").split(DISTANCE);
  return parts.map((part, at) =>
    at % 2 === 0 ? (
      part
    ) : (
      <strong key={parts.slice(0, at).join("")} className="font-bold whitespace-nowrap">
        {part}
      </strong>
    ),
  );
}

// PVMBG's full advice, closed until asked for: its own points, one sentence to a line. It is always Indonesian.
function Advice({ advice, name }: { readonly advice: string; readonly name: string }) {
  const t = useText();
  const points = advicePoints(advice);
  return (
    <details className="group">
      <summary
        aria-label={`${t("watch.volcano.advice")}, ${name}`}
        className="flex min-h-target w-fit cursor-pointer list-none items-center gap-1.5 rounded-control font-semibold text-primary hover:underline [&::-webkit-details-marker]:hidden"
      >
        {t("watch.volcano.advice")}
        <Icon name="chevronRight" className="size-4 rotate-90 group-open:-rotate-90" />
      </summary>
      <ol lang="id" className="flex max-w-[65ch] flex-col divide-y divide-line border-t border-line">
        {points.map((sentences, index) => (
          <li key={sentences.join(" ")} className="flex gap-3 py-4 last:pb-2">
            {points.length > 1 ? <StepNumber value={index + 1} /> : null}
            <div className="flex min-w-0 flex-col gap-2 pt-1.5 wrap-anywhere">
              {sentences.map((sentence) => (
                <p key={sentence}>
                  <Distances text={sentence} />
                </p>
              ))}
            </div>
          </li>
        ))}
      </ol>
    </details>
  );
}

function Volcanoes({ volcanoes }: { readonly volcanoes: Watch["volcanoes"] }) {
  const t = useText();
  return (
    <section aria-labelledby="watch-volcanoes" className="@container flex flex-col gap-3 border-t border-line pt-8">
      <h2 id="watch-volcanoes" className="scroll-mt-24 text-heading">
        {t("watch.volcano.title")}
      </h2>
      {volcanoes === null ? (
        <Notice kind="info">
          <p>{t("watch.volcano.unavailable")}</p>
        </Notice>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-2 @min-[21rem]:grid-cols-[repeat(4,minmax(max-content,1fr))]">
            {([1, 2, 3, 4] as const).map((level) => {
              const count = volcanoes.counts[level - 1];
              return (
                <li
                  key={level}
                  className={cn(
                    "flex flex-col rounded-control px-2.5 py-2",
                    // None at a level is no news: its tile keeps the level's colour for when there is one.
                    count === 0 ? "text-muted inset-ring inset-ring-line" : LEVEL_FILL[volcanoLevel(level)],
                  )}
                >
                  <span className="text-page font-extrabold">{count}</span>
                  <span className="text-meta font-semibold">{t(`watch.volcano.level.${level}`)}</span>
                </li>
              );
            })}
          </ul>
          <p className="text-meta text-muted">
            {t("watch.volcano.source", {
              source: volcanoes.source,
              time: inWib(t, volcanoes.madeAt),
            })}
          </p>
          {volcanoes.raised.length === 0 ? (
            <p className="py-2">{t("watch.volcano.none")}</p>
          ) : (
            <ul className="flex flex-col">
              {volcanoes.raised.map((one) => (
                <li key={one.name} className="flex flex-col gap-2 border-t border-line py-4">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <LevelTag level={volcanoLevel(one.level)} word={t(`watch.volcano.level.${one.level}`)} />
                    <h3 className="text-card font-bold">{t("watch.volcano.name", { name: one.name })}</h3>
                    <p className="text-meta text-muted">{one.province}</p>
                  </div>
                  <p className="font-semibold">
                    {one.radiusKm === null
                      ? t("watch.volcano.noRadius")
                      : t("watch.volcano.radius", { km: one.radiusKm })}
                  </p>
                  {reachesFarther(one.radiusKm, one.advice) ? (
                    <p className="flex gap-2 text-meta">
                      <Icon name="triangleAlert" className="mt-0.5 size-4 shrink-0 text-warn-icon" />
                      {t("watch.volcano.farther")}
                    </p>
                  ) : null}
                  <div className="-my-2 flex flex-col">
                    {one.advice ? (
                      <Advice advice={one.advice} name={t("watch.volcano.name", { name: one.name })} />
                    ) : null}
                    {one.report === null ? null : (
                      <a
                        href={one.report}
                        target="_blank"
                        rel="noopener"
                        className="flex min-h-target items-center gap-1.5 self-start rounded-control font-semibold text-primary no-underline hover:underline"
                      >
                        {t("watch.volcano.report")}
                        <Icon name="link" className="size-4" />
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

// The regency pointed at in the list, on the map: its spot in its level's colour, and its name toward the side
// with more room.
function PointedAt({ one }: { readonly one: Regency }) {
  if (!one.at) return null;
  const { x, y } = one.at;
  return (
    <div aria-hidden="true" className="absolute inset-x-0 top-0 aspect-[47/18]">
      <div
        className="absolute"
        // biome-ignore lint/style/noInlineStyles: where a regency is on the map is worked out from its place
        style={{ left: percent(x, NATION.width), top: percent(y, NATION.height) }}
      >
        <span
          className={cn("absolute size-4 -translate-1/2 rounded-full border-3 border-white", LEVEL_FILL[one.level])}
        />
        <span
          className={cn(
            "absolute -translate-y-1/2 rounded-chip bg-hero px-2 py-1 text-meta font-bold whitespace-nowrap text-white",
            x > NATION.width / 2 ? "right-3" : "left-3",
          )}
        >
          {one.regencyName}
        </span>
      </div>
    </div>
  );
}

// The Alun-alun's Peringatan view: the regencies the outlook puts on watch, beside the country's map they colour,
// and the volcanoes at Siaga or Awas with how far to keep away.
export function WatchScreen({
  load,
  nation = null,
  savedAt,
}: {
  readonly load: WatchLoad;
  readonly nation?: Nation | null;
  readonly savedAt: Instant;
}) {
  const t = useText();
  const [code, setCode] = useState<string | null>(null);
  const pointed =
    code !== null && load.kind === "watch"
      ? load.watch.forecast?.regencies.find((one) => one.regencyCode === code)
      : undefined;
  return (
    <AtlasStage
      title={t("feed.title")}
      lead={t("watch.lead")}
      map={
        <div className="flex flex-col gap-3 pb-9 lg:flex-1 lg:justify-between lg:pt-4 lg:pb-12">
          {nation === null ? null : (
            <div className="@container px-4 md:px-6 lg:ps-[max(1.5rem,calc(50cqw-34.5rem))]">
              <NationLegend nation={nation} />
            </div>
          )}
          <NationMap nation={nation} className="mx-2 lg:mx-6 lg:my-auto">
            {pointed === undefined ? null : <PointedAt one={pointed} />}
          </NationMap>
        </div>
      }
    >
      <SavedNotice savedAt={savedAt} />
      <FeedModes mode="watch" />
      {load.kind === "unavailable" ? null : (
        <>
          {/* Over both lists: its first half is about the regencies, its second about the volcanoes. */}
          <p className="max-w-[65ch] pt-1 text-pretty">{t("sigap.watch.text")}</p>
          {/* The volcanoes come after every regency at Awas, a long way down on a bad day. */}
          <a
            href="#watch-volcanoes"
            className={buttonStyles({ variant: "link", size: "min", className: "-my-2 -ms-2 self-start" })}
          >
            <Icon name="mountain" className="size-4" />
            {t("watch.volcano.title")}
          </a>
        </>
      )}
      {load.kind === "unavailable" ? (
        <Notice kind={isLimit(load.envelope) ? "limit" : "error"}>
          <p role={isLimit(load.envelope) ? "alert" : undefined}>
            {isLimit(load.envelope) ? limitText(t, load.envelope as ErrorEnvelope, Date.now()) : t("watch.unavailable")}
          </p>
        </Notice>
      ) : (
        <div className="flex flex-col gap-8 pt-2">
          <Forecast forecast={load.watch.forecast} dated={nation !== null} onPoint={setCode} />
          <Volcanoes volcanoes={load.watch.volcanoes} />
        </div>
      )}
    </AtlasStage>
  );
}
