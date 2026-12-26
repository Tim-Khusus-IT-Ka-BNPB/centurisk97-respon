import { Button, Icon, Notice } from "@centurisk97/platform/kit";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { Nation } from "../../../src/contract/outlook";
import type { Newest } from "../../../src/contract/publicFeed";
import { hazardKey } from "../../../src/copy/hazardKey";
import type { Text } from "../../../src/copy/text";
import { localShortDate, shortDate } from "../../../src/copy/time";
import { onNation } from "../../../src/domain/nationProjection";
import { useAway } from "../../lib/away";
import { cn } from "../../lib/cn";
import { hazardIcon } from "../../lib/hazardIcons";
import { HAZARD_SIGNS, hasSign, type SignedHazard } from "../../lib/hazardSigns";
import { callNowRows } from "../../lib/numbers";
import { SiteLink } from "../../lib/siteLink";
import { useText } from "../../lib/text";
import { HazardPictogram } from "./HazardSign";
import { NationMap, Placed } from "./NationMap";
import { RegencyMap } from "./RegencyMap";

// A service's name as the way to it. Its id is the one the tour points at.
function Door({
  to,
  door,
  title,
  look,
  whole = false,
}: {
  readonly to: string;
  readonly door: string;
  readonly title: string;
  readonly look: string;
  // The whole tile around it leads there too.
  readonly whole?: boolean;
}) {
  const t = useText();
  return (
    <h3 className={look}>
      <SiteLink
        href={to}
        aria-labelledby={`door-${door}`}
        className={cn(
          "group inline-flex min-h-target-min max-w-full items-center gap-2 no-underline underline-offset-[0.2em] hover:underline",
          whole && "after:absolute after:inset-0 after:rounded-dock",
        )}
      >
        <span id={`door-${door}`} className="min-w-0 wrap-anywhere">
          {t(title)}
        </span>
        <Icon
          name="chevronRight"
          className="size-[0.85em] shrink-0 transition-transform duration-150 group-hover:translate-x-1 motion-reduce:transition-none"
        />
      </SiteLink>
    </h3>
  );
}

// A piece of the map with its service's name on it.
function Tile({
  to,
  door,
  title,
  note,
  children,
}: {
  readonly to: string;
  readonly door: string;
  readonly title: string;
  readonly note: string;
  readonly children?: ReactNode;
}) {
  const t = useText();
  return (
    <article className="navy relative isolate flex min-h-64 flex-col overflow-hidden rounded-dock p-5 md:min-h-[27rem] lg:min-h-[32rem] lg:p-8">
      <Door
        to={to}
        door={door}
        title={title}
        whole
        look="text-[max(1rem,min(8.5vw,clamp(1.75rem,1.3rem+1.4vw,2.5rem)))] leading-tight font-semibold tracking-[-0.034em]"
      />
      <p className="mt-1 max-w-[34ch] text-pretty text-map-text lg:text-card">{t(note)}</p>
      {children}
    </article>
  );
}

const LEVEL_WORD = { 2: "text-map-siaga", 3: "text-map-awas-ink" } as const;

// The place search of Info daerah, and a regency at Siaga or Awas on its own land; with none, the country at rest. The
// form is the browser's own, a whole page load: this page is kept on the phone, and with no signal the router would ask
// the server for the way and die there, where the service worker still has an answer. A word too short, or one asked
// for with no signal, is told about under its field and stays in it.
function InfoTile({ regency }: { readonly regency?: Nation["also"] }) {
  const t = useText();
  const [away, leave] = useAway();
  // Put right while the page is on its way, the word is asked for anew.
  const [corrected, setCorrected] = useState(false);
  // One for each press, so that each is answered.
  const [refused, setRefused] = useState<{ readonly why: "short" | "unreachable" } | null>(null);
  const told = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (refused !== null) told.current?.scrollIntoView({ block: "nearest" });
  }, [refused]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    const field = event.currentTarget.elements.namedItem("q") as HTMLInputElement;
    const why = field.value.trim().length < 3 ? "short" : navigator.onLine ? null : "unreachable";
    setRefused(why === null ? null : { why });
    setCorrected(false);
    if (why === null) return leave();
    event.preventDefault();
    if (why === "short") field.focus();
  };
  return (
    <Tile to="/info" door="info" title="home.door.info" note="home.door.info.note">
      <form
        method="get"
        action="/info"
        onSubmit={submit}
        className="relative z-1 mt-4 flex w-full max-w-md flex-col gap-1.5"
      >
        <label htmlFor="home-q" className="text-meta text-map-text">
          {t("info.search.label")}
        </label>
        <span className="flex items-center gap-1.5 rounded-control border border-control bg-surface p-1.25 text-ink [--focus:var(--focus-page)] has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-on-hero">
          <Icon name="search" className="ms-2.5 size-5 shrink-0 text-muted" />
          <input
            id="home-q"
            name="q"
            type="search"
            aria-describedby={refused === null ? undefined : "home-q-told"}
            onChange={(event) => {
              setCorrected(true);
              if (refused?.why === "short" && event.target.value.trim().length >= 3) setRefused(null);
            }}
            maxLength={60}
            className="min-h-target-min w-full min-w-0 flex-1 rounded-md bg-transparent px-1.5 outline-none"
          />
          <Button variant="primary" className="shrink-0" busyLabel={away && !corrected ? t("common.loading") : null}>
            {t("info.search.submit")}
          </Button>
        </span>
        {refused === null ? null : (
          <div ref={told} id="home-q-told" role="alert" className="scroll-mb-4 text-ink">
            <Notice kind={refused.why === "short" ? "info" : "danger"}>{t(`info.search.${refused.why}`)}</Notice>
          </div>
        )}
      </form>
      {regency === undefined ? (
        <NationMap className="mt-6 lg:absolute lg:start-[8%] lg:-bottom-6 lg:-z-1 lg:mt-0 lg:w-[120%]" />
      ) : (
        <>
          {/* Its land leads there as its name does, over the door's cover; read out and reached by keyboard once. */}
          <SiteLink
            href={`/info?regency=${regency.code}`}
            aria-hidden="true"
            tabIndex={-1}
            className="relative mt-6 h-60 lg:absolute lg:start-[36%] lg:-end-6 lg:top-[15rem] lg:-bottom-14 lg:mt-0 lg:h-auto"
          >
            <RegencyMap
              code={regency.code}
              ratio={regency.ratio}
              level={regency.level}
              className="size-full [&>use:last-child]:stroke-[4px]"
            />
          </SiteLink>
          <SiteLink
            href={`/info?regency=${regency.code}`}
            className="relative z-1 mt-auto flex min-h-target-min flex-col justify-end self-start pt-3 text-meta leading-snug text-map-text no-underline underline-offset-4 hover:underline"
          >
            <b className="text-card text-white">{regency.name}</b>{" "}
            <span>
              <b className={LEVEL_WORD[regency.level]}>{t(`info.level.${regency.level}`)}</b>,{" "}
              {regency.threats.map((code) => t(`info.threat.${code}`)).join(", ")}
            </span>
          </SiteLink>
        </>
      )}
    </Tile>
  );
}

const STANDING = { in_handling: "circleDot", closed: "circleCheck" } as const;

// The day it happened: an old event told as one of the newest is not taken for one of today. "Over 30 days ago" is a
// sentence of its own.
const eventDay = (t: Text, time: NonNullable<Newest["entries"][number]["eventTime"]>) =>
  time.kind === "olderThan30Days"
    ? t("value.eventTime.olderThan30Days")
    : t("feed.event", { when: localShortDate(t, time.localDate) });

// What is happening: the newest events, each a spot on the country and named under it; with none, the country alone.
// Each name leads to its own event, over the door's cover, which leads to all of them from the rest of the tile.
function FeedTile({ newest }: { readonly newest: Newest["entries"] }) {
  const t = useText();
  return (
    <Tile to="/feed" door="feed" title="nav.feed" note="feed.lead">
      <NationMap className={cn("-mx-3 mt-6 -z-1 lg:-mx-6", newest.length === 0 && "my-auto lg:my-auto")}>
        <div aria-hidden="true" className="absolute inset-0">
          {newest.map(({ id, centre }) =>
            centre === null ? null : (
              <Placed
                key={id}
                at={onNation(centre.lon, centre.lat)}
                className="size-3.5 -translate-1/2 rounded-full border-2 border-white bg-map-here"
              />
            ),
          )}
        </div>
      </NationMap>
      {newest.length === 0 ? null : (
        <ul className="mt-auto flex flex-col pt-5">
          {newest.map(({ id, hazardType, status, place, eventTime, sentAt }) => (
            <li key={id} className="group/event border-t border-map-edge">
              <SiteLink
                href={`/feed/${id}`}
                className="group relative z-1 flex items-center gap-3.5 py-3 text-on-hero no-underline group-last/event:pb-0"
              >
                <span
                  aria-hidden="true"
                  className="flex size-12 shrink-0 items-center justify-center rounded-control border-[1.5px] border-current [--plate:var(--hero)]"
                >
                  {hasSign(hazardType) ? (
                    <HazardPictogram hazard={hazardType} className="size-8" />
                  ) : (
                    <Icon name={hazardIcon(hazardType)} className="size-7" />
                  )}
                </span>
                <span className="flex min-w-0 flex-col text-meta leading-snug text-map-text wrap-anywhere">
                  <b className="text-body leading-snug text-white underline-offset-4 group-hover:underline">
                    {t(hazardKey(hazardType))}
                  </b>{" "}
                  <span>
                    {place.villageName}, {place.regencyName}
                  </span>{" "}
                  <span>{eventTime ? eventDay(t, eventTime) : t("feed.sent", { when: shortDate(t, sentAt) })}</span>{" "}
                  <span className="flex items-center gap-1.5">
                    <Icon name={STANDING[status]} className="size-4 shrink-0" />
                    {t(`feed.status.${status}`)}
                  </span>
                </span>
              </SiteLink>
            </li>
          ))}
        </ul>
      )}
    </Tile>
  );
}

// The numbers to ring, large enough to read from the other end of the arm: each a call, 112 alone in red.
function Numbers() {
  const t = useText();
  const rows = [...callNowRows(), { number: "117" as const, label: "about.emergency.117Label" }];
  return (
    <div className="flex flex-col gap-3 pt-6 lg:gap-5 lg:pt-10">
      <Door to="/numbers" door="numbers" title="home.door.numbers" look="text-heading" />
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-x-6 md:grid-cols-[repeat(auto-fit,minmax(min(100%,12.5rem),1fr))] lg:grid-cols-[repeat(auto-fit,minmax(min(100%,7.5rem),1fr))]">
        {rows.map(({ number, label }) => (
          <li key={number} className="border-t border-line">
            <a
              href={`tel:${number}`}
              className="group flex h-full min-h-24 flex-col justify-start py-4 text-ink no-underline"
            >
              <b
                className={cn(
                  "text-[2.625rem] leading-[1.05] font-semibold tracking-[-0.03em] decoration-3 underline-offset-6 group-hover:underline lg:text-[3.375rem]",
                  number === "112" && "text-signal-ink",
                )}
              >
                {number}
              </b>{" "}
              <span className="text-meta text-muted">{t(label)}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

const SIGNS = Object.keys(HAZARD_SIGNS) as SignedHazard[];

// The hazards the advice is for, as signs: decoration beside its name, which a press on them goes through to.
function Signs() {
  return (
    <div aria-hidden="true" className="pointer-events-none grid max-w-md grid-cols-5 gap-2 lg:gap-2.5">
      {SIGNS.map((hazard) => (
        <span
          key={hazard}
          className="relative flex aspect-square items-center justify-center rounded-card bg-hero text-on-hero [--plate:var(--hero)] before:absolute before:inset-0.75 before:rounded-[calc(var(--radius-card)-3px)] before:border-[1.5px] before:border-current"
        >
          <HazardPictogram hazard={hazard} className="size-3/5" />
        </span>
      ))}
    </div>
  );
}

// The rest of what the service offers: two pieces of the map, the numbers, and the advice for before a disaster.
export function HomeServices({
  regency,
  newest,
}: {
  readonly regency?: Nation["also"];
  readonly newest: Newest["entries"];
}) {
  const t = useText();
  return (
    <section aria-labelledby="home-more" className="flex flex-col gap-6 lg:gap-9">
      <h2 id="home-more" className="text-display text-balance">
        {t("home.more")}
      </h2>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-4">
        <InfoTile regency={regency} />
        <FeedTile newest={newest} />
      </div>
      <Numbers />
      <div className="bleed mt-8 bg-shoal pt-12 pb-12 lg:mt-14 lg:pt-16 lg:pb-16">
        {/* As wide as the page's column, not as the band: beside it nothing is pressed. */}
        <div className="relative grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-7 min-[44rem]:grid-cols-[minmax(0,1fr)_min(26rem,45%)] min-[44rem]:items-center">
          <div className="flex flex-col gap-1">
            <Door
              to="/prepare"
              door="education"
              title="home.door.education"
              whole
              // The display size, less where a zoomed page has no room for its longest word beside the arrow.
              look="text-[min(var(--text-display),11vw)] leading-[1.06] font-semibold tracking-[-0.037em]"
            />
            <p className="text-muted lg:text-card">{t("home.door.education.note")}</p>
          </div>
          <Signs />
        </div>
      </div>
    </section>
  );
}
