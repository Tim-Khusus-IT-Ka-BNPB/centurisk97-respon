import { ActionRow, buttonStyles, FieldError, Icon, useHydrated, useMountFocus } from "@centurisk97/platform/kit";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Form, Link, useNavigate, useNavigation, useNavigationType, useSearchParams } from "react-router";
import type { Card } from "../../../../src/contract/card";
import type { Tracking } from "../../../../src/contract/tracking";
import { qrModules, qrPath } from "../../../../src/domain/qr";
import { cn } from "../../../lib/cn";
import { isLimit, problemOf, problemText } from "../../../lib/envelope";
import { useBusy } from "../../../lib/hooks";
import { whatsappLink } from "../../../lib/numbers";
import { sigapSrc } from "../../../lib/sigap";
import { sigapPose } from "../../../lib/sigapPose";
import { limitText } from "../../../lib/status";
import { useText } from "../../../lib/text";
import { AskCard } from "../AskCard";
import { ImportantNumbers } from "../ImportantNumbers";
import { NationMap } from "../NationMap";
import { FileRefused, FileWords, useReportFiles } from "../ReportFile";
import { StageStepper } from "../StageStepper";
import { headingIdOf, useDraftView, usePostedValue } from "./CardShell";

type SentCardData = Extract<Card, { kind: "sent" }>;

export const trackingPath = (token: string) => `/track#t=${token}`;

// Who to call about the report: its regency's or province's BPBD, or BNPB's 117 when neither has
// a number recorded (K88). A number is never made up.
export function ContactBlock({ contact }: { readonly contact: Tracking["contact"] }) {
  const t = useText();
  const bpbd = contact.level === "national" ? null : contact;
  const phone = bpbd?.phone ?? "117";
  return (
    // The section is the container; its row inside follows the section's width.
    <section aria-labelledby="bpbd-contact" className="@container rounded-dock bg-shoal p-4 md:p-5">
      <div className="flex flex-col gap-4 @tiles:flex-row @tiles:items-center">
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <h3 id="bpbd-contact" className="text-meta font-medium text-muted">
            {t("card.sent.contact.title")}
          </h3>
          <p className="font-bold break-words">
            {contact.level === "national"
              ? t("card.sent.contact.national")
              : t(`card.sent.contact.${contact.level}`, { name: contact.name })}
          </p>
          {/* BNPB's own name carries its number already. */}
          {contact.level === "national" ? (
            <p className="text-meta text-muted">{t("card.sent.contact.missing")}</p>
          ) : contact.messagesOnly ? null : (
            <p className="text-page font-bold tabular-nums">{phone}</p>
          )}
        </div>
        <div className="flex w-full shrink-0 flex-col gap-2 @tiles:w-auto">
          {bpbd?.messagesOnly ? null : (
            <a
              href={`tel:${phone.replace(/[^\d+]/g, "")}`}
              aria-label={t("card.sent.contact.call", { phone })}
              className={buttonStyles({ variant: "primary", size: "main", className: "w-full @tiles:px-6" })}
            >
              <Icon name="phone" />
              {t("card.sent.contact.dial")}
            </a>
          )}
          {bpbd?.whatsapp ? (
            <a
              href={whatsappLink(bpbd.whatsapp)}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonStyles({
                variant: bpbd.messagesOnly ? "primary" : "secondary",
                size: "main",
                className: "w-full px-2 @tiles:px-6",
              })}
            >
              {/* On the narrowest phone its room goes to the number, which then stays on one line. */}
              <Icon name="messageSquare" className="@max-[17rem]:hidden" />
              {t("card.sent.contact.whatsapp", { phone: bpbd.whatsapp })}
            </a>
          ) : null}
        </div>
      </div>
    </section>
  );
}

export function QrCode({ text, label }: { readonly text: string; readonly label: string }) {
  const modules = qrModules(text);
  const size = modules.length + 8;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="aspect-square h-auto w-40 max-w-full rounded-control border border-line bg-white"
    >
      <path d={qrPath(modules)} fill="#000" />
    </svg>
  );
}

// Copies the words of the element named beside it, once the page runs script; with none there is nothing to press.
// Where the browser gives no clipboard they are marked, for its older way of copying or the reader's own, and it says
// copied only when they were.
export function CopyButton({
  from,
  label,
  idle,
  done,
}: {
  // The id of the element whose words are copied.
  readonly from: string;
  readonly label: string;
  readonly idle: string;
  readonly done: string;
}) {
  const hydrated = useHydrated();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={copied ? done : label}
      // Its room is there from the first, so what stands under it stays where a way back leads to.
      className={buttonStyles({
        variant: "secondary",
        size: "min",
        className: hydrated ? undefined : "invisible noscript:hidden",
      })}
      onClick={async () => {
        const words = document.getElementById(from) as HTMLElement;
        try {
          await navigator.clipboard.writeText(words.textContent);
          setCopied(true);
        } catch {
          getSelection()?.selectAllChildren(words);
          setCopied(document.execCommand("copy"));
        }
      }}
    >
      <Icon name={copied ? "check" : "copy"} className="size-5" />
      {copied ? done : idle}
    </button>
  );
}

// The tracking link whole, to select or copy: on another phone it is the only way back to the report.
export function TrackingLinkText({ url, ticketNumber }: { readonly url: string; readonly ticketNumber: string }) {
  const t = useText();
  return (
    <div className="flex w-full flex-col items-start gap-2">
      <p
        id="tracking-link"
        data-testid="tracking-link"
        className="w-full rounded-control border border-line bg-surface px-3 py-2 font-mono text-meta break-all select-all"
      >
        {url}
      </p>
      <CopyButton
        from="tracking-link"
        label={t("card.sent.link.copyLabel", { ticketNumber })}
        idle={t("card.sent.link.copy")}
        done={t("card.sent.link.copied")}
      />
    </div>
  );
}

// Right after "Kirim" (K81): thanks by name with the ticket number; a tap anywhere asks for a
// rating, and a rating or "Lewati" closes it. It shows until the report is rated or skipped. A
// rating refused or lost on the way says so here, over the page that would say it. Links and a
// form, so it works with no script.
function ThankYou({ card }: { readonly card: SentCardData }) {
  const t = useText();
  const { draft, turnKey, envelope, networkLost } = useDraftView();
  const pose = sigapPose(draft);
  const [search] = useSearchParams();
  const rating = search.has("rate");
  const navigate = useNavigate();
  // Drawn open for a page with no script; the browser's own way then keeps the keyboard and a screen reader inside it.
  const over = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (typeof over.current?.showModal !== "function") return;
    over.current.removeAttribute("open");
    over.current.showModal();
  }, []);
  // The whole of the thanks is one way on, so that takes the focus: a heading inside it would send the next Tab behind.
  const onward = useMountFocus<HTMLAnchorElement>(!rating);
  const question = useMountFocus<HTMLHeadingElement>(rating);
  const problem = problemOf(envelope, "rating");
  const sending = useNavigation().state !== "idle";
  return (
    <dialog
      ref={over}
      open
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="thanks-title"
      onCancel={(event) => {
        event.preventDefault();
        navigate("?lewati", { replace: true, preventScrollReset: true });
      }}
      className="fixed inset-0 z-50 m-0 flex size-full max-h-none max-w-none items-center-safe justify-center overflow-y-auto navy p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] text-on-hero"
    >
      <NationMap className="pointer-events-none absolute inset-x-0 bottom-[6%] opacity-50 md:opacity-20" />
      {rating ? (
        <Form
          method="post"
          replace
          preventScrollReset
          className="relative flex w-full max-w-md flex-col items-center gap-5 text-center"
        >
          <input type="hidden" name="action" value="rate" />
          <input type="hidden" name="ticketNumber" value={card.ticketNumber} />
          <input type="hidden" name="turnKey" value={turnKey} />
          <h2 id="thanks-title" ref={question} tabIndex={-1} autoFocus className="text-card font-bold text-balance">
            {t("card.sent.rate.question")}
          </h2>
          <div className="grid w-full grid-cols-5 gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <RateButton key={n} n={n} />
            ))}
          </div>
          <p className="flex w-full justify-between text-meta">
            <span>{t("card.sent.rate.low")}</span>
            <span>{t("card.sent.rate.high")}</span>
          </p>
          <FieldError id="rating" error={problemText(t, problem)} />
          {networkLost || (envelope !== null && problem === null) ? (
            // Not said of a number on its way; its room stays.
            <p role="alert" className={sending ? "invisible" : undefined}>
              {envelope !== null && isLimit(envelope) ? limitText(t, envelope, Date.now()) : t("card.sent.rate.failed")}
            </p>
          ) : null}
          <Link
            to="?lewati"
            replace
            preventScrollReset
            className="inline-flex min-h-target-min min-w-target-min items-center justify-center px-3 font-semibold text-on-hero"
          >
            {t("card.sent.rate.skip")}
          </Link>
        </Form>
      ) : (
        <Link
          ref={onward}
          autoFocus
          to="?rate"
          replace
          preventScrollReset
          // The words say anywhere, so it takes a press on the whole screen.
          className="group/onward relative flex min-h-full w-full max-w-md flex-col items-center justify-center gap-4 text-center no-underline outline-none before:fixed before:inset-0"
        >
          <span className="relative flex size-44 items-end justify-center">
            <span aria-hidden="true" className="absolute inset-x-4 bottom-1 h-6 rounded-full bg-black/25 blur-md" />
            <img
              // His thumb is up, unless the report says people are hurt.
              src={sigapSrc(pose === "tablet" ? "jempol" : pose)}
              alt=""
              width={640}
              height={640}
              className="relative size-44 motion-safe:animate-rise"
            />
            <span className="absolute end-2 top-4 flex size-10 items-center justify-center rounded-full bg-accent text-on-accent shadow-float">
              <Icon name="check" className="size-6" />
            </span>
          </span>
          <span className="pt-2 text-on-hero-muted">{t("card.sent.thanks.label")}</span>
          <h2 id="thanks-title" className="max-w-full text-display text-balance wrap-anywhere">
            {t("card.sent.thanks.title", { firstName: card.firstName })}
          </h2>
          <span className="my-1 flex flex-col gap-1">
            <span className="text-on-hero-muted">{t("card.sent.thanks.ticket")}</span>
            <span className="text-ticket font-bold tabular-nums wrap-anywhere">{card.ticketNumber}</span>
          </span>
          <span className="max-w-[34ch] text-balance text-on-hero-muted">{t("card.sent.contactPromise")}</span>
          <span
            className={buttonStyles({
              variant: "accent",
              size: "main",
              className:
                "mt-4 px-6 group-focus-visible/onward:outline-3 group-focus-visible/onward:outline-offset-3 group-focus-visible/onward:outline-(--focus)",
            })}
          >
            {t("card.sent.thanks.next")}
          </span>
        </Link>
      )}
    </dialog>
  );
}

function RateButton({ n }: { readonly n: number }) {
  const t = useText();
  const busy = useBusy(String(n), "rating");
  const sending = useNavigation().state !== "idle";
  const unsent = usePostedValue("rating", null) === String(n);
  // The one pressed stands out from the press on, and still does when it did not go, until another is pressed.
  const picked = busy || (unsent && !sending);
  return (
    <button
      type="submit"
      name="rating"
      value={n}
      aria-label={t("card.sent.rate.choice", { n })}
      aria-disabled={busy ? true : undefined}
      onClick={(event) => busy && event.preventDefault()}
      className={cn(
        "flex min-h-target-main min-w-0 items-center justify-center rounded-control border-2 border-on-hero-muted/60 text-card font-bold tabular-nums",
        picked ? "bg-on-hero text-hero" : "hover:bg-on-hero/12",
      )}
    >
      {n}
    </button>
  );
}

// The ticket card (K18, K88): the number to keep, the tracking link to keep and its QR code, the
// stages, the report's files, who to call, and a new report; the numbers to call follow it. It
// promises only what is done now: received, tracked, and contact by staff, who see the report and
// its number on the desk.
export function TicketCard({ card }: { readonly card: SentCardData }) {
  const t = useText();
  const { draft, origin } = useDraftView();
  const [search] = useSearchParams();
  const thanking = card.rating === null && !search.has("lewati");
  // Back from the report or its tracking page leads to where the card was left, not to its heading.
  const drawn = useHydrated();
  const [back] = useState(useNavigationType() === "POP" && drawn && !thanking);
  const headingId = headingIdOf(card);
  useEffect(() => {
    if (back) document.getElementById(headingId)?.focus({ preventScroll: true });
  }, [back, headingId]);
  const files = useReportFiles();
  const link = trackingPath(card.trackingToken);
  const url = `${origin}${link}`;
  const file = (format: "pdf" | "docx") => (
    <a
      href={`/reports/${card.ticketNumber}/v1.${format}`}
      {...files.button(format)}
      className={buttonStyles({ variant: "secondary", size: "main", className: "flex-auto px-3 @actions:flex-none" })}
    >
      <FileWords busy={files.busy(format)}>{t(`card.sent.download.${format}`)}</FileWords>
    </a>
  );
  return (
    <>
      {thanking ? <ThankYou card={card} /> : null}
      <AskCard
        // Drawn behind the thanks, it arrives once they are gone, and is then read from its heading.
        key={String(thanking)}
        headingId={headingId}
        title={t("card.sent.heading")}
        lead={t("card.sent.contactPromise")}
        pose={sigapPose(draft)}
        focusHeading={!thanking && !back}
        inert={thanking}
        data-card-kind={card.kind}
        data-card-id={card.cardId}
      >
        {card.rating === null ? null : (
          <p className="flex items-center gap-2 text-meta text-muted">
            <Icon name="circleCheck" className="size-5 shrink-0 text-primary" />
            {t("card.sent.rate.choice", { n: card.rating })}
          </p>
        )}
        {/* Wide: the ticket and its link on the left, the QR on the right. */}
        <div className="grid gap-5 @split:grid-cols-[minmax(0,1fr)_14rem] @split:gap-8">
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-meta text-muted">{t("card.sent.number")}</span>
              <p className="flex flex-wrap items-center gap-3">
                {/* The largest letters break it anywhere: its hyphens alone leave a part wider than a small phone. */}
                <span
                  id="ticket-number"
                  data-testid="ticket-number"
                  className="min-w-0 text-ticket font-bold tabular-nums wrap-anywhere"
                >
                  {card.ticketNumber}
                </span>
                <CopyButton
                  from="ticket-number"
                  label={t("card.sent.copyLabel", { ticketNumber: card.ticketNumber })}
                  idle={t("card.sent.copy")}
                  done={t("card.sent.copied")}
                />
              </p>
            </div>
            <section aria-labelledby="sent-link" className="flex flex-col items-start gap-2 rounded-dock bg-shoal p-4">
              <h3 id="sent-link" className="flex items-center gap-2 font-bold">
                <Icon name="link" className="size-5 text-primary" />
                {t("card.sent.link.title")}
              </h3>
              <p className="text-meta">{t("card.sent.link.keep")}</p>
              <TrackingLinkText url={url} ticketNumber={card.ticketNumber} />
            </section>
          </div>
          <figure className="flex flex-col items-start gap-2 @split:border-s @split:border-line @split:ps-8">
            <QrCode text={url} label={t("card.sent.qr", { ticketNumber: card.ticketNumber })} />
            <figcaption className="text-meta text-muted">{t("card.sent.qrHint")}</figcaption>
          </figure>
        </div>
        {card.tracking.rejected === null ? (
          <StageStepper
            label={t("card.sent.stages")}
            stages={card.tracking.stages.map((stage) => ({ status: stage.status, reached: stage.reachedAt !== null }))}
          />
        ) : (
          <p className="flex items-start gap-2">
            <Icon name="circleX" className="mt-0.5 text-danger" />
            <span className="flex min-w-0 flex-col">
              <span className="font-semibold">{t("stage.long.invalid")}</span>
              <span className="break-words">{t("tracking.rejected", { reason: card.tracking.rejected.reason })}</span>
            </span>
          </p>
        )}
        <ActionRow>
          <Link
            to={`/reports/${card.ticketNumber}`}
            className={buttonStyles({
              variant: "accent",
              size: "main",
              className: "@actions:min-w-[12rem] @actions:flex-1",
            })}
          >
            {t("card.sent.open")}
          </Link>
          <a href={link} className={buttonStyles({ variant: "secondary", size: "main", className: "@actions:px-6" })}>
            {t("card.sent.track")}
          </a>
          <div className="flex flex-wrap gap-2">
            {file("pdf")}
            {file("docx")}
          </div>
        </ActionRow>
        {files.refused ? (
          <div className="@actions:w-80 @actions:self-end">
            <FileRefused id="sent-files" refused={files.refused} words={t("version.refused")} />
          </div>
        ) : null}
        <ContactBlock contact={card.tracking.contact} />
        <Link to="/report" className={buttonStyles({ variant: "secondary", size: "main", className: "w-full" })}>
          <Icon name="plus" />
          {t("card.sent.new")}
        </Link>
      </AskCard>
      <div className="contents" inert={thanking}>
        <ImportantNumbers nearest={card.nearest} />
      </div>
    </>
  );
}
