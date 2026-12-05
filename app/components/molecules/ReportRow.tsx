import type { ReactNode } from "react";
import { Link } from "react-router";
import { hazardKey } from "../../../src/copy/hazardKey";
import { clockTime, longDate } from "../../../src/copy/time";
import { cn } from "../../lib/cn";
import type { OwnEntry, OwnReport } from "../../lib/ownReports";
import { useText } from "../../lib/text";
import { Icon } from "../atoms/Icon";
import type { IconName } from "../atoms/icons";

// A status as an icon with its words: waiting, being handled, done, or not taken up.
const STATUS_ICON: Readonly<Record<OwnReport["status"], IconName>> = {
  new: "circleDashed",
  seen: "clock",
  under_review: "clock",
  forwarded: "clock",
  in_handling: "clock",
  closed: "circleCheck",
  invalid: "circleX",
};

function Status({ icon, children }: { readonly icon: IconName; readonly children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-meta font-semibold">
      <Icon name={icon} className="size-4 shrink-0" />
      {children}
    </span>
  );
}

function Shell({
  icon,
  urgent = false,
  kind,
  title,
  meta,
  status,
  link,
}: {
  readonly icon: IconName;
  // An emergency's mark is red, as the page's 112 line.
  readonly urgent?: boolean;
  readonly kind: string;
  readonly title: string;
  readonly meta: ReactNode;
  readonly status: ReactNode;
  // A disaster report's own page; its whole row is read as the link's name.
  readonly link: string | null;
}) {
  const body = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-control",
          urgent ? "bg-signal-tint text-signal" : "bg-sunken text-primary",
        )}
      >
        <Icon name={icon} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="self-start rounded-chip border border-line px-2 py-0.5 text-meta font-semibold">{kind}</span>
        <span className="text-card font-bold tabular-nums">{title}</span>
        <span className="flex flex-wrap gap-x-4 gap-y-1 text-meta text-muted">{meta}</span>
      </span>
      <span className="flex basis-full items-center justify-between gap-3 ps-14 sm:basis-auto sm:ps-0">
        {status}
        {link ? <Icon name="chevronRight" className="text-muted" /> : null}
      </span>
    </>
  );
  const look = "flex min-h-target-main flex-wrap items-start gap-4 card-surface p-4 text-ink no-underline";
  return (
    <li>
      {link ? (
        <Link
          to={link}
          className={cn(look, "transition-colors duration-100 hover:border-control motion-reduce:transition-none")}
        >
          {body}
        </Link>
      ) : (
        <div className={look}>{body}</div>
      )}
    </li>
  );
}

// One sent report in Laporan saya: a disaster report opens its own page; a missing person report has
// no page of its own, so it is a row and not a link.
export function ReportRow({ entry }: { readonly entry: OwnEntry }) {
  const t = useText();
  const sent = t("home.reports.sentAt", { date: longDate(entry.at), time: clockTime(entry.at), zone: entry.at.zone });
  if (entry.kind === "missing") {
    const { missing } = entry;
    return (
      <Shell
        icon="userSearch"
        kind={t("reports.kind.missing")}
        title={missing.name ?? t("missing.anonymous")}
        meta={
          <>
            <span className="inline-flex items-center gap-1.5">
              <Icon name="mapPin" className="size-4" />
              {missing.villageName}
            </span>
            <span className="tabular-nums">{sent}</span>
          </>
        }
        status={<Status icon="userSearch">{t(`missing.status.${missing.status}`)}</Status>}
        link={null}
      />
    );
  }
  const { report } = entry;
  // An emergency (one tap or the short conversation) says so, and its hazard once it is known: never only
  // "Jenis belum diketahui".
  const urgent = report.emergency !== null;
  const hazard =
    urgent && report.hazardType === "other" ? t("reports.emergency.label") : t(hazardKey(report.hazardType));
  return (
    <Shell
      icon={urgent ? "siren" : "send"}
      urgent={urgent}
      kind={t(urgent ? "reports.kind.emergency" : "reports.kind.disaster")}
      title={report.ticketNumber}
      meta={
        <>
          <span>{hazard}</span>
          <span className="inline-flex items-center gap-1.5">
            <Icon name="mapPin" className="size-4" />
            {report.place.villageName}
          </span>
          <span className="tabular-nums">{sent}</span>
          {report.unread === 0 ? null : (
            <span className="inline-flex items-center gap-1 font-semibold text-primary">
              <Icon name="bell" className="size-4" />
              {t("home.reports.unread", { count: report.unread })}
            </span>
          )}
        </>
      }
      status={
        <Status icon={report.waiting ? "circleHelp" : STATUS_ICON[report.status]}>
          {report.waiting ? t("home.reports.waiting") : t(`stage.long.${report.status}`)}
        </Status>
      }
      link={`/reports/${report.ticketNumber}`}
    />
  );
}
