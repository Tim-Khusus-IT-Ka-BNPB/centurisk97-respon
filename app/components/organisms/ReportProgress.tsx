import { Icon } from "@centurisk97/platform/kit";
import { Fragment, type ReactNode } from "react";
import type { Tracking } from "../../../src/contract/tracking";
import { hazardKey } from "../../../src/copy/hazardKey";
import { clockTime, dateText, type Instant, localClockText, longDate } from "../../../src/copy/time";
import { cn } from "../../lib/cn";
import { REPORT_PART } from "../../lib/look";
import { useText } from "../../lib/text";

// What a reporter is shown of a report's progress: on the page its link opens, and on their own.

const useAt = () => {
  const t = useText();
  return (instant: Instant) =>
    t("stage.reachedAt", { date: longDate(t, instant), time: clockTime(instant), zone: instant.zone });
};

function Row({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 border-t border-line py-2.5 first:border-t-0 first:pt-0 @tiles:flex-row @tiles:items-baseline @tiles:gap-4">
      <dt className="text-meta text-muted @tiles:w-40 @tiles:shrink-0">{label}</dt>
      <dd className="min-w-0 break-words">{value}</dd>
    </div>
  );
}

// What was done about the report, and once it is closed the photos of it.
function Handling({
  tracking,
  photo,
}: {
  readonly tracking: Tracking;
  readonly photo: (proofId: string, alt: string) => ReactNode;
}) {
  const t = useText();
  if (tracking.actions.length === 0 && tracking.proofs.length === 0) return null;
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3">
      <h3 className="font-bold">{t("tracking.handling")}</h3>
      {tracking.actions.length === 0 ? null : (
        <ul className="flex flex-col gap-1">
          {tracking.actions.map((action) => (
            <li key={action} className="flex items-start gap-2">
              <Icon name="check" className="mt-0.5 size-5 text-primary" />
              <span className="min-w-0 break-words">{action}</span>
            </li>
          ))}
        </ul>
      )}
      {tracking.proofs.length === 0 ? null : (
        <ul className="grid grid-cols-2 gap-3">
          {tracking.proofs.map((proof, index) => (
            <li key={proof.proofId} className="flex flex-col gap-1">
              {photo(proof.proofId, t("tracking.proof.alt", { n: index + 1 }))}
              {proof.forwarded ? <span className="text-meta text-muted">{t("tracking.proof.forwarded")}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// The report was set aside as no disaster report; nobody has refused it, and an officer can still take it up.
function Waiting() {
  const t = useText();
  return (
    <li className="stage-line relative flex items-start gap-4 pb-5">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-warn-tint text-warn-icon">
        <Icon name="circleHelp" className="size-5" />
      </span>
      <span className="flex min-w-0 flex-col pt-1">
        <span className="font-semibold">{t("tracking.waiting.title")}</span>
        <span className="text-meta text-muted">{t("tracking.waiting.text")}</span>
      </span>
    </li>
  );
}

// The stages reached and waited for, why a report was set aside, and what was done.
export function ReportStatus({
  tracking,
  photo,
  promise,
  children,
}: {
  readonly tracking: Tracking;
  // How a photo of the work is drawn here.
  readonly photo: (proofId: string, alt: string) => ReactNode;
  // That an officer may still call: said until the report is closed or set aside.
  readonly promise: string;
  readonly children?: ReactNode;
}) {
  const t = useText();
  const at = useAt();
  const ended =
    tracking.rejected !== null ||
    tracking.stages.some((stage) => stage.status === "closed" && stage.reachedAt !== null);
  return (
    <section aria-labelledby="tracking-status" className={cn("@container", REPORT_PART)}>
      <h2 id="tracking-status" className="text-heading">
        {t("tracking.status")}
      </h2>
      <ol className="flex flex-col">
        {/* A report set aside waits for nothing more: its reached stages, then why. */}
        {tracking.stages
          .filter((stage) => stage.reachedAt !== null || tracking.rejected === null)
          .map((stage) => (
            <Fragment key={stage.status}>
              <li className="stage-line relative flex items-start gap-4 pb-5 last:pb-0">
                <span
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-full",
                    stage.reachedAt ? "bg-primary text-on-primary" : "border-2 border-dashed border-control",
                  )}
                >
                  {stage.reachedAt ? <Icon name="check" className="size-4" /> : null}
                </span>
                <span className="flex min-w-0 flex-col pt-1">
                  <span className={stage.reachedAt ? "font-semibold" : "text-muted"}>
                    {t(`stage.long.${stage.status}`)}
                  </span>
                  <span className="text-meta text-muted tabular-nums">
                    {stage.reachedAt ? at(stage.reachedAt) : t("stage.waiting")}
                  </span>
                </span>
              </li>
              {stage.status === "new" && tracking.waiting ? <Waiting /> : null}
            </Fragment>
          ))}
        {tracking.rejected === null ? null : (
          <li className="flex items-start gap-4">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-danger-tint text-danger">
              <Icon name="circleX" className="size-5" />
            </span>
            <span className="flex min-w-0 flex-col pt-1">
              <span className="font-semibold">{t("stage.long.invalid")}</span>
              <span className="text-meta text-muted tabular-nums">{at(tracking.rejected.at)}</span>
              <span className="break-words">{t("tracking.rejected", { reason: tracking.rejected.reason })}</span>
            </span>
          </li>
        )}
      </ol>
      <Handling tracking={tracking} photo={photo} />
      {ended ? null : <p>{promise}</p>}
      {children}
    </section>
  );
}

// What was reported, as anyone with its link may read it.
export function ReportEvent({ tracking }: { readonly tracking: Tracking }) {
  const t = useText();
  const at = useAt();
  const event = tracking.eventTime;
  let eventTime: string | null = null;
  if (event?.kind === "olderThan30Days") eventTime = t("value.eventTime.olderThan30Days");
  else if (event?.kind === "dateOnly")
    eventTime = t("value.eventTime.dateOnly", { date: dateText(t, event.localDate) });
  else if (event)
    eventTime = t("value.eventTime.dateTime", {
      date: dateText(t, event.localDate),
      time: localClockText(event.localTime),
      zone: event.zone,
    });
  const photos = t("tracking.photos", { count: tracking.photoCount });
  // The server of an earlier version, back while this page is open, counts no videos.
  const taken = tracking.videoCount > 0 ? `${photos}, ${t("common.videos", { count: tracking.videoCount })}` : photos;
  return (
    <section aria-labelledby="tracking-event" className={cn("@container", REPORT_PART)}>
      <h2 id="tracking-event" className="text-heading">
        {t("tracking.event")}
      </h2>
      <dl className="flex flex-col">
        <Row label={t("tracking.row.type")} value={t(hazardKey(tracking.hazardType))} />
        {tracking.hazardSubtype ? (
          <Row
            label={t("tracking.row.subtype")}
            value={t(`hazardSubtype.${tracking.hazardType}.${tracking.hazardSubtype}.label`)}
          />
        ) : null}
        <Row
          label={t("tracking.row.place")}
          value={t("tracking.place", {
            village: tracking.place.villageName,
            district: tracking.place.districtName,
            regency: tracking.place.regencyName,
          })}
        />
        {eventTime ? <Row label={t("tracking.row.eventTime")} value={eventTime} /> : null}
        <Row label={t("tracking.row.sentAt")} value={at(tracking.sentAt)} />
        <Row label={t("tracking.row.photos")} value={taken} />
      </dl>
    </section>
  );
}
