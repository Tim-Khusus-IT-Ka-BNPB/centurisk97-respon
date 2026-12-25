import {
  AccountRow,
  ConsoleBrand,
  ConsoleFrame,
  Icon,
  MenuGroup,
  MenuItem,
  ThemeSwitch,
} from "@centurisk97/platform/kit";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Form, useLocation } from "react-router";
import type { DeskEmergencies, DeskSummary } from "../../../../src/contract/desk";
import type { Text } from "../../../../src/copy/text";
import { getJson } from "../../../lib/clientApi";
import { cn } from "../../../lib/cn";
import { useDeskLost, useDeskRefresh } from "../../../lib/deskLive";
import type { DeskFilters, DeskView } from "../../../lib/deskTypes";
import { RouterLink } from "../../../lib/routerLink";
import { useText } from "../../../lib/text";
import { useThemeSwitch } from "../../../lib/themeSwitch";
import { NotKept } from "../NotKept";
import { AlarmSwitch } from "./AlarmSwitch";
import { deskMenu } from "./deskMenu";
import { EmergencyBanner } from "./EmergencyBanner";
import { deskLink, levelIcon, STATUSES, StatusDot } from "./parts";

const NONE: DeskEmergencies = { emergencies: [], ringing: { total: 0, lesser: 0 } };

// How many wait in a place, in Indonesian figures; none waiting is set quieter by the kit's line.
const waiting = (n: number | undefined) =>
  n === undefined ? undefined : { text: n.toLocaleString("id-ID"), zero: n === 0 };

// A link's name with its count, as a screen reader should say it: "Ditelaah, 2 laporan".
export const counted = (t: Text, label: string, n: number | undefined, unit = t("desk.reports")) =>
  n === undefined ? undefined : `${label}, ${n.toLocaleString("id-ID")} ${unit}`;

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
  const waitingRead = useRef<ReturnType<typeof setTimeout>>(undefined);
  // A page moved to, or an act done, brings newer ones.
  useEffect(() => {
    latest.current = given;
    setRead(null);
  }, [given]);
  useEffect(() => () => clearTimeout(waitingRead.current), []);
  useDeskRefresh(() => {
    if (ownRead) return;
    const before = latest.current;
    clearTimeout(waitingRead.current);
    waitingRead.current = setTimeout(async () => {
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
function Account({ account }: { readonly account: string }) {
  const t = useText();
  return (
    <>
      <Lost />
      <AlarmSwitch />
      <AccountRow
        name={account}
        label={t("desk.account")}
        signOut={{ action: "/desk", label: t("desk.signOut"), fields: { action: "signOut" } }}
        form={Form}
      />
    </>
  );
}

// The desk's menu in the kit's lines: the report queues with what waits in each, the folder last of them with how
// much of it has something new, then the desk's other pages (deskMenu) with what waits there or what stopped.
function DeskNav({ place }: { readonly place: DeskPlace }) {
  const t = useText();
  const { pathname } = useLocation();
  const { current, summary } = place;
  const inFolder = place.filters.has === "doubted";
  const marked = place.filters.level === "diragukan";
  // The menu's lists are one at a time: every link leaves the folder and the doubted ones, but their own.
  const filters = { ...place.filters, has: inFolder ? "" : place.filters.has, level: "" };
  const all = summary === null ? undefined : STATUSES.reduce((sum, status) => sum + summary.byStatus[status], 0);
  const whole = current !== null && current.status === "" && !inFolder;
  const folder = summary?.folder ?? null;
  const fresh = folder === null || folder.fresh === 0 ? null : t("desk.doubt.freshCount", { count: folder.fresh });
  return (
    <>
      <MenuGroup label={t("desk.nav.reports")}>
        <MenuItem
          href={deskLink(filters, { status: "", page: 1 })}
          current={whole && !marked}
          spoken={counted(t, t("desk.nav.all"), all)}
          icon="inbox"
          label={t("desk.nav.all")}
          count={waiting(all)}
          link={RouterLink}
        />
        <MenuItem
          href={deskLink(filters, { status: "", level: "diragukan", page: 1 })}
          current={whole && marked}
          spoken={counted(t, t("desk.level.diragukan"), summary?.byLevel.diragukan)}
          icon={levelIcon("diragukan")}
          label={t("desk.level.diragukan")}
          count={waiting(summary?.byLevel.diragukan)}
          link={RouterLink}
        />
        {STATUSES.map((status) => {
          const name = t(status === "invalid" ? "desk.nav.invalid" : `stage.short.${status}`);
          return (
            <MenuItem
              key={status}
              href={deskLink(filters, { status, page: 1 })}
              current={current?.status === status}
              spoken={counted(t, name, summary?.byStatus[status])}
              mark={<StatusDot status={status} />}
              label={name}
              count={waiting(summary?.byStatus[status])}
              link={RouterLink}
            />
          );
        })}
        {folder === null ? null : (
          <MenuItem
            href={deskLink(filters, { view: "list", status: "", has: "doubted", page: 1 })}
            current={current !== null && inFolder}
            spoken={`${counted(t, t("desk.level.sampah"), folder.waiting)}${fresh === null ? "" : `, ${fresh}`}`}
            icon={levelIcon("sampah")}
            label={t("desk.level.sampah")}
            badge={fresh === null ? undefined : { tone: "primary", text: fresh }}
            count={waiting(folder.waiting)}
            link={RouterLink}
          />
        )}
      </MenuGroup>
      {deskMenu(t, summary).map(({ label, items }) => (
        <MenuGroup key={label} label={label}>
          {items.map(({ to, icon, label: name, count, unit, stopped, leaves }) => {
            const told = (stopped ?? 0) > 0 ? t("desk.sources.stopped", { count: stopped as number }) : null;
            return (
              <MenuItem
                key={to}
                href={to}
                current={pathname === to}
                spoken={told === null ? counted(t, name, count, unit) : `${name}, ${told}`}
                icon={icon}
                label={name}
                truncate
                badge={told === null ? undefined : { tone: "warn", text: told }}
                leaves={leaves === true}
                count={waiting(count)}
                link={RouterLink}
              />
            );
          })}
        </MenuGroup>
      ))}
    </>
  );
}

// The desk in the kit's console frame: a side menu beside the work on a wide screen; on a phone a bar with the
// brand, the theme and a menu that opens with no script. Respon hands in its live parts: the counts that refresh
// themselves, the note of a lost line, the emergency alarm, and the emergency banner above the page.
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
    <ConsoleFrame
      brand={
        <ConsoleBrand
          href="/desk"
          spoken={`${t("desk.title")}, ${t("app.name")}`}
          title={t("desk.title")}
          name={t("app.name")}
          link={RouterLink}
        />
      }
      theme={
        <>
          <ThemeSwitch {...themeSwitch} />
          <NotKept
            failed={themeSwitch.failed}
            className="absolute inset-x-3 top-17 z-40 rounded-control border border-line bg-surface p-3 shadow-float"
          />
        </>
      }
      menu={<DeskNav place={place} />}
      account={<Account account={account} />}
      menuLabel={t("desk.nav.menu")}
      page={`${pathname}${search}`}
      banner={<EmergencyBanner initial={place.summary ?? NONE} />}
      fill={fill}
    >
      {children}
    </ConsoleFrame>
  );
}
