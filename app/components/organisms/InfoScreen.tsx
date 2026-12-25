import { Button, Icon, useHydrated } from "@centurisk97/platform/kit";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigation, useSubmit } from "react-router";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import type { Nation, OutlookView } from "../../../src/contract/outlook";
import type { Instant } from "../../../src/copy/time";
import { cn } from "../../lib/cn";
import { readPosition } from "../../lib/device";
import { COLUMN, SECTION_TITLE } from "../../lib/look";
import { limitText } from "../../lib/status";
import { useText } from "../../lib/text";
import { OutlookAdvice, OutlookStage } from "./InfoOutlook";
import { InfoSearch, Said } from "./InfoSearch";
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
  | { readonly kind: "start" | "short" | "unreachable"; readonly query: string }
  // A regency with no outlook to show, and its BPBD to call all the same; null when that cannot be read either.
  | {
      readonly kind: "unavailable" | "none";
      readonly query: string;
      readonly contact: OutlookView["contact"] | null;
    }
  | { readonly kind: "results"; readonly query: string; readonly regencies: readonly Regency[] }
  | { readonly kind: "limit"; readonly query: string; readonly envelope: ErrorEnvelope }
  // Lost: the word searched for from here that did not get through.
  | { readonly kind: "outlook"; readonly code: string; readonly outlook: OutlookView; readonly lost?: string };

// Whom to call: beside what to prepare on a wide screen, or alone, a number beside the other. A regency with no number
// recorded says so by 117, so that nobody looks on for one.
function Calls({ contact, beside }: { readonly contact: OutlookView["contact"] | null; readonly beside: boolean }) {
  const t = useText();
  const national = ["112", "117"].map((number) => ({
    number,
    label: t(`card.sent.numbers.${number}`),
    note: number === "117" && contact?.level === "national" ? t("card.sent.contact.missing") : undefined,
  }));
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

// The regencies a search found, each a way to its three days: right under the search, where the eye is.
function Results({ regencies }: { readonly regencies: readonly Regency[] }) {
  const t = useText();
  return (
    <section aria-labelledby="info-results" className="flex flex-col gap-1">
      <h2 id="info-results" tabIndex={-1} className="text-card font-semibold">
        {t("info.search.results")}
      </h2>
      <ul className="border-t border-map-edge">
        {regencies.map((regency) => (
          <li key={regency.code} className="border-b border-map-edge">
            <Link
              to={`/info?regency=${regency.code}`}
              className="group/found flex min-h-target-main items-center justify-between gap-3 py-2.5 text-on-hero no-underline"
            >
              <span className="flex min-w-0 flex-col">
                <span className="font-semibold group-hover/found:underline">
                  {t("info.search.regency", { name: regency.name, province: regency.provinceName })}
                </span>
                {regency.via === null ? null : (
                  <span className="text-meta text-on-hero-muted">
                    {t(`info.search.via.${regency.via.level}`, { name: regency.via.name })}
                  </span>
                )}
              </span>
              <Icon name="chevronRight" className="size-5 shrink-0 text-on-hero-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// What sending the phone's place came to: no place of the data, place data unreadable, or no answer at all.
const LOCATED = { none: "info.locate.none", unavailable: "info.unavailable", lost: "info.search.unreachable" } as const;
export type Located = keyof typeof LOCATED;

type Reading = { readonly kind: "idle" | "reading" } | { readonly kind: "failed"; readonly reason: string };
const IDLE: Reading = { kind: "idle" };

// Reads the phone's place and opens its regency's three days; the reading goes in a post, never in the address.
function useLocate() {
  const submit = useSubmit();
  const here = useLocation();
  const { location: next, formData } = useNavigation();
  const sending = formData?.get("action") === "locate";
  const [reading, setReading] = useState<Reading>(IDLE);
  // A search sent or a page opened since is the later wish: what the phone reads after it goes nowhere.
  const { key } = next ?? here;
  const wish = useRef(key);
  useEffect(() => {
    wish.current = key;
    setReading(IDLE);
    return () => {
      wish.current = "";
    };
  }, [key]);
  const read = async () => {
    setReading({ kind: "reading" });
    const result = await readPosition();
    if (wish.current !== key) return;
    if (result.kind !== "read") {
      setReading({ kind: "failed", reason: result.kind });
      return;
    }
    setReading(IDLE);
    const { lat, lon, accuracy } = result.position;
    // To the page's own address, which keeps the search it shows.
    submit({ action: "locate", lat: String(lat), lon: String(lon), accuracy: String(accuracy) }, { method: "post" });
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
  if (load.kind === "limit")
    return <Said kind="limit">{limitText(t, load.envelope, Date.now(), "info.search.limit")}</Said>;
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
  const answered = located === null || busy ? null : LOCATED[located];
  const told = failed === null ? answered : `card.placeSearch.${failed}`;
  // From under a long list of places the notice is out of sight.
  useEffect(() => {
    if (told !== null) document.getElementById("info-located")?.scrollIntoView({ block: "nearest" });
  }, [told]);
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
            {told === null ? null : (
              <Said id="info-located" kind="error">
                {t(told)}
              </Said>
            )}
            <InfoSearch
              query={load.query}
              refusal={load.kind === "short" || load.kind === "unreachable" ? load.kind : null}
            >
              <Told load={load} />
              {found ? <Results regencies={load.regencies} /> : null}
            </InfoSearch>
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
  const contact = load.kind === "none" || load.kind === "unavailable" ? load.contact : (outlook?.contact ?? null);
  const warned = outlook?.days.some((day) => day.threats.length > 0) ?? false;
  // What a search or a choice brings by script, the page as first opened being the browser's own to read, is read out
  // from its name on, or from why there is none. The same page read again, as for another theme, leaves the reader be.
  const { key } = useLocation();
  const read = useRef({ key, load });
  useEffect(() => {
    const before = read.current;
    read.current = { key, load };
    if (before.key === key || before.load === load) return;
    const name = document.getElementById(load.kind === "outlook" ? "info-place" : "info-results");
    (document.getElementById("info-told") ?? name)?.focus();
  }, [key, load]);
  return (
    <div className="flex flex-col">
      <div className={cn(COLUMN, "py-3 empty:hidden")}>
        <SavedNotice savedAt={savedAt} />
      </div>
      {load.kind === "outlook" ? (
        // Another regency is another stage: no day picked and no word typed on the one before stays.
        <OutlookStage key={load.code} code={load.code} outlook={load.outlook} lost={load.lost} />
      ) : (
        <SearchStage load={load} located={located} nation={nation} />
      )}
      <div
        className={cn(
          COLUMN,
          "grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-10 py-9 lg:py-16",
          warned && "lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]",
        )}
      >
        {outlook === null ? null : <OutlookAdvice outlook={outlook} />}
        <div className="flex flex-col gap-4">
          <Calls contact={contact} beside={warned} />
          {outlook === null ? null : <p className="text-meta text-muted">{t("info.note")}</p>}
        </div>
      </div>
      <WarningPanel />
    </div>
  );
}
