import { Icon, Notice, StepNumber } from "@centurisk97/platform/kit";
import { Link } from "react-router";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import type { Watch } from "../../../src/contract/publicFeed";
import type { Text } from "../../../src/copy/text";
import { dateTimeText, type Instant } from "../../../src/copy/time";
import { advicePoints, reachesFarther } from "../../../src/domain/volcano";
import { cn } from "../../lib/cn";
import { isLimit } from "../../lib/envelope";
import { limitText } from "../../lib/status";
import { useText } from "../../lib/text";
import { FeedModes } from "./FeedFilters";
import { LevelTag } from "./InfoScreen";
import { SavedNotice } from "./SavedNotice";

export type WatchLoad =
  | { readonly kind: "watch"; readonly watch: Watch }
  | { readonly kind: "unavailable"; readonly envelope: ErrorEnvelope | null };

// MAGMA's four levels, Normal to Awas, in the colours of the outlook's.
const VOLCANO_STYLE = [
  "bg-sunken text-ink",
  "bg-warn-tint text-ink",
  "bg-siaga text-on-siaga",
  "bg-signal text-on-signal",
];

// A page kept on the phone from before the codes holds the names themselves.
const threatName = (t: Text, code: string) => (t.has(`info.threat.${code}`) ? t(`info.threat.${code}`) : code);

function Forecast({ forecast }: { readonly forecast: Watch["forecast"] }) {
  const t = useText();
  return (
    <section aria-labelledby="watch-forecast" className="flex flex-col gap-3">
      <h2 id="watch-forecast" className="text-section font-bold">
        {t("watch.forecast.title")}
      </h2>
      {forecast === null ? (
        <Notice kind="info">
          <p>{t("watch.forecast.unavailable")}</p>
        </Notice>
      ) : (
        <>
          <p className="max-w-[65ch] text-meta text-muted">
            {t("watch.forecast.lead", { time: dateTimeText(t, { utc: forecast.madeAt, zone: "WIB" }) })}
          </p>
          {forecast.regencies.length === 0 ? (
            <p className="card-surface p-4">{t("watch.forecast.none")}</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {forecast.regencies.map((one) => (
                <li key={one.regencyCode} className="min-w-0">
                  <Link
                    to={`/info?regency=${one.regencyCode}`}
                    className="flex h-full flex-col gap-2 card-surface p-4 text-ink no-underline hover:border-primary"
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block font-bold">{one.regencyName}</span>
                        <span className="block text-meta text-muted">{one.provinceName}</span>
                      </span>
                      <LevelTag level={one.level} />
                    </span>
                    <span className="text-meta">{one.threats.map((code) => threatName(t, code)).join(", ")}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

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
    <details className="group basis-full">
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
    <section aria-labelledby="watch-volcanoes" className="flex flex-col gap-3">
      <h2 id="watch-volcanoes" className="text-section font-bold">
        {t("watch.volcano.title")}
      </h2>
      {volcanoes === null ? (
        <Notice kind="info">
          <p>{t("watch.volcano.unavailable")}</p>
        </Notice>
      ) : (
        <>
          <p className="text-meta text-muted">
            {t("watch.volcano.source", {
              source: volcanoes.source,
              time: dateTimeText(t, { utc: volcanoes.madeAt, zone: "WIB" }),
            })}
          </p>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {([1, 2, 3, 4] as const).map((level) => (
              <li key={level} className={cn("flex flex-col rounded-card p-3", VOLCANO_STYLE[level - 1])}>
                <span className="text-page font-extrabold tabular-nums">{volcanoes.counts[level - 1]}</span>
                <span className="text-meta font-semibold">{t(`watch.volcano.level.${level}`)}</span>
              </li>
            ))}
          </ul>
          {volcanoes.raised.length === 0 ? (
            <p className="card-surface p-4">{t("watch.volcano.none")}</p>
          ) : (
            <ul className="flex flex-col overflow-hidden card-surface">
              {volcanoes.raised.map((one) => (
                <li
                  key={one.name}
                  className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line p-4 first:border-t-0"
                >
                  <span className={cn("rounded-control px-2 text-meta font-semibold", VOLCANO_STYLE[one.level - 1])}>
                    {t(`watch.volcano.level.${one.level}`)}
                  </span>
                  <span className="min-w-0 flex-1 text-card font-bold">
                    {t("watch.volcano.name", { name: one.name })}
                  </span>
                  <div className="flex basis-full flex-col gap-1">
                    <p className="text-meta text-muted">{one.province}</p>
                    <p className="font-semibold">
                      {one.radiusKm === null
                        ? t("watch.volcano.noRadius")
                        : t("watch.volcano.radius", { km: one.radiusKm })}
                    </p>
                    {reachesFarther(one.radiusKm, one.advice) ? (
                      <p className="flex gap-2">
                        <Icon name="triangleAlert" className="mt-0.5 size-5 shrink-0 text-warn-icon" />
                        {t("watch.volcano.farther")}
                      </p>
                    ) : null}
                  </div>
                  {one.report === null ? null : (
                    <a
                      href={one.report}
                      target="_blank"
                      rel="noopener"
                      className="inline-flex items-center gap-1 text-meta font-semibold"
                    >
                      {t("watch.volcano.report")}
                      <Icon name="link" className="size-4" />
                    </a>
                  )}
                  {one.advice ? (
                    <Advice advice={one.advice} name={t("watch.volcano.name", { name: one.name })} />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

// The Alun-alun's Peringatan view: the regencies the outlook puts on watch, and the volcanoes at
// Siaga or Awas with how far to keep away.
export function WatchScreen({ load, savedAt }: { readonly load: WatchLoad; readonly savedAt: Instant }) {
  const t = useText();
  return (
    <div className="flex flex-col gap-8">
      <SavedNotice savedAt={savedAt} />
      <FeedModes mode="watch" />
      {load.kind === "unavailable" ? (
        <Notice kind={isLimit(load.envelope) ? "limit" : "error"}>
          <p>
            {isLimit(load.envelope) ? limitText(t, load.envelope as ErrorEnvelope, Date.now()) : t("watch.unavailable")}
          </p>
        </Notice>
      ) : (
        <>
          <Forecast forecast={load.watch.forecast} />
          <Volcanoes volcanoes={load.watch.volcanoes} />
        </>
      )}
    </div>
  );
}
