import { Link } from "react-router";
import { CASE_FILE_STATUSES, type CaseFileStatus, type CaseList } from "../../../../src/contract/cases";
import type { DeskSummary } from "../../../../src/contract/desk";
import { useText } from "../../../lib/text";
import { buttonStyles } from "../../atoms/Button";
import { Icon } from "../../atoms/Icon";
import { DeskShell } from "./DeskShell";
import { ALL_FILTERS, whenShort } from "./parts";

const BASE = "/desk/cases";
const chip =
  "inline-flex min-h-target-min items-center rounded-control border border-line px-3 text-ink no-underline aria-[current=page]:border-primary aria-[current=page]:bg-selected aria-[current=page]:font-semibold";

function File({ file }: { readonly file: CaseList["files"][number] }) {
  const t = useText();
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 card-surface p-4 md:p-5">
      <div className="flex min-w-0 flex-col gap-1">
        <Link to={`/desk/${file.ticketNumber}`} className="font-semibold underline">
          {file.ticketNumber}
        </Link>
        <p className="text-meta text-muted">
          {t("desk.cases.row", { regency: file.regencyName, time: whenShort(t, file.openedAt) })}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-1.5 rounded-control bg-sunken px-2 py-0.5 text-meta font-semibold">
          {file.status === "proposed" ? <Icon name="clipboardCheck" className="size-4 text-warn-icon" /> : null}
          {t(`desk.case.status.${file.status}`)}
        </span>
        <Link to={`/cases/${file.id}`} className={buttonStyles({ variant: "secondary" })}>
          {t("desk.cases.openFile")}
        </Link>
      </div>
    </li>
  );
}

// "Berkas data lanjutan": the region's follow-up files, newest first; BNPB finds here the closings
// that wait for it to accept them.
export function DeskCasesView({
  files,
  status,
  summary,
}: {
  readonly files: CaseList["files"];
  readonly status: CaseFileStatus | null;
  readonly summary: DeskSummary | null;
}) {
  const t = useText();
  const filters: readonly (CaseFileStatus | null)[] = [null, ...CASE_FILE_STATUSES];
  return (
    <DeskShell place={{ filters: ALL_FILTERS, current: null, summary }} account={summary?.account.label ?? ""}>
      <div className="flex flex-col gap-1">
        <h1 className="text-page font-bold">{t("desk.cases.title")}</h1>
        <p className="max-w-[65ch] text-muted">{t("desk.cases.lead")}</p>
      </div>
      <nav aria-label={t("desk.cases.filter")} className="flex flex-wrap gap-2">
        {filters.map((one) => (
          <Link
            key={one ?? "all"}
            to={one === null ? BASE : `${BASE}?status=${one}`}
            aria-current={one === status ? "page" : undefined}
            className={chip}
          >
            {one === null ? t("desk.cases.all") : t(`desk.case.status.${one}`)}
          </Link>
        ))}
      </nav>
      {files.length === 0 ? (
        <p className="flex items-start gap-3 text-muted">
          <Icon name="inbox" className="mt-0.5" />
          {t(status === null ? "desk.cases.none" : "desk.cases.noneOfStatus")}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {files.map((file) => (
            <File key={file.id} file={file} />
          ))}
        </ul>
      )}
    </DeskShell>
  );
}
