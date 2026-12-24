import { Button, Icon } from "@centurisk97/platform/kit";
import type { ReactNode } from "react";
import { Form } from "react-router";
import { cn } from "../../lib/cn";
import type { NamedRegency } from "../../lib/maps.server";
import { callNowRows } from "../../lib/numbers";
import { SiteLink } from "../../lib/siteLink";
import { useText } from "../../lib/text";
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
    <article className="navy relative isolate flex min-h-[25rem] flex-col overflow-hidden rounded-dock p-5 lg:min-h-[30rem] lg:p-8">
      <Door
        to={to}
        door={door}
        title={title}
        whole
        look="text-[min(8.5vw,clamp(1.75rem,1.3rem+1.4vw,2.5rem))] leading-tight font-semibold tracking-[-0.034em]"
      />
      <p className="mt-1 max-w-[34ch] text-pretty text-map-text lg:text-card">{t(note)}</p>
      {children}
    </article>
  );
}

const LEVEL_WORD = { 2: "text-map-siaga", 3: "text-map-awas-ink" } as const;

// The place search of Info daerah, a plain form, and the first regency the forecast names on its own land.
function InfoTile({ regency }: { readonly regency: NamedRegency | null }) {
  const t = useText();
  return (
    <Tile to="/info" door="info" title="home.door.info" note="home.door.info.note">
      <Form method="get" action="/info" className="relative z-1 mt-4 flex w-full max-w-md flex-col gap-1.5">
        <label htmlFor="home-q" className="text-meta text-map-text">
          {t("info.search.label")}
        </label>
        <span className="flex items-center gap-1.5 rounded-control bg-surface p-1.5 text-ink [--focus:var(--focus-page)] has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-on-hero">
          <Icon name="search" className="ms-2.5 size-5 shrink-0 text-muted" />
          <input
            id="home-q"
            name="q"
            type="search"
            minLength={3}
            maxLength={60}
            className="min-h-target-min w-full min-w-0 flex-1 rounded-md bg-transparent px-1.5 outline-none"
          />
          <Button variant="primary" className="shrink-0">
            {t("info.search.submit")}
          </Button>
        </span>
      </Form>
      {regency === null ? null : (
        <>
          <div className="absolute inset-x-6 top-[13.5rem] bottom-6 -z-1 lg:start-[34%] lg:end-8 lg:top-[13rem] lg:bottom-8">
            <RegencyMap code={regency.code} ratio={regency.ratio} level={regency.level} className="size-full" />
          </div>
          <SiteLink
            href={`/info?regency=${regency.code}`}
            className="relative z-1 mt-auto flex min-h-target-min flex-col justify-end self-start pt-52 text-meta leading-snug text-map-text no-underline underline-offset-4 hover:underline lg:pt-0"
          >
            <b className="text-card text-white">{regency.name}</b>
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

// Jakarta's villages, the land the report's way ends on (HomeFlow): the feed's own events need its own page.
function FeedTile() {
  return (
    <Tile to="/feed" door="feed" title="nav.feed" note="feed.lead">
      <svg
        aria-hidden="true"
        viewBox="430 60 250 220"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 -z-1 size-full fill-none mask-[linear-gradient(transparent_20%,black_55%)]"
      >
        <use href="/map/route.svg#city" width="1000" height="871" className="fill-map-land" />
        <use href="/map/route.svg#city-lines" width="1000" height="871" className="stroke-map-edge" />
      </svg>
    </Tile>
  );
}

// The numbers to ring, large enough to read from the other end of the arm: each a call, 112 alone in red.
function Numbers() {
  const t = useText();
  const rows = [...callNowRows(), { number: "117" as const, label: "emergency.call117" }];
  return (
    <div className="flex flex-col gap-3 pt-6 lg:gap-5 lg:pt-10">
      <Door to="/numbers" door="numbers" title="home.door.numbers" look="text-heading" />
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-x-6 lg:gap-x-8">
        {rows.map(({ number, label }) => (
          <li key={number} className="border-t border-line">
            <a
              href={`tel:${number}`}
              className="group flex h-full min-h-24 flex-col justify-start py-4 text-ink no-underline"
            >
              <b
                className={cn(
                  "text-[2.625rem] leading-[1.05] font-semibold tracking-[-0.03em] tabular-nums decoration-3 underline-offset-6 group-hover:underline lg:text-[3.375rem]",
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

// The rest of what the service offers: two pieces of the map, the numbers, and the advice for before a disaster.
export function HomeServices({ regency }: { readonly regency: NamedRegency | null }) {
  const t = useText();
  return (
    <section aria-labelledby="home-more" className="flex flex-col gap-6 lg:gap-9">
      <h2 id="home-more" className="text-display text-balance">
        {t("home.more")}
      </h2>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-4">
        <InfoTile regency={regency} />
        <FeedTile />
      </div>
      <Numbers />
      <div className="bleed mt-8 flex flex-col gap-1 bg-shoal pt-12 pb-12 lg:mt-14 lg:pt-20 lg:pb-20">
        <Door to="/prepare" door="education" title="home.door.education" look="text-display" />
        <p className="text-muted lg:text-card">{t("home.door.education.note")}</p>
      </div>
    </section>
  );
}
