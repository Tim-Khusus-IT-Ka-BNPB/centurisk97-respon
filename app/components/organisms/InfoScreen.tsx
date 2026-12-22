import { Button, buttonStyles, CallRow, Icon, Notice, useHydrated } from "@centurisk97/platform/kit";
import { useState } from "react";
import { Link, useNavigation, useSubmit } from "react-router";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import type { OutlookView } from "../../../src/contract/outlook";
import type { Instant } from "../../../src/copy/time";
import { dateTimeText, weekdayText } from "../../../src/copy/time";
import { cn } from "../../lib/cn";
import { readPosition } from "../../lib/device";
import { limitText } from "../../lib/status";
import { useText } from "../../lib/text";
import { InfoSearch } from "./InfoSearch";
import { SavedNotice } from "./SavedNotice";
import { SigapSays } from "./Sigap";
import { WarningPanel } from "./WarningPanel";

export type Regency = {
  readonly code: string;
  readonly name: string;
  readonly provinceName: string;
  // The district or village of the searched name in it; null when the regency itself bears the name.
  readonly via: { readonly level: "district" | "village"; readonly name: string } | null;
};
type Day = OutlookView["days"][number];
type Level = Day["threats"][number]["level"];

export type InfoLoad =
  | { readonly kind: "start" | "short" | "unavailable" | "unreachable" | "none"; readonly query: string }
  | { readonly kind: "results"; readonly query: string; readonly regencies: readonly Regency[] }
  | { readonly kind: "limit"; readonly query: string; readonly envelope: ErrorEnvelope }
  | { readonly kind: "outlook"; readonly query: string; readonly outlook: OutlookView };

// The word always shows; the colour only repeats it.
const LEVEL_STYLE: Record<Level, string> = {
  0: "bg-sunken text-ink",
  1: "bg-warn-tint text-ink",
  2: "bg-siaga text-on-siaga",
  3: "bg-signal text-on-signal",
};

export function LevelTag({ level }: { readonly level: Level }) {
  const t = useText();
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-control px-2 text-meta font-semibold",
        LEVEL_STYLE[level],
      )}
    >
      {t(`info.level.${level}`)}
    </span>
  );
}

// A day's highest level, of its rain and its threats.
const dayLevel = (day: Day): Level =>
  Math.max(day.rainLevel ?? 0, ...day.threats.map((threat) => threat.level)) as Level;

const EDGE: Record<Level, string> = {
  0: "border-t-line",
  1: "border-t-warn-icon",
  2: "border-t-siaga",
  3: "border-t-signal",
};

// Analisis daerah (upstream K89): the three days at a glance, by the highest level among them, the
// threats at that level, and a few figures. Read from the outlook alone; nothing is recomputed.
export function analysisOf(outlook: OutlookView) {
  const top = Math.max(0, ...outlook.days.map(dayLevel)) as Level;
  const threats = [...new Set(outlook.days.flatMap((day) => day.threats.map((threat) => threat.code)))];
  const atTop = [
    ...new Set(
      outlook.days.flatMap((day) => day.threats.filter((threat) => threat.level === top).map((threat) => threat.code)),
    ),
  ];
  const rains = outlook.days.flatMap((day) => (day.rainMm === null ? [] : [day.rainMm]));
  return {
    top,
    atTop: top === 0 ? [] : atTop,
    threats: threats.length,
    alertDays: outlook.days.filter((day) => dayLevel(day) >= 1).length,
    peakRain: rains.length === 0 ? null : Math.max(...rains),
  };
}

function Analysis({ outlook }: { readonly outlook: OutlookView }) {
  const t = useText();
  const summary = analysisOf(outlook);
  return (
    <section aria-labelledby="info-analysis" className="flex flex-col gap-3">
      <h3 id="info-analysis" className="sr-only">
        {t("info.analysis.title")}
      </h3>
      <div className={cn("flex flex-col gap-1 rounded-card p-4 md:p-5", LEVEL_STYLE[summary.top])}>
        <p className="text-card font-extrabold">
          {t("info.analysis.status", { level: t(`info.level.${summary.top}`) })}
        </p>
        <p>
          {summary.atTop.length === 0
            ? t("info.analysis.calm")
            : t("info.analysis.threats", { threats: summary.atTop.map((code) => t(`info.threat.${code}`)).join(", ") })}
        </p>
      </div>
      {/* On a phone a third of the screen is too narrow for these words: a line each, its value at the end. */}
      <dl className="grid gap-3 sm:grid-cols-3">
        {(
          [
            ["threatCount", summary.threats.toLocaleString("id-ID")],
            ["alertDays", t("info.analysis.days", { count: summary.alertDays })],
            ["peakRain", summary.peakRain === null ? "-" : t("info.day.rain", { mm: summary.peakRain })],
          ] as const
        ).map(([key, value]) => (
          <div
            key={key}
            className="flex flex-wrap items-baseline justify-between gap-x-3 card-surface px-4 py-3 sm:flex-col sm:justify-start sm:gap-0.5"
          >
            <dt className="text-meta text-muted">{t(`info.analysis.${key}`)}</dt>
            <dd className="text-end font-extrabold tabular-nums sm:text-start">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function DayCard({ day }: { readonly day: Day }) {
  const t = useText();
  return (
    <li className={cn("flex flex-col gap-3 card-surface border-t-4 p-4", EDGE[dayLevel(day)])}>
      <h3 className="font-bold">{weekdayText(t, day.date)}</h3>
      <p className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2">
          <Icon name="droplets" className="size-5 text-muted" />
          {day.rainMm === null ? t("info.day.rainUnknown") : t("info.day.rain", { mm: day.rainMm })}
        </span>
        {day.rainLevel === null ? null : <LevelTag level={day.rainLevel} />}
      </p>
      {day.threats.length === 0 ? (
        <p className="text-meta text-muted">{t("info.day.calm")}</p>
      ) : (
        <ul aria-label={t("info.day.threats")} className="flex flex-col gap-2 border-t border-line pt-3">
          {day.threats.map((threat) => (
            <li key={threat.code} className="flex flex-wrap items-center justify-between gap-2">
              {t(`info.threat.${threat.code}`)}
              <LevelTag level={threat.level} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Calls({ contact }: { readonly contact: OutlookView["contact"] | null }) {
  const t = useText();
  return (
    <section aria-labelledby="info-call" className="flex flex-col gap-3">
      <h2 id="info-call" className="text-card font-bold">
        {t("info.call.title")}
      </h2>
      <CallRow number="112" label={t("emergency.call112")} first />
      <CallRow number="117" label={t("emergency.call117")} />
      {contact && contact.level !== "national" ? (
        <CallRow number={contact.phone} label={t("emergency.callBpbd", { name: contact.name })} />
      ) : null}
    </section>
  );
}

// Each threat of the three days once, at its highest level, highest first.
function threatsOf(outlook: OutlookView) {
  const byLevel = outlook.days.flatMap((day) => day.threats).sort((a, b) => b.level - a.level);
  return byLevel.filter((threat, index) => byLevel.findIndex((one) => one.code === threat.code) === index);
}

function Outlook({ outlook }: { readonly outlook: OutlookView }) {
  const t = useText();
  const threats = threatsOf(outlook);
  return (
    <>
      <section aria-labelledby="info-outlook" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 id="info-outlook" className="text-card font-bold">
              {t("info.outlook.title", { regency: outlook.regencyName })}
            </h2>
            <p className="text-meta text-muted">
              {t("info.outlook.area", { province: outlook.provinceName })}.{" "}
              {t("info.outlook.madeAt", { time: dateTimeText(t, { utc: outlook.madeAt, zone: "WIB" }) })}
            </p>
          </div>
          <Link to="/info" className={buttonStyles({ variant: "secondary", size: "min" })}>
            {t("info.outlook.change")}
          </Link>
        </div>
        <Analysis outlook={outlook} />
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {outlook.days.map((day) => (
            <DayCard key={day.date} day={day} />
          ))}
        </ul>
        {threats.length > 0 ? (
          <div className="flex flex-col gap-2">
            <h3 className="font-bold">{t("info.advice.title")}</h3>
            <ul className="flex flex-col divide-y divide-line card-surface px-4">
              {threats.map((threat) => (
                <li key={threat.code} className="flex flex-col gap-1 py-3">
                  <span className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                    {t(`info.threat.${threat.code}`)}
                    <LevelTag level={threat.level} />
                  </span>
                  <span>{t(`info.advice.${threat.code}`)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="text-meta text-muted">{t("info.note")}</p>
      </section>
      <Calls contact={outlook.contact} />
    </>
  );
}

function Results({ regencies, query }: { readonly regencies: readonly Regency[]; readonly query: string }) {
  const t = useText();
  if (regencies.length === 0) return <Notice kind="info">{t("info.search.none", { query })}</Notice>;
  return (
    <section aria-labelledby="info-results" className="flex flex-col gap-2">
      <h2 id="info-results" className="text-meta font-semibold text-muted">
        {t("info.search.results")}
      </h2>
      <ul className="flex flex-col gap-2">
        {regencies.map((regency) => (
          <li key={regency.code}>
            <Link
              to={`/info?regency=${regency.code}`}
              className="flex min-h-target items-center justify-between gap-3 rounded-control border border-line bg-surface px-4 py-2 text-ink no-underline hover:border-control"
            >
              <span className="flex min-w-0 flex-col">
                {t("info.search.regency", { name: regency.name, province: regency.provinceName })}
                {regency.via === null ? null : (
                  <span className="text-meta text-muted">
                    {t(`info.search.via.${regency.via.level}`, { name: regency.via.name })}
                  </span>
                )}
              </span>
              <Icon name="chevronRight" className="size-5 shrink-0 text-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// What reading the phone's place came to on the server: no place of the data, or place data unreadable.
export type Located = "none" | "unavailable";

type Reading = { readonly kind: "idle" | "reading" } | { readonly kind: "failed"; readonly reason: string };

// Reads the phone's place and opens its regency's three days; the reading goes in a post, never in
// the address. It needs script, so a page without it keeps the search alone.
function LocateRegency({ located }: { readonly located: Located | null }) {
  const t = useText();
  const hydrated = useHydrated();
  const submit = useSubmit();
  const sending = useNavigation().formData?.get("action") === "locate";
  const [reading, setReading] = useState<Reading>({ kind: "idle" });
  if (!hydrated) return null;
  const read = async () => {
    setReading({ kind: "reading" });
    const result = await readPosition();
    if (result.kind !== "read") {
      setReading({ kind: "failed", reason: result.kind });
      return;
    }
    setReading({ kind: "idle" });
    const { lat, lon, accuracy } = result.position;
    submit(
      { action: "locate", lat: String(lat), lon: String(lon), accuracy: String(accuracy) },
      { method: "post", action: "/info" },
    );
  };
  const failed = reading.kind === "failed" ? `card.placeSearch.${reading.reason}` : null;
  const told = failed ?? (located === null ? null : located === "none" ? "info.locate.none" : "info.unavailable");
  return (
    <div className="flex max-w-xl flex-col gap-2">
      {told === null ? null : <Notice kind="error">{t(told)}</Notice>}
      <Button
        type="button"
        variant="primary"
        size="main"
        className="self-start"
        onClick={read}
        busyLabel={reading.kind === "reading" || sending ? t("card.placeSearch.locating") : null}
      >
        <Icon name="locateFixed" />
        {reading.kind === "failed" && reading.reason === "denied"
          ? t("card.placeSearch.retry")
          : t("card.placeSearch.locate")}
      </Button>
      <p className="text-meta text-muted">{t("card.placeSearch.locateHint")}</p>
    </div>
  );
}

// A regency's three days, read on the server so it opens with no script (K87). Before a place is
// chosen, the search comes first, under the band's line that says what choosing gives.
export function InfoScreen({
  load,
  located = null,
  savedAt,
}: {
  readonly load: InfoLoad;
  readonly located?: Located | null;
  readonly savedAt: Instant;
}) {
  const t = useText();
  return (
    <>
      <SavedNotice savedAt={savedAt} />
      {load.kind === "outlook" ? null : <InfoSearch query={load.query} unreachable={load.kind === "unreachable"} />}
      {load.kind === "outlook" ? null : <LocateRegency located={located} />}
      {/* On a phone Sigap's word comes after the search, which the band's line leads straight into. */}
      <div className="md:hidden">
        <SigapSays scene="info" title={t("sigap.info.title")} text={t("sigap.info.text")} />
      </div>
      {load.kind === "limit" ? <Notice kind="limit">{limitText(t, load.envelope, Date.now())}</Notice> : null}
      {load.kind === "short" ? <Notice kind="info">{t("info.search.short")}</Notice> : null}
      {load.kind === "unavailable" ? <Notice kind="error">{t("info.unavailable")}</Notice> : null}
      {load.kind === "none" ? <Notice kind="info">{t("info.none")}</Notice> : null}
      {load.kind === "results" ? <Results regencies={load.regencies} query={load.query} /> : null}
      {load.kind === "outlook" ? <Outlook outlook={load.outlook} /> : <Calls contact={null} />}
      <WarningPanel />
    </>
  );
}
