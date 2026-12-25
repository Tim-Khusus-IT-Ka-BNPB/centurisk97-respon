import { Button, buttonStyles, Icon, Notice, useMountFocus } from "@centurisk97/platform/kit";
import { Form, Link, useSearchParams } from "react-router";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import type { OwnReportDetail } from "../../../src/contract/ownReport";
import { hazardKey } from "../../../src/copy/hazardKey";
import { clockTime, longDate } from "../../../src/copy/time";
import { cn } from "../../lib/cn";
import { isLimit } from "../../lib/envelope";
import { useBusy } from "../../lib/hooks";
import { COLUMN, REPORT_PART } from "../../lib/look";
import { wholeLoadProps } from "../../lib/nav";
import { limitText } from "../../lib/status";
import { useText } from "../../lib/text";
import { ContactBlock, QrCode, TrackingLinkText, trackingPath } from "./cards/TicketCards";
import { OwnNews, unreadIn } from "./OwnNews";
import { TitleBand } from "./PageBanner";
import { ReportEvent, ReportStatus } from "./ReportProgress";
import { FileButtons, VersionList } from "./VersionList";
import { WaitingNotice } from "./WaitingNotice";

// What was kept on this page just now, by its name in the address.
const SAVED = {
  sent: "followUp.saved.sent",
  cancelled: "followUp.saved.cancelled",
  expired: "followUp.saved.expired",
  newsStop: "news.saved.stop",
  newsStart: "news.saved.start",
} as const;

// It takes the focus, as the button that was pressed stayed behind on the page before.
function Saved({ children }: { readonly children: string }) {
  const told = useMountFocus<HTMLDivElement>(true);
  return (
    <div role="status" ref={told} tabIndex={-1} className="outline-none">
      <Notice kind="info">{children}</Notice>
    </div>
  );
}

// A refusal of news to be added is told beside its button, any other at the top.
const isFollowUp = (envelope: ErrorEnvelope) => envelope.error.code.startsWith("followUp.");

// A report as a file, one per version.
function Documents({ report }: { readonly report: OwnReportDetail }) {
  const t = useText();
  const { ticketNumber, hazardType } = report.tracking;
  return (
    <section aria-labelledby="own-documents" className={REPORT_PART}>
      <div className="flex flex-col gap-1">
        <h2 id="own-documents" className="text-heading">
          {t("version.title")}
        </h2>
        <p className="text-meta text-muted">{t("version.own.lead")}</p>
      </div>
      <VersionList
        versions={report.versions}
        hazardType={hazardType}
        voice="own"
        files={(version) => (
          <FileButtons
            version={version}
            button={(format, look, children) => (
              <a href={`/reports/${ticketNumber}/v${version}.${format}`} {...look}>
                {children}
              </a>
            )}
          />
        )}
      />
    </section>
  );
}

// Tambah kabar, by the number's open draft: none, so news starts; this report's own news, so it goes on;
// or another draft, which must be sent or cancelled first. Then the button says why and leads there,
// and a tap never silently does nothing.
type OpenDraft = Extract<OwnReportDetail["followUp"], { state: "open" }>["openDraft"];

function AddNews({
  report,
  open,
  busy,
}: {
  readonly report: OwnReportDetail;
  readonly open: OpenDraft;
  readonly busy: boolean;
}) {
  const t = useText();
  const ticket = report.tracking.ticketNumber;
  if (open?.followUpOf === ticket)
    return (
      <Link
        to={`/report/${open.draftId}`}
        {...wholeLoadProps(`/report/${open.draftId}`)}
        className={buttonStyles({ variant: "primary", size: "main" })}
      >
        {t("resume.followUp.continue")}
      </Link>
    );
  if (open !== null) {
    const kind = t(`followUp.blocked.kind.${open.kind}`, { ticketNumber: open.followUpOf ?? "" });
    const named = t("followUp.blocked.by", {
      kind,
      maskedNumber: report.maskedNumber ?? "",
      time: clockTime(open.lastActedAt),
      zone: open.lastActedAt.zone,
    });
    return (
      <div className="flex w-full flex-col items-start gap-3">
        <Button
          type="button"
          variant="secondary"
          size="main"
          aria-disabled
          aria-describedby="own-follow-up-blocked"
          onClick={() => document.getElementById("own-follow-up-blocked")?.focus()}
          className="cursor-not-allowed opacity-60"
        >
          <Icon name="plus" className="size-5" />
          {t("followUp.start")}
        </Button>
        <Notice kind="limit">
          <p id="own-follow-up-blocked" tabIndex={-1} className="outline-none">
            {t("error.followUp.finishFirst")} <span className="tabular-nums">{named}</span>
          </p>
          <Link
            to={`/report/${open.draftId}`}
            {...wholeLoadProps(`/report/${open.draftId}`)}
            className={buttonStyles({ variant: "link", className: "-ms-2 self-start" })}
          >
            {t("followUp.finish")}
          </Link>
        </Notice>
      </div>
    );
  }
  return (
    <Form method="post" className="flex w-full flex-col sm:w-auto">
      <Button name="action" value="followUp" variant="primary" size="main" busyLabel={busy ? t("followUp.busy") : null}>
        <Icon name="plus" className="size-5" />
        {t("followUp.start")}
      </Button>
    </Form>
  );
}

// News for the report while it is taken, and why not once it is not.
function FollowUp({ report, envelope }: { readonly report: OwnReportDetail; readonly envelope: ErrorEnvelope | null }) {
  const t = useText();
  const busy = useBusy("followUp", "action");
  const { followUp } = report;
  const open = followUp.state === "open";
  const unfinished = envelope?.error.code === "followUp.finishFirst" ? envelope.error.params.draftId : null;
  return (
    <section aria-labelledby="own-follow-up" className={cn(REPORT_PART, "items-start")}>
      <h2 id="own-follow-up" className="text-heading">
        {t(open ? "followUp.title" : "followUp.closed.title")}
      </h2>
      <p className={open ? "tabular-nums" : "text-muted"}>
        {open
          ? t("followUp.lead", {
              date: longDate(t, followUp.until),
              time: clockTime(followUp.until),
              zone: followUp.until.zone,
            })
          : t(`followUp.closed.${followUp.reason}`)}
      </p>
      {envelope === null ? null : (
        <Notice kind="error">
          <p>{t(envelope.error.copyKey, envelope.error.params)}</p>
          {unfinished ? (
            <Link
              to={`/report/${unfinished}`}
              {...wholeLoadProps(`/report/${unfinished}`)}
              className="w-fit font-semibold underline"
            >
              {t("followUp.finish")}
            </Link>
          ) : null}
          {/* The number registered again on this phone takes news for its report once more. */}
          {envelope.error.params.reason === "followUp.closed.noProfile" ? (
            <Link
              to={`/report?${new URLSearchParams({ kembali: `/reports/${report.tracking.ticketNumber}` })}`}
              className="w-fit font-semibold underline"
            >
              {t("followUp.registerAgain")}
            </Link>
          ) : null}
        </Notice>
      )}
      {followUp.state === "open" ? (
        <AddNews report={report} open={followUp.openDraft} busy={busy} />
      ) : (
        <Link to="/report" className={buttonStyles({ variant: "secondary" })}>
          {t("followUp.newReport")}
        </Link>
      )}
    </section>
  );
}

// The tracking link, first under the report's name: on another phone it is the only way back.
function OwnLink({ report, origin }: { readonly report: OwnReportDetail; readonly origin: string }) {
  const t = useText();
  const { ticketNumber } = report.tracking;
  const path = trackingPath(report.trackingToken);
  const url = `${origin}${path}`;
  return (
    <section aria-labelledby="own-link" className="@container flex flex-col">
      <div className="flex flex-col gap-4 @split:flex-row @split:items-start @split:gap-8">
        <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
          <h2 id="own-link" className="flex items-center gap-2.5 text-heading">
            <Icon name="link" className="size-6 text-primary" />
            {t("ownReport.link")}
          </h2>
          <p>{t("card.sent.link.keep")}</p>
          <TrackingLinkText url={url} ticketNumber={ticketNumber} />
          <p className="text-meta text-muted">{t("ownReport.linkHint")}</p>
          <a href={path} className={buttonStyles({ variant: "secondary" })}>
            <Icon name="link" className="size-5" />
            {t("ownReport.linkOpen")}
          </a>
        </div>
        <figure className="flex flex-col items-start gap-2 @split:w-48 @split:shrink-0">
          <QrCode text={url} label={t("card.sent.qr", { ticketNumber })} />
          <figcaption className="text-meta text-muted">{t("card.sent.qrHint")}</figcaption>
        </figure>
      </div>
    </section>
  );
}

// A report on the phone that sent it (`/reports/<ticket>`): where it stands, and what only
// its reporter is given.
export function OwnReportScreen({
  report,
  origin,
  envelope = null,
}: {
  readonly report: OwnReportDetail;
  // The site's address, so the tracking link is shown whole.
  readonly origin: string;
  // A refused act on this page.
  readonly envelope?: ErrorEnvelope | null;
}) {
  const t = useText();
  const { tracking } = report;
  const [search] = useSearchParams();
  const saved = search.get("saved");
  const unread = unreadIn(report.news);
  return (
    <>
      <TitleBand
        title={tracking.ticketNumber}
        lead={t("ownReport.lead", { hazard: hazardKey(tracking.hazardType), village: tracking.place.villageName })}
        above={
          <Link
            to="/reports"
            className="inline-flex min-h-target-min w-fit items-center gap-2 rounded-control text-on-hero no-underline hover:underline"
          >
            <Icon name="arrowLeft" className="size-5" />
            {t("ownReport.back")}
          </Link>
        }
      />
      <div className={cn(COLUMN, "flex flex-col gap-8 pt-2 pb-8 md:gap-10 md:pt-4 md:pb-10")}>
        {envelope === null && saved !== null && Object.hasOwn(SAVED, saved) ? (
          <Saved>{t(SAVED[saved as keyof typeof SAVED], { version: report.versions.length })}</Saved>
        ) : null}
        {envelope !== null && !isFollowUp(envelope) ? (
          <Notice kind={isLimit(envelope) ? "limit" : "error"}>
            {isLimit(envelope) ? limitText(t, envelope, Date.now()) : t(envelope.error.copyKey, envelope.error.params)}
          </Notice>
        ) : null}
        {search.get("refused") === "document" ? <Notice kind="error">{t("version.refused")}</Notice> : null}
        {/* The news itself comes after the link and the stages, off a phone's first screen. */}
        {unread === 0 ? null : (
          <a href="#own-news" className={buttonStyles({ size: "main", className: "sm:self-start sm:px-6" })}>
            <Icon name="bell" className="size-5" />
            {t("home.reports.unread", { count: unread })}
          </a>
        )}
        {tracking.waiting ? <WaitingNotice /> : null}
        <OwnLink report={report} origin={origin} />
        <div className="grid gap-8 border-line md:gap-10 lg:grid-cols-2 lg:items-start lg:gap-x-12 lg:border-t lg:pt-8">
          <div className="flex min-w-0 flex-col gap-8 md:gap-10">
            <ReportStatus
              tracking={tracking}
              photo={(proofId, alt) => (
                <img
                  src={`/api/reports/${tracking.ticketNumber}/proofs/${proofId}`}
                  alt={alt}
                  loading="lazy"
                  className="aspect-[4/3] w-full rounded-control bg-sunken object-cover"
                />
              )}
              promise={t("card.sent.contactPromise")}
            />
            <OwnNews report={report} />
          </div>
          <div className="flex min-w-0 flex-col gap-8 md:gap-10">
            <FollowUp report={report} envelope={envelope !== null && isFollowUp(envelope) ? envelope : null} />
            <Documents report={report} />
            <ReportEvent tracking={tracking} />
            <ContactBlock contact={tracking.contact} />
          </div>
        </div>
      </div>
    </>
  );
}
