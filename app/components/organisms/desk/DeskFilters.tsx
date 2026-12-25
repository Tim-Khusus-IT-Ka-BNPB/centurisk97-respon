import { buttonStyles, FieldError, Icon, type IconName, Input, useScrollRow } from "@centurisk97/platform/kit";
import { type ReactNode, useRef } from "react";
import { Form, Link } from "react-router";
import type { DeskSummary } from "../../../../src/contract/desk";
import type { ErrorEnvelope } from "../../../../src/contract/errors";
import { hazardKey } from "../../../../src/copy/hazardKey";
import type { Text } from "../../../../src/copy/text";
import { DESK_HAS, DESK_PERIODS, type DeskHas } from "../../../../src/domain/deskQueue";
import { HAZARD_TYPE_IDS, SELECTABLE_HAZARD_TYPES } from "../../../../src/domain/hazards";
import { cn } from "../../../lib/cn";
import { DESK_VIEWS, type DeskFilters } from "../../../lib/deskTypes";
import { problemOf, problemText } from "../../../lib/envelope";
import { hazardIcon } from "../../../lib/hazardIcons";
import { useFocusOnChange } from "../../../lib/hooks";
import { useText } from "../../../lib/text";
import { counted } from "./DeskShell";
import { clearedLink, deskLink, isFiltered } from "./parts";

const chip =
  "inline-flex min-h-target-min shrink-0 items-center gap-2 rounded-control border border-line bg-surface px-3 text-ink no-underline transition-colors duration-100 motion-reduce:transition-none hover:border-control pointer-fine:min-h-10 lg:text-[0.9375rem] aria-[current=true]:border-primary aria-[current=true]:bg-selected aria-[current=true]:font-semibold aria-[current=true]:text-primary";

const switcher = "inline-flex w-fit max-w-full flex-wrap rounded-control bg-sunken p-1";

const segment =
  "inline-flex min-h-target-min items-center justify-center rounded-[6px] px-3 whitespace-nowrap text-muted no-underline hover:text-ink pointer-fine:min-h-8 lg:text-[0.9375rem] max-[359px]:px-2 max-[359px]:text-meta aria-[current=true]:bg-thumb aria-[current=true]:font-semibold aria-[current=true]:text-ink aria-[current=true]:shadow-card";

function Tally({ n }: { readonly n: number | undefined }) {
  return n === undefined ? null : (
    <span className="text-meta text-muted tabular-nums">{n.toLocaleString("id-ID")}</span>
  );
}

type Counted = { readonly filters: DeskFilters; readonly summary: DeskSummary | null };

// The hazard types as links with their counts, in one row that scrolls.
export function HazardChips({ filters, summary, className }: Counted & { readonly className?: string }) {
  const t = useText();
  const byHazard = summary?.byHazard;
  // With counts: the types that have reports, and the one picked. Without: every type offered.
  const hazards =
    byHazard === undefined
      ? SELECTABLE_HAZARD_TYPES
      : HAZARD_TYPE_IDS.filter((id) => (byHazard[id] ?? 0) > 0 || filters.hazardType === id);
  const all =
    byHazard === undefined ? undefined : Object.values(byHazard).reduce((sum: number, n) => sum + (n as number), 0);
  const countOf = (id: (typeof hazards)[number]) => (byHazard === undefined ? undefined : (byHazard[id] ?? 0));
  return (
    <nav aria-label={t("desk.filter.hazard")} className={cn("flex min-w-0 gap-2", className)}>
      <Link
        to={deskLink(filters, { hazardType: "", page: 1 })}
        aria-current={filters.hazardType === "" ? "true" : undefined}
        aria-label={counted(t, t("desk.filter.allHazards"), all)}
        className={chip}
      >
        {t("desk.filter.allHazards")}
        <Tally n={all} />
      </Link>
      {hazards.map((id) => (
        <Link
          key={id}
          to={deskLink(filters, { hazardType: filters.hazardType === id ? "" : id, page: 1 })}
          aria-current={filters.hazardType === id ? "true" : undefined}
          aria-label={counted(t, t(hazardKey(id)), countOf(id))}
          className={chip}
        >
          <Icon name={hazardIcon(id)} className="size-4" />
          {t(hazardKey(id))}
          <Tally n={countOf(id)} />
        </Link>
      ))}
    </nav>
  );
}

// The period as one dropdown (upstream's desk QA round): the one in use on the closed button, the
// others a tap away. A disclosure, so it opens with no script; a pick reloads it closed.
export function PeriodSegment({ filters, className }: Pick<Counted, "filters"> & { readonly className?: string }) {
  const t = useText();
  return (
    <details key={filters.period} className={cn("group/period relative", className)}>
      <summary className="flex min-h-target-min cursor-pointer list-none items-center gap-2 rounded-control border border-line bg-surface px-3 font-semibold text-ink hover:border-control max-[20rem]:flex-wrap [&::-webkit-details-marker]:hidden">
        <Icon name="clock" className="size-4 text-muted" />
        <span className="font-normal text-muted">{t("desk.filter.period")}</span>
        {t(`desk.period.${filters.period}`)}
        <Icon name="chevronRight" className="ms-auto size-4 rotate-90 text-muted group-open/period:-rotate-90" />
      </summary>
      <nav
        aria-label={t("desk.filter.period")}
        className="absolute inset-x-0 z-30 mt-1 flex min-w-40 flex-col gap-0.5 rounded-control border border-line bg-surface p-1 shadow-lg"
      >
        {DESK_PERIODS.map((period) => (
          <Link
            key={period}
            to={deskLink(filters, { period, page: 1 })}
            aria-current={filters.period === period ? "true" : undefined}
            className="flex min-h-target-min items-center rounded-control px-3 text-ink no-underline hover:bg-sunken aria-[current=true]:bg-selected aria-[current=true]:font-semibold aria-[current=true]:text-primary"
          >
            {t(`desk.period.${period}`)}
          </Link>
        ))}
      </nav>
    </details>
  );
}

// The folder is not one of what the reports hold: it has its own place in the menu.
type Holding = Exclude<DeskHas, "doubted">;
const HOLDINGS = DESK_HAS.filter((has): has is Holding => has !== "doubted");
// What rings is opened from the alarm bar, so it is offered only while it is picked. The server of an earlier version,
// back while this page is open, has no word for it.
export const ringingPicked = (t: Text, filters: DeskFilters) => filters.has === "ringing" && t.has("desk.has.ringing");
const offered = (t: Text, filters: DeskFilters) =>
  HOLDINGS.filter((has) => has !== "ringing" || ringingPicked(t, filters));

const HAS_ICON: Readonly<Record<Holding, IconName>> = {
  news: "messageSquare",
  ringing: "triangleAlert",
  victims: "heartCrack",
  displaced: "tent",
  houses: "house",
  photos: "camera",
};

function HasLink({
  has,
  filters,
  summary,
  className,
  children,
}: Counted & { readonly has: Holding; readonly className: string; readonly children: ReactNode }) {
  const t = useText();
  return (
    <Link
      to={deskLink(filters, { has: filters.has === has ? "" : has, page: 1 })}
      aria-current={filters.has === has ? "true" : undefined}
      aria-label={counted(t, t(`desk.has.${has}`), summary?.byHas[has])}
      className={className}
    >
      {children}
    </Link>
  );
}

// What the reports hold, as chips in the filter bar.
function HasChips({ filters, summary }: Counted) {
  const t = useText();
  return (
    <nav aria-label={t("desk.filter.has")} className="flex shrink-0 gap-2">
      {offered(t, filters).map((has) => (
        <HasLink key={has} has={has} filters={filters} summary={summary} className={chip}>
          <Icon name={HAS_ICON[has]} className="size-4" />
          {t(`desk.has.${has}`)}
          <Tally n={summary?.byHas[has]} />
        </HasLink>
      ))}
    </nav>
  );
}

// The same beside the map: its figures, each one a filter.
export function HasTiles({ filters, summary }: Counted) {
  const t = useText();
  return (
    <nav aria-label={t("desk.filter.has")} className="grid grid-cols-2 gap-2 lg:grid-cols-4 xl:grid-cols-2">
      {offered(t, filters).map((has) => (
        <HasLink
          key={has}
          has={has}
          filters={filters}
          summary={summary}
          className={cn(
            "flex min-h-target items-center gap-2.5 rounded-control border border-line bg-surface px-2.5 py-1.5 text-ink no-underline hover:bg-sunken aria-[current=true]:border-primary aria-[current=true]:bg-selected",
            // Work to do stands apart from what the reports hold.
            (has === "news" || has === "ringing") && "col-span-full",
          )}
        >
          <Icon name={HAS_ICON[has]} className="size-5 text-muted" />
          <span className="flex min-w-0 flex-col leading-tight">
            {summary === null ? null : (
              <span className={cn("text-card font-bold tabular-nums", summary.byHas[has] === 0 ? "text-muted" : "")}>
                {summary.byHas[has].toLocaleString("id-ID")}
              </span>
            )}
            <span className="text-meta text-muted">{t(`desk.has.${has}`)}</span>
          </span>
        </HasLink>
      ))}
    </nav>
  );
}

export function TicketSearch({
  filters,
  envelope,
  className,
}: {
  readonly filters: DeskFilters;
  readonly envelope: ErrorEnvelope | null;
  readonly className?: string;
}) {
  const t = useText();
  const problem = problemOf(envelope, "ticket");
  useFocusOnChange(problem === null ? null : "ticket", envelope);
  return (
    <Form method="get" role="search" className={cn("flex flex-col gap-1", className)}>
      {(["view", "status", "hazardType", "period", "has", "level"] as const).map((name) =>
        filters[name] === "" ? null : <input key={name} type="hidden" name={name} value={filters[name]} />,
      )}
      <div className="flex items-center gap-2">
        <label htmlFor="ticket" className="sr-only">
          {t("desk.filter.ticket")}
        </label>
        <Input
          id="ticket"
          name="ticket"
          defaultValue={filters.ticket}
          placeholder={t("desk.filter.ticketHint")}
          autoComplete="off"
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? "ticket-error" : undefined}
          autoFocus={problem !== null}
          className="min-w-0 flex-1 pointer-fine:min-h-10 pointer-fine:py-1.5"
        />
        <button
          type="submit"
          className={buttonStyles({ variant: "secondary", className: "pointer-fine:min-h-10 pointer-fine:py-1.5" })}
        >
          <Icon name="search" className="size-4" />
          {t("desk.filter.search")}
        </button>
      </div>
      <FieldError id="ticket" error={problemText(t, problem)} />
    </Form>
  );
}

// Back to everything in this view; shown only while something is filtered.
export function ClearFilters({ filters, className }: Pick<Counted, "filters"> & { readonly className?: string }) {
  const t = useText();
  return isFiltered(filters) ? (
    <Link to={clearedLink(filters)} className={cn(buttonStyles({ variant: "link", size: "min" }), className)}>
      {t("desk.filter.clear")}
    </Link>
  ) : null;
}

// Every filter above the list and the gallery: the search and the period, then one row of chips.
export function FilterBar({ filters, summary, envelope }: Counted & { readonly envelope: ErrorEnvelope | null }) {
  const t = useText();
  const chips = useRef<HTMLDivElement>(null);
  useScrollRow(chips);
  return (
    <section aria-label={t("desk.filters")} className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <TicketSearch filters={filters} envelope={envelope} className="md:w-80" />
        <span className="flex flex-wrap items-center gap-2 md:flex-row-reverse">
          <PeriodSegment filters={filters} />
          <ClearFilters filters={filters} />
        </span>
      </div>
      <div ref={chips} className="fade-x -mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
        <HazardChips filters={filters} summary={summary} className="shrink-0" />
        {filters.has === "doubted" ? null : (
          <>
            <span aria-hidden="true" className="mx-1 my-2 w-px shrink-0 bg-line" />
            <HasChips filters={filters} summary={summary} />
          </>
        )}
      </div>
    </section>
  );
}

// On a phone the views sit above the work; on a wide screen the side menu holds them.
export function ViewTabs({ filters, className }: { readonly filters: DeskFilters; readonly className?: string }) {
  const t = useText();
  return (
    <nav aria-label={t("desk.views")} className={cn(switcher, className)}>
      {DESK_VIEWS.map((view) => (
        <Link
          key={view}
          to={deskLink(filters, { view, page: 1 })}
          aria-current={filters.view === view ? "true" : undefined}
          className={segment}
        >
          {t(`desk.view.${view}`)}
        </Link>
      ))}
    </nav>
  );
}
