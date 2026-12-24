import { Button, Icon, Notice, useHydrated } from "@centurisk97/platform/kit";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { Link, useNavigation, useSubmit } from "react-router";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import type { Nation, OutlookView } from "../../../src/contract/outlook";
import type { Instant } from "../../../src/copy/time";
import { cn } from "../../lib/cn";
import { readPosition } from "../../lib/device";
import { SECTION_TITLE } from "../../lib/look";
import { limitText } from "../../lib/status";
import { useText } from "../../lib/text";
import { OutlookAdvice, OutlookStage } from "./InfoOutlook";
import { InfoSearch } from "./InfoSearch";
import { NationLegend } from "./NationLegend";
import { NationMap } from "./NationMap";
import { NumberLines } from "./NumberLines";
import { SavedNotice } from "./SavedNotice";
import { SigapAvatar } from "./SigapAvatar";
import { WarningPanel } from "./WarningPanel";

export type Regency = {
  readonly code: string;
  readonly name: string;
  readonly provinceName: string;
  // The district or village of the searched name in it; null when the regency itself bears the name.
  readonly via: { readonly level: "district" | "village"; readonly name: string } | null;
};

export type InfoLoad =
  | { readonly kind: "start" | "short" | "unavailable" | "unreachable" | "none"; readonly query: string }
  | { readonly kind: "results"; readonly query: string; readonly regencies: readonly Regency[] }
  | { readonly kind: "limit"; readonly query: string; readonly envelope: ErrorEnvelope }
  | { readonly kind: "outlook"; readonly code: string; readonly outlook: OutlookView };

// The site's own column, on a page whose map reaches the screen's edges.
const COLUMN = "mx-auto w-full max-w-[72rem] px-4 md:px-6";

// Whom to call: beside what to prepare on a wide screen, or alone, a number beside the other.
function Calls({ contact, beside }: { readonly contact: OutlookView["contact"] | null; readonly beside: boolean }) {
  const t = useText();
  const national = ["112", "117"].map((number) => ({ number, label: t(`card.sent.numbers.${number}`) }));
  const own =
    contact === null || contact.level === "national"
      ? []
      : [{ number: contact.phone, label: t("emergency.callBpbd", { name: contact.name }) }];
  return (
    <section aria-labelledby="info-call" className="flex flex-col gap-4 lg:gap-5">
      <h2 id="info-call" className={SECTION_TITLE}>
        {t("info.call.title")}
      </h2>
      <NumberLines size="small" rows={[...national, ...own]} className={cn(!beside && "md:grid-cols-2")} />
    </section>
  );
}

// The regencies a search found, each a way to its three days.
function Results({ regencies }: { readonly regencies: readonly Regency[] }) {
  const t = useText();
  return (
    <section aria-labelledby="info-results" className={cn(COLUMN, "flex flex-col gap-3 pt-6 lg:pt-10")}>
      <h2 id="info-results" tabIndex={-1} className={SECTION_TITLE}>
        {t("info.search.results")}
      </h2>
      <ul className="grid gap-x-10 md:grid-cols-2 lg:grid-cols-3">
        {regencies.map((regency) => (
          <li key={regency.code} className="border-b border-line">
            <Link
              to={`/info?regency=${regency.code}`}
              className="group/found flex h-full min-h-target-main items-center justify-between gap-3 py-2.5 text-ink no-underline"
            >
              <span className="flex min-w-0 flex-col">
                <span className="font-semibold group-hover/found:underline">
                  {t("info.search.regency", { name: regency.name, province: regency.provinceName })}
                </span>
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

// A notice on the navy, in the page's own ink: it would take the stage's white.
function Said(props: ComponentProps<typeof Notice>) {
  return (
    <div className="text-ink">
      <Notice {...props} />
    </div>
  );
}

// Reads the phone's place and opens its regency's three days; the reading goes in a post, never in the address.
function useLocate() {
  const submit = useSubmit();
  const sending = useNavigation().formData?.get("action") === "locate";
  const [reading, setReading] = useState<Reading>({ kind: "idle" });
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
  return {
    read,
    busy: reading.kind === "reading" || sending,
    failed: reading.kind === "failed" ? reading.reason : null,
  };
}

// What the search came to, when it is not a list of places.
function Told({ load }: { readonly load: Exclude<InfoLoad, { readonly kind: "outlook" }> }) {
  const t = useText();
  if (load.kind === "limit") return <Said kind="limit">{limitText(t, load.envelope, Date.now())}</Said>;
  if (load.kind === "short") return <Said kind="info">{t("info.search.short")}</Said>;
  if (load.kind === "unavailable") return <Said kind="error">{t("info.unavailable")}</Said>;
  if (load.kind === "none") return <Said kind="info">{t("info.none")}</Said>;
  if (load.kind === "results" && load.regencies.length === 0)
    return <Said kind="info">{t("info.search.none", { query: load.query })}</Said>;
  return null;
}

// Before a place is chosen: the search first, and the country's three days beside it on a wide screen, under it
// on a phone, where a list of places found comes before the map.
function SearchStage({
  load,
  located,
  nation,
}: {
  readonly load: Exclude<InfoLoad, { readonly kind: "outlook" }>;
  readonly located: Located | null;
  readonly nation: Nation | null;
}) {
  const t = useText();
  // Reading the place needs script, so a page without it keeps the search alone.
  const hydrated = useHydrated();
  const { read, busy, failed } = useLocate();
  const untold = located === null ? null : located === "none" ? "info.locate.none" : "info.unavailable";
  const told = failed === null ? untold : `card.placeSearch.${failed}`;
  const found = load.kind === "results" && load.regencies.length > 0;
  return (
    <section className="navy overflow-x-clip">
      <div className="@container">
        <div className="mx-auto grid max-w-[72rem] grid-cols-[minmax(0,1fr)] items-start gap-x-10 gap-y-8 px-4 pt-5 pb-7 md:px-6 md:pt-9 md:pb-10 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <h1 className="text-display text-balance">{t("info.title")}</h1>
              <p className="text-pretty text-on-hero-muted md:text-card">{t("home.door.info.note")}</p>
            </div>
            {/* Above the search, which its words send the reader to. */}
            {told === null ? null : <Said kind="error">{t(told)}</Said>}
            <InfoSearch query={load.query} unreachable={load.kind === "unreachable"} />
            <Told load={load} />
            {/* Its room is kept until the script brings it, so that nothing under it moves. */}
            <div className="min-h-target-main noscript:hidden">
              {hydrated ? (
                <Button
                  type="button"
                  variant="onHero"
                  onClick={read}
                  busyLabel={busy ? t("card.placeSearch.locating") : null}
                >
                  <Icon name="locateFixed" />
                  {t(failed === "denied" ? "card.placeSearch.retry" : "card.placeSearch.locate")}
                </Button>
              ) : null}
            </div>
            <p className="flex items-center gap-3 text-meta text-on-hero-muted">
              <SigapAvatar className="size-11 ring-0" />
              <span className="min-w-0">{t("sigap.info.text")}</span>
            </p>
          </div>
          {/* Its sea runs on to the screen's edge. */}
          <NationMap
            nation={nation}
            className={cn("max-lg:-mx-2 lg:-mr-[max(0.5rem,calc(50cqw-35.5rem))]", found && "max-lg:hidden")}
          >
            {nation === null ? null : <NationLegend nation={nation} className="mt-5 max-lg:px-2" />}
          </NationMap>
        </div>
      </div>
    </section>
  );
}

// A regency's three days, read on the server so it opens with no script (K87); before a place is chosen, the
// search. A page from the phone's own copy says so above all.
export function InfoScreen({
  load,
  located = null,
  nation = null,
  savedAt,
}: {
  readonly load: InfoLoad;
  readonly located?: Located | null;
  // The country's three days, for the map beside the search.
  readonly nation?: Nation | null;
  readonly savedAt: Instant;
}) {
  const t = useText();
  const outlook = load.kind === "outlook" ? load.outlook : null;
  const warned = outlook?.days.some((day) => day.threats.length > 0) ?? false;
  // What a search or a choice brings by script, the page as first opened being the browser's own to read, is read out
  // from its name on.
  const read = useRef(load);
  useEffect(() => {
    if (read.current === load) return;
    read.current = load;
    document.getElementById(load.kind === "outlook" ? "info-place" : "info-results")?.focus();
  }, [load]);
  return (
    <div className="flex flex-col">
      <div className={cn(COLUMN, "py-3 empty:hidden")}>
        <SavedNotice savedAt={savedAt} />
      </div>
      {load.kind === "outlook" ? (
        <OutlookStage code={load.code} outlook={load.outlook} />
      ) : (
        <SearchStage load={load} located={located} nation={nation} />
      )}
      {load.kind === "results" && load.regencies.length > 0 ? <Results regencies={load.regencies} /> : null}
      <div
        className={cn(
          COLUMN,
          "grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-10 py-9 lg:py-16",
          warned && "lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]",
        )}
      >
        {outlook === null ? null : <OutlookAdvice outlook={outlook} />}
        <div className="flex flex-col gap-4">
          <Calls contact={outlook?.contact ?? null} beside={warned} />
          {outlook === null ? null : <p className="text-meta text-muted">{t("info.note")}</p>}
        </div>
      </div>
      <WarningPanel />
    </div>
  );
}
