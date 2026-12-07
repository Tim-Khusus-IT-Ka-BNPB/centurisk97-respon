import { Emblem, Icon, ThemeSwitch } from "@centurisk97/platform/kit";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Form, Link, useLocation } from "react-router";
import type { DeskSummary } from "../../../../src/contract/desk";
import type { Text } from "../../../../src/copy/text";
import { getJson } from "../../../lib/clientApi";
import { cn } from "../../../lib/cn";
import { useDeskLost, useDeskRefresh } from "../../../lib/deskLive";
import type { DeskFilters, DeskView } from "../../../lib/deskTypes";
import { useText } from "../../../lib/text";
import { useThemeSwitch } from "../../../lib/themeSwitch";
import { AlarmSwitch } from "./AlarmSwitch";
import { deskMenu, type MenuItem } from "./deskMenu";
import { EmergencyBanner } from "./EmergencyBanner";
import { deskLink, levelIcon, STATUSES, StatusDot } from "./parts";

const NONE: DeskSummary["emergencies"] = [];

const item =
  "group/item flex min-h-target-min items-center gap-3 rounded-control px-3 text-ink no-underline transition-colors duration-100 motion-reduce:transition-none hover:bg-sunken pointer-fine:min-h-[2.125rem] lg:text-[0.9375rem] aria-[current=page]:bg-selected aria-[current=page]:font-semibold aria-[current=page]:text-primary";

const navIcon = "text-muted group-aria-[current=page]/item:text-primary";

const iconButton =
  "inline-flex min-h-target-min min-w-target-min shrink-0 items-center justify-center rounded-control text-ink hover:bg-sunken";

function Count({ n }: { readonly n: number | undefined }) {
  return n === undefined ? null : (
    <span
      className={cn(
        "ms-auto text-meta tabular-nums group-aria-[current=page]/item:text-primary",
        n === 0 ? "text-muted" : "font-semibold",
      )}
    >
      {n.toLocaleString("id-ID")}
    </span>
  );
}

// A link's name with its count, as a screen reader should say it: "Ditelaah, 2 laporan".
export const counted = (t: Text, label: string, n: number | undefined, unit = t("desk.reports")) =>
  n === undefined ? undefined : `${label}, ${n.toLocaleString("id-ID")} ${unit}`;

function Group({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <nav aria-label={label} className="flex flex-col">
      <p className="px-3 pb-1 text-meta font-semibold text-muted">{label}</p>
      <ul className="flex flex-col">{children}</ul>
    </nav>
  );
}

// A page of the desk in the menu, with what waits there or what stopped.
function MenuLink({ entry }: { readonly entry: MenuItem }) {
  const t = useText();
  const { pathname } = useLocation();
  const { to, icon, label, count, unit, stopped, leaves } = entry;
  const told = (stopped ?? 0) > 0 ? t("desk.sources.stopped", { count: stopped as number }) : null;
  return (
    <li>
      <Link
        to={to}
        aria-current={pathname === to ? "page" : undefined}
        aria-label={told === null ? counted(t, label, count, unit) : `${label}, ${told}`}
        className={item}
      >
        <Icon name={icon} className={navIcon} />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {told === null ? null : (
          <span className="rounded-chip bg-warn-tint px-1.5 py-0.5 text-meta font-semibold whitespace-nowrap text-ink">
            {told}
          </span>
        )}
        {leaves ? <Icon name="arrowUpRight" className="size-4 text-muted" /> : null}
        <Count n={count} />
      </Link>
    </li>
  );
}

// What the side menu points at: the view and status queue in use, and the counts beside them.
export type DeskPlace = {
  readonly filters: DeskFilters;
  // Null on a report page: no view or queue is the current one there.
  readonly current: { readonly view: DeskView; readonly status: string } | null;
  readonly summary: DeskSummary | null;
};

// An officer's own act rings the line too, and brings the new counts with the page: they are waited for, not read twice.
const OWN_ACT_MS = 1000;

// The counts of the menu as they are now. A queue page reads its own, with its filters; the others read them here.
function useCounts(given: DeskSummary | null, ownRead: boolean): DeskSummary | null {
  const [read, setRead] = useState<DeskSummary | null>(null);
  const latest = useRef(given);
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  // A page moved to, or an act done, brings newer ones.
  useEffect(() => {
    latest.current = given;
    setRead(null);
  }, [given]);
  useEffect(() => () => clearTimeout(waiting.current), []);
  useDeskRefresh(() => {
    if (ownRead) return;
    const before = latest.current;
    clearTimeout(waiting.current);
    waiting.current = setTimeout(async () => {
      if (latest.current !== before) return;
      const answer = await getJson<DeskSummary>("/desk/summary");
      if (answer.kind === "ok") setRead(answer.body);
    }, OWN_ACT_MS);
  });
  return read ?? given;
}

// Said only while the desk is without its line.
function Lost() {
  const t = useText();
  const lost = useDeskLost();
  return (
    <p aria-live="polite" className={cn("px-3 text-meta text-muted", lost ? "flex items-start gap-2 pb-1" : "")}>
      {lost ? (
        <>
          <Icon name="circleAlert" className="mt-0.5 size-4 text-warn-icon" />
          {t("desk.live.lost")}
        </>
      ) : null}
    </p>
  );
}

// The emergency alarm; under it who is signed in and the way out.
function Account({ account, className }: { readonly account: string; readonly className?: string }) {
  const t = useText();
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <Lost />
      <AlarmSwitch />
      <div className="flex items-center gap-2 ps-3">
        <span
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-meta font-bold text-on-primary uppercase"
        >
          {account.slice(0, 1)}
        </span>
        <p className="min-w-0 flex-1 text-meta leading-snug break-words">
          <span className="sr-only">{t("desk.account")} </span>
          {account}
        </p>
        <Form method="post" action="/desk">
          <input type="hidden" name="action" value="signOut" />
          <button type="submit" aria-label={t("desk.signOut")} title={t("desk.signOut")} className={iconButton}>
            <Icon name="logOut" />
          </button>
        </Form>
      </div>
    </div>
  );
}

// The folder in the menu, last of the lists: what sits there, and how much of it has something new.
function FolderItem({
  folder,
  filters,
  here,
}: {
  readonly folder: NonNullable<DeskSummary["folder"]>;
  readonly filters: DeskFilters;
  readonly here: boolean;
}) {
  const t = useText();
  const fresh = folder.fresh === 0 ? "" : `, ${t("desk.doubt.freshCount", { count: folder.fresh })}`;
  return (
    <li>
      <Link
        to={deskLink(filters, { view: "list", status: "", has: "doubted", page: 1 })}
        aria-current={here ? "page" : undefined}
        aria-label={`${counted(t, t("desk.level.sampah"), folder.waiting)}${fresh}`}
        className={item}
      >
        <Icon name={levelIcon("sampah")} className={navIcon} />
        {t("desk.level.sampah")}
        {folder.fresh === 0 ? null : (
          <span className="rounded-chip bg-primary px-1.5 py-0.5 text-meta font-bold text-on-primary">
            {t("desk.doubt.freshCount", { count: folder.fresh })}
          </span>
        )}
        <Count n={folder.waiting} />
      </Link>
    </li>
  );
}

function DeskNav({ place }: { readonly place: DeskPlace }) {
  const t = useText();
  const { current, summary } = place;
  const inFolder = place.filters.has === "doubted";
  const marked = place.filters.level === "diragukan";
  // The menu's lists are one at a time: every link leaves the folder and the doubted ones, but their own.
  const filters = { ...place.filters, has: inFolder ? "" : place.filters.has, level: "" };
  const all = summary === null ? undefined : STATUSES.reduce((sum, status) => sum + summary.byStatus[status], 0);
  const whole = current !== null && current.status === "" && !inFolder;
  return (
    <div className="flex flex-col gap-3.5">
      <Group label={t("desk.nav.reports")}>
        <li>
          <Link
            to={deskLink(filters, { status: "", page: 1 })}
            aria-current={whole && !marked ? "page" : undefined}
            aria-label={counted(t, t("desk.nav.all"), all)}
            className={item}
          >
            <Icon name="inbox" className={navIcon} />
            {t("desk.nav.all")}
            <Count n={all} />
          </Link>
        </li>
        <li>
          <Link
            to={deskLink(filters, { status: "", level: "diragukan", page: 1 })}
            aria-current={whole && marked ? "page" : undefined}
            aria-label={counted(t, t("desk.level.diragukan"), summary?.byLevel.diragukan)}
            className={item}
          >
            <Icon name={levelIcon("diragukan")} className={navIcon} />
            {t("desk.level.diragukan")}
            <Count n={summary?.byLevel.diragukan} />
          </Link>
        </li>
        {STATUSES.map((status) => {
          const name = t(status === "invalid" ? "desk.nav.invalid" : `stage.short.${status}`);
          return (
            <li key={status}>
              <Link
                to={deskLink(filters, { status, page: 1 })}
                aria-current={current?.status === status ? "page" : undefined}
                aria-label={counted(t, name, summary?.byStatus[status])}
                className={item}
              >
                <span className="flex size-5 shrink-0 items-center justify-center">
                  <StatusDot status={status} />
                </span>
                {name}
                <Count n={summary?.byStatus[status]} />
              </Link>
            </li>
          );
        })}
        {summary === null || summary.folder === null ? null : (
          <FolderItem folder={summary.folder} filters={filters} here={current !== null && inFolder} />
        )}
      </Group>
      {deskMenu(t, summary).map(({ label, items }) => (
        <Group key={label} label={label}>
          {items.map((entry) => (
            <MenuLink key={entry.to} entry={entry} />
          ))}
        </Group>
      ))}
    </div>
  );
}

function Brand() {
  const t = useText();
  return (
    <Link
      to="/desk"
      aria-label={`${t("desk.title")}, ${t("app.name")}`}
      className="flex min-h-target-min w-fit items-center gap-3 rounded-control px-1 no-underline"
    >
      <Emblem size={32} />
      <span className="flex flex-col leading-tight">
        <span className="font-bold whitespace-nowrap text-ink">{t("desk.title")}</span>
        <span className="text-meta whitespace-nowrap text-muted max-[359px]:hidden">{t("app.name")}</span>
      </span>
    </Link>
  );
}

// The desk's frame: a side menu beside the work on a wide screen; on a phone a bar with the brand,
// the theme and a menu that opens with no script.
export function DeskShell({
  place: given,
  account,
  fill = false,
  children,
}: {
  readonly place: DeskPlace;
  readonly account: string;
  // The work takes the whole window beside the menu, edge to edge, as the map does.
  readonly fill?: boolean;
  readonly children: ReactNode;
}) {
  const t = useText();
  const themeSwitch = useThemeSwitch();
  const { pathname, search } = useLocation();
  const summary = useCounts(given.summary, given.current !== null);
  const place = { ...given, summary };
  return (
    <div className="min-h-dvh bg-bg lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
      <aside className="hidden border-e border-line bg-header lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col">
        <div className="flex items-center justify-between gap-2 py-3 ps-4 pe-2">
          <Brand />
          <ThemeSwitch {...themeSwitch} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-1 pb-3 [scrollbar-width:thin]">
          <DeskNav place={place} />
        </div>
        <Account account={account} className="border-t border-line p-2" />
      </aside>
      <header className="sticky top-0 z-30 border-b border-line bg-header lg:hidden">
        <div className="flex min-h-14 items-center justify-between gap-2 px-3">
          <Brand />
          <div className="flex items-center gap-1">
            <ThemeSwitch {...themeSwitch} />
            <details key={`${pathname}${search}`} className="group">
              <summary className="flex min-h-target-min cursor-pointer list-none items-center gap-2 rounded-control px-2.5 font-medium text-ink hover:bg-sunken [&::-webkit-details-marker]:hidden">
                <Icon name="menu" />
                <span className="max-[359px]:sr-only">{t("desk.nav.menu")}</span>
              </summary>
              <div className="absolute inset-x-0 top-full flex max-h-[85dvh] flex-col gap-4 overflow-y-auto border-b border-line bg-header px-3 py-4 shadow-float">
                <DeskNav place={place} />
                <Account account={account} className="border-t border-line pt-3" />
              </div>
            </details>
          </div>
        </div>
      </header>
      <div className={cn("flex min-w-0 flex-col", fill ? "lg:h-dvh lg:overflow-hidden" : "")}>
        <EmergencyBanner initial={place.summary?.emergencies ?? NONE} />
        <main
          className={cn(
            "flex min-w-0 flex-1 flex-col",
            fill ? "lg:min-h-0" : "gap-5 px-4 py-5 md:px-6 lg:px-8 lg:py-7",
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
