import type { ReactNode } from "react";
import type { DeskReport } from "../../../../src/contract/desk";
import { hazardOf, rowParts } from "../../../../src/copy/values";
import { useText } from "../../../lib/text";
import { StateMark } from "../cards/SummaryCards";

type Row = DeskReport["groups"][number]["rows"][number];

// One line: what was asked, what is known of it, and at the end where it came from; on a phone a long
// value takes its line alone.
function Line({
  label,
  origin,
  children,
}: {
  readonly label: string;
  readonly origin: string | null;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 px-4 py-2.5 sm:grid sm:grid-cols-[minmax(0,10.5rem)_minmax(0,1fr)_auto] sm:gap-x-6 md:px-5">
      <dt className="basis-full text-meta text-muted sm:text-body">{label}</dt>
      <dd className="min-w-0 flex-auto break-words">{children}</dd>
      {origin === null ? null : <dd className="text-meta text-muted sm:text-end">{origin}</dd>}
    </div>
  );
}

function ValueRow({ row, hazardType }: { readonly row: Row; readonly hazardType: Parameters<typeof rowParts>[2] }) {
  const t = useText();
  const parts = rowParts(t, row, hazardType);
  const origin = row.state === "notYetKnown" ? null : row.origin;
  return (
    <Line label={parts.label} origin={origin === null ? null : t(`desk.origin.${origin}`)}>
      {parts.value === null ? (
        <StateMark state={parts.state as "none" | "confirmedUnknown" | "notYetKnown"} />
      ) : (
        parts.value
      )}
      {row.quote === null ? null : <q className="block text-meta text-muted italic">{row.quote}</q>}
      {row.translation === null ? null : (
        <span className="block text-meta text-muted">{t("desk.translated", { text: row.translation })}</span>
      )}
    </Line>
  );
}

// The words Sigap turned down fill no value, yet they are all a report with no story has of its reporter's own.
function TurnedDown({ words }: { readonly words: DeskReport["reporterWords"] }) {
  const t = useText();
  const refused = words.filter((word) => word.refused);
  if (refused.length === 0) return null;
  return (
    <Line label={t("desk.values.turnedDown")} origin={t("desk.origin.turnedDown")}>
      {refused.map((word) => (
        <q key={`${word.at.utc} ${word.text}`} className="block">
          {word.indonesian ?? word.text}
        </q>
      ))}
    </Line>
  );
}

// Every value the report holds, by its groups, each with where it came from, and what its reporter wrote that
// Sigap turned down.
export function DeskValues({ report }: { readonly report: DeskReport }) {
  const t = useText();
  const hazardType = hazardOf(report.groups);
  return (
    <section aria-labelledby="desk-values" className="overflow-hidden card-surface">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-4 md:px-5">
        <h2 id="desk-values" className="scroll-mt-24 text-card font-bold">
          {t("desk.values")}
        </h2>
        <p className="text-meta text-muted">{t("desk.complete", { percent: report.completePercent })}</p>
      </div>
      {report.groups.map((group) => (
        <div key={group.groupId}>
          <h3 className="border-y border-line bg-sunken/60 px-4 py-2 text-meta font-semibold md:px-5">
            {t(`group.${group.groupId}.label`)}
          </h3>
          <dl className="divide-y divide-line">
            {group.rows.map((row) => (
              <ValueRow key={row.fieldId} row={row} hazardType={hazardType} />
            ))}
            {group.groupId === "event" ? <TurnedDown words={report.reporterWords} /> : null}
          </dl>
        </div>
      ))}
    </section>
  );
}
