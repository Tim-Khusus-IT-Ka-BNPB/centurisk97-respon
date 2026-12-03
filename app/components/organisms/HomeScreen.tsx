import { Form, Link, useNavigation } from "react-router";
import type { MeResponse } from "../../../src/contract/draft";
import { hazardKey } from "../../../src/copy/hazardKey";
import { clockTime, longDate } from "../../../src/copy/time";
import { stagesUpTo } from "../../../src/domain/stages";
import { cn } from "../../lib/cn";
import { hazardIcon } from "../../lib/hazardIcons";
import type { MissingMine } from "../../lib/missingTypes";
import { useText } from "../../lib/text";
import { Button, buttonStyles } from "../atoms/Button";
import { Icon } from "../atoms/Icon";
import { ActionRow } from "../molecules/layout";
import { Notice } from "../molecules/Notice";
import { StageStepper } from "../molecules/StageStepper";
import { ContactSection } from "./ContactSection";
import { MoreDoors } from "./HomeDoors";
import { HomeFlow } from "./HomeFlow";
import { resumeLine } from "./StartScreen";

function Resume({ profile }: { readonly profile: MeResponse["knownReporters"][number] }) {
  const t = useText();
  const draft = profile.openDraft;
  if (draft === null) return null;
  const words = draft.followUpOf === null ? "resume" : "resume.followUp";
  return (
    <section
      aria-labelledby={`resume-${draft.draftId}`}
      className="@container flex flex-col gap-3 card-surface p-4 md:p-5"
    >
      <h2 id={`resume-${draft.draftId}`} className="text-card font-bold">
        {t(`${words}.title`)}
      </h2>
      <p className="tabular-nums">{resumeLine(t, draft)}</p>
      <ActionRow>
        <Link to={`/report?discard=${profile.profileId}`} className={buttonStyles({})}>
          {t("resume.new")}
        </Link>
        <Link to={`/report/${draft.draftId}`} className={buttonStyles({ variant: "primary" })}>
          {t(`${words}.continue`)}
        </Link>
      </ActionRow>
    </section>
  );
}

type OwnReport = MeResponse["reports"][number];

// A status's chip: finished green, set aside red, anything still moving in the page's blue.
const STATUS_TONE: Partial<Record<OwnReport["status"], string>> = {
  closed: "bg-care-tint text-care",
  invalid: "bg-danger-tint text-danger",
};

// News for the report, from the home, through the report page's own action; refused, that page says why.
function AddNews({ ticketNumber }: { readonly ticketNumber: string }) {
  const t = useText();
  const navigation = useNavigation();
  const path = `/reports/${ticketNumber}`;
  const busy = navigation.state !== "idle" && navigation.formAction === path;
  return (
    <Form method="post" action={path} className="flex @actions:flex-1">
      <Button
        name="action"
        value="followUp"
        aria-label={`${t("followUp.start")} ${ticketNumber}`}
        size="main"
        className="flex-1"
        busyLabel={busy ? t("followUp.busy") : null}
      >
        <Icon name="plus" className="size-5" />
        {t("followUp.start")}
      </Button>
    </Form>
  );
}

// One sent report as upstream's list draws it: what and where, its ticket and time, how far its
// handling has come, and what can be done with it.
function ReportCard({ report }: { readonly report: OwnReport }) {
  const t = useText();
  const hazard = t(hazardKey(report.hazardType));
  return (
    <li className="@container overflow-hidden card-surface">
      <article aria-labelledby={`own-${report.ticketNumber}`} className="grid @split:grid-cols-[9rem_minmax(0,1fr)]">
        <span aria-hidden="true" className="hidden items-center justify-center bg-selected @split:flex">
          <span className="flex size-16 items-center justify-center rounded-full bg-surface text-primary shadow-card">
            <Icon name={hazardIcon(report.hazardType)} className="size-8" />
          </span>
        </span>
        <div className="flex min-w-0 flex-col gap-4 p-4 md:p-5">
          <div className="flex flex-col gap-3 @split:flex-row @split:items-start @split:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <span
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-control bg-selected text-primary @split:hidden"
              >
                <Icon name={hazardIcon(report.hazardType)} />
              </span>
              <div className="flex min-w-0 flex-col gap-1">
                <h3 id={`own-${report.ticketNumber}`} className="text-card font-bold">
                  {hazard}
                </h3>
                <p className="flex flex-wrap gap-x-4 gap-y-1 text-meta text-muted">
                  <span className="inline-flex items-center gap-1.5 font-semibold whitespace-nowrap text-ink tabular-nums">
                    <Icon name="list" className="size-4" />
                    {report.ticketNumber}
                  </span>
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Icon name="clock" className="size-4" />
                    {t("home.reports.sentAt", {
                      date: longDate(report.sentAt),
                      time: clockTime(report.sentAt),
                      zone: report.sentAt.zone,
                    })}
                  </span>
                </p>
                <p className="flex items-start gap-1.5 text-meta text-muted">
                  <Icon name="mapPin" className="mt-0.5 size-4" />
                  <span className="min-w-0">
                    {t("tracking.place", {
                      village: report.place.villageName,
                      district: report.place.districtName,
                      regency: report.place.regencyName,
                    })}
                  </span>
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2 @split:justify-end">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-chip px-2 py-1 text-meta font-semibold",
                  STATUS_TONE[report.status] ?? "bg-selected text-primary",
                )}
              >
                <Icon name={report.status === "invalid" ? "circleX" : "check"} className="size-4" />
                {t(`stage.long.${report.status}`)}
              </span>
              {report.waiting ? (
                <span className="inline-flex items-center gap-1.5 rounded-chip bg-warn-tint px-2 py-1 text-meta font-semibold text-ink">
                  <Icon name="circleHelp" className="size-4 text-warn-icon" />
                  {t("home.reports.waiting")}
                </span>
              ) : null}
              {report.unread === 0 ? null : (
                <span className="rounded-chip bg-accent px-2 py-1 text-meta font-bold text-on-accent">
                  {t("home.reports.unread", { count: report.unread })}
                </span>
              )}
            </div>
          </div>
          {report.status === "invalid" ? null : (
            <StageStepper label={t("card.sent.stages")} stages={stagesUpTo(report.status)} />
          )}
          <div className="flex flex-col gap-3 border-t border-line pt-4 @actions:flex-row @actions:gap-2">
            {report.followUpOpen ? <AddNews ticketNumber={report.ticketNumber} /> : null}
            {/* Several cards, so each action says which report to a screen reader. */}
            <Link
              to={`/reports/${report.ticketNumber}`}
              aria-label={`${t("home.reports.open")} ${report.ticketNumber}`}
              className={buttonStyles({ variant: "primary", size: "main", className: "@actions:flex-1" })}
            >
              {t("home.reports.open")}
              <Icon name="chevronRight" className="size-5" />
            </Link>
          </div>
        </div>
      </article>
    </li>
  );
}

// "Laporan saya": what this number sent from this device, read from the database, newest first.
// Upstream's three numbers over the list: sent, in hand, finished.
function Tiles({ reports }: { readonly reports: readonly OwnReport[] }) {
  const t = useText();
  const tiles = [
    ["sent", "send", reports.length],
    ["active", "clipboardCheck", reports.filter((report) => !["closed", "invalid"].includes(report.status)).length],
    ["closed", "circleCheck", reports.filter((report) => report.status === "closed").length],
  ] as const;
  return (
    <dl className="grid grid-cols-3 divide-x divide-line overflow-hidden card-surface">
      {tiles.map(([key, icon, count]) => (
        <div
          key={key}
          className="flex flex-col items-center gap-1 px-3 py-3 text-center md:items-start md:px-5 md:text-start"
        >
          <dt className="flex flex-col items-center gap-1 text-meta text-muted md:flex-row md:gap-2">
            <span
              aria-hidden="true"
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-selected text-primary"
            >
              <Icon name={icon} className="size-4" />
            </span>
            {t(`home.reports.tiles.${key}`)}
          </dt>
          <dd className="text-section font-extrabold tabular-nums">{count.toLocaleString("id-ID")}</dd>
        </div>
      ))}
    </dl>
  );
}

function MissingList({ missing }: { readonly missing: readonly MissingMine[] }) {
  const t = useText();
  return (
    <section aria-labelledby="own-missing" className="flex flex-col gap-2">
      <h3 id="own-missing" className="font-bold">
        {t("home.reports.missing")}
      </h3>
      <ul className="overflow-hidden card-surface">
        {missing.map((one) => (
          <li key={one.id} className="border-t border-line first:border-t-0">
            <Link
              to="/missing"
              className="flex min-h-target-main items-center gap-4 px-4 py-3 text-ink no-underline hover:bg-sunken md:px-5"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-selected text-primary">
                <Icon name="userSearch" />
              </span>
              <span className="min-w-0 flex-1">
                {t("missing.mine.item", { name: one.name ?? t("missing.anonymous"), village: one.villageName })}
              </span>
              <span className="rounded-chip bg-selected px-2 py-0.5 text-meta font-semibold text-primary">
                {t(`missing.status.${one.status}`)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function OwnReports({
  reports,
  missing,
}: {
  readonly reports: readonly OwnReport[];
  readonly missing: readonly MissingMine[];
}) {
  const t = useText();
  return (
    <section id="my-reports" aria-labelledby="own-reports" className="flex scroll-mt-4 flex-col gap-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
        <div className="flex flex-col gap-1">
          <h2 id="own-reports" className="text-section font-bold tracking-[-0.015em]">
            {t("home.reports.title")}
          </h2>
          <p className="text-muted">{t("home.reports.lead")}</p>
        </div>
        {reports.length === 0 ? null : <Tiles reports={reports} />}
      </div>
      {reports.length === 0 ? null : (
        <ul className="flex flex-col gap-4">
          {reports.map((report) => (
            <ReportCard key={report.ticketNumber} report={report} />
          ))}
        </ul>
      )}
      {missing.length === 0 ? null : <MissingList missing={missing} />}
    </section>
  );
}

// Under the opening band: the offer to resume, the reports sent, how a report goes, the rest of the
// service, and BNPB's contacts. A device that sent nothing is not told so.
export function HomeScreen({
  me,
  missing = [],
}: {
  readonly me: MeResponse | null;
  readonly missing?: readonly MissingMine[];
}) {
  const t = useText();
  const resumes =
    me === null ? (
      <Notice kind="info">
        <p>{t("home.error.draftsUnreadable")}</p>
        <Link to="/" className={buttonStyles({ variant: "quiet", className: "self-start" })}>
          {t("home.error.retry")}
        </Link>
      </Notice>
    ) : (
      <>
        {me.knownReporters.map((profile) => (
          <Resume key={profile.profileId} profile={profile} />
        ))}
        {me.reports.length === 0 && missing.length === 0 ? null : <OwnReports reports={me.reports} missing={missing} />}
      </>
    );
  return (
    <div className="flex flex-col gap-14 md:gap-16">
      {resumes}
      <HomeFlow />
      <section aria-labelledby="home-more" className="flex flex-col gap-6">
        <h2 id="home-more" className="text-section font-bold tracking-[-0.015em]">
          {t("home.more")}
        </h2>
        <MoreDoors />
      </section>
      <ContactSection />
    </div>
  );
}
