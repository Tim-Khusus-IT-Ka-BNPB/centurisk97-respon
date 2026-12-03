import type { DeskSources, DeskSummary } from "../../../../src/contract/desk";
import { cn } from "../../../lib/cn";
import { useText } from "../../../lib/text";
import { Icon } from "../../atoms/Icon";
import { Notice } from "../../molecules/Notice";
import { DeskShell } from "./DeskShell";
import { ALL_FILTERS, when, whenShort } from "./parts";

type Source = DeskSources["sources"][number];

// The ones whose name and use are written; a newer one goes by whose data it is.
const KNOWN: readonly string[] = [
  "quakes",
  "emsc",
  "warnings",
  "floodLevels",
  "hotspots",
  "volcanoes",
  "pusdalops",
  "dibi",
  "rivers",
  "rain",
  "jatim",
];

function State({ well }: Pick<Source, "well">) {
  const t = useText();
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-chip px-2 py-0.5 text-meta font-semibold whitespace-nowrap",
        well ? "bg-selected text-primary" : "bg-warn-tint text-ink",
      )}
    >
      <Icon
        name={well ? "circleCheck" : "triangleAlert"}
        className={cn("size-4 shrink-0", well ? "" : "text-warn-icon")}
      />
      {t(well ? "desk.sources.state.well" : "desk.sources.state.stopped")}
    </span>
  );
}

const cell = "align-top md:border-t md:border-line md:px-4 md:py-3";
const wide = "max-md:col-span-2 max-md:text-meta";

function Row({ source: { name, credit, asOf, well } }: { readonly source: Source }) {
  const t = useText();
  const known = KNOWN.includes(name);
  return (
    // On a phone its name and state stand over the rest.
    <tr className="max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-x-3 max-md:gap-y-1 max-md:border-t max-md:border-line max-md:p-4">
      <th scope="row" className={cn(cell, "text-start font-normal")}>
        <span className="block font-semibold">{known ? t(`desk.sources.name.${name}`) : credit}</span>
        {known ? <span className="block text-meta text-muted">{credit}</span> : null}
      </th>
      <td className={cn(cell, wide, "max-md:order-2")}>{known ? t(`desk.sources.use.${name}`) : null}</td>
      <td className={cn(cell, wide, "whitespace-nowrap tabular-nums max-md:order-3")}>
        {asOf === null ? t("desk.sources.never") : whenShort(t, asOf)}
      </td>
      <td className={cn(cell, "max-md:order-1")}>
        <State well={well} />
      </td>
    </tr>
  );
}

// "Sumber data": the outside data reports are judged with, and which of it stopped coming.
export function DeskSourcesView({
  data,
  summary,
}: {
  readonly data: DeskSources;
  readonly summary: DeskSummary | null;
}) {
  const t = useText();
  const { away, sources } = data;
  return (
    <DeskShell place={{ filters: ALL_FILTERS, current: null, summary }} account={data.account.label}>
      <div className="flex flex-col gap-1">
        <h1 className="text-page font-bold">{t("desk.sources.title")}</h1>
        <p className="text-muted tabular-nums">
          {t("desk.sources.count", { well: sources.filter(({ well }) => well).length, all: sources.length })}
        </p>
        <p className="mt-1 text-muted">{t("desk.sources.lead")}</p>
      </div>
      {away === null ? null : (
        <Notice kind="danger">
          <p>{when(t, "desk.sources.away", away)}</p>
        </Notice>
      )}
      {sources.length === 0 ? (
        <Notice kind="info">
          <p>{t("desk.sources.empty")}</p>
        </Notice>
      ) : (
        <div className="overflow-hidden card-surface">
          <table className="w-full border-separate border-spacing-0 text-start max-md:block">
            <thead className="max-md:sr-only">
              <tr className="bg-sunken/60 text-meta text-muted">
                {(["source", "use", "at", "state"] as const).map((column) => (
                  <th key={column} scope="col" className="px-4 py-3 text-start font-semibold">
                    {t(`desk.sources.col.${column}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="max-md:block max-md:[&>tr:first-child]:border-t-0">
              {sources.map((source) => (
                <Row key={source.name} source={source} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DeskShell>
  );
}
