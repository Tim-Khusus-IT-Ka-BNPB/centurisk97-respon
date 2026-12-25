import { Button, buttonStyles, Icon, Notice, StatusRegion, useHydrated } from "@centurisk97/platform/kit";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { Tracked } from "../../../src/contract/tracking";
import { hazardKey } from "../../../src/copy/hazardKey";
import type { Text } from "../../../src/copy/text";
import { clockTime, type Instant, longDate } from "../../../src/copy/time";
import { postForFile, postJson } from "../../lib/clientApi";
import { cn } from "../../lib/cn";
import { COLUMN, REPORT_PART } from "../../lib/look";
import { isLost, withinTimeout } from "../../lib/network";
import { useText } from "../../lib/text";
import { keepLink, keptLink } from "../../lib/trackedLink";
import { ContactBlock } from "./cards/TicketCards";
import { NumberLines } from "./NumberLines";
import { TitleBand } from "./PageBanner";
import { ReportEvent, ReportStatus } from "./ReportProgress";
import { SavedNotice } from "./SavedNotice";

// A read that brought no report, though there may be one.
type Unread =
  | { readonly kind: "limit"; readonly limit: number; readonly minutes: number }
  | { readonly kind: "unavailable" };
type TrackingState =
  | { readonly kind: "loading" }
  // Stale: the last read failed so; the report shown is the one read before, with its note.
  | { readonly kind: "ok"; readonly tracking: Tracked; readonly stale?: Unread }
  | { readonly kind: "notFound" }
  | Unread;

const REFRESH_MS = 30_000;

// The token from the link's fragment ("#t=..."), which never reaches the server in an address.
const tokenOf = (hash: string): string => new URLSearchParams(hash.replace(/^#/, "")).get("t") ?? "";

// One read of the report. The token goes in the body of a POST.
async function readTracking(token: string): Promise<TrackingState> {
  const answer = await withinTimeout(postJson<Tracked>("/tracking", { token }));
  if (isLost(answer) || answer.kind === "unreachable") return { kind: "unavailable" };
  if (answer.kind === "ok") return { kind: "ok", tracking: answer.body };
  // A token no report has, or one no link could carry (refused as malformed), is not found.
  if (answer.status === 404 || answer.status === 400) return { kind: "notFound" };
  if (answer.status !== 429) return { kind: "unavailable" };
  const { error, retryAt } = answer.envelope;
  const retryMs = retryAt ? Date.parse(retryAt.utc) - Date.now() : 0;
  return { kind: "limit", limit: Number(error.params.limit), minutes: Math.max(1, Math.ceil(retryMs / 60_000)) };
}

// Reads the report on arrival and every 30 seconds while the tab is in view; a retry, or another link pasted over this
// one, reads it at once. An address with no link in it, where this tab opened none before, names no report: nothing is
// asked. A retry is told on its button while it reads, and as failed once it has.
function useTracking(): {
  readonly state: TrackingState;
  readonly retried: "reading" | "failed" | null;
  readonly retry: () => void;
} {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [state, setState] = useState<TrackingState>({ kind: "loading" });
  const [retried, setRetried] = useState<"reading" | "failed" | null>(null);
  const [round, setRound] = useState(0);
  // The link whose report is on screen, or on its way there.
  const shownOf = useRef(hash);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a retry raises the round, so the report is read again
  useEffect(() => {
    const token = tokenOf(hash);
    if (token === "") {
      const kept = keptLink();
      if (kept === null) setState({ kind: "notFound" });
      else navigate({ hash: kept }, { replace: true, preventScrollReset: true });
      return;
    }
    keepLink(hash);
    if (shownOf.current !== hash) {
      setState({ kind: "loading" });
      setRetried(null);
    }
    shownOf.current = hash;
    let live = true;
    const read = async () => {
      if (document.visibilityState === "hidden") return;
      const next = await readTracking(token);
      if (!live) return;
      // One failed read never takes a report off the screen.
      const failed = next.kind === "unavailable" || next.kind === "limit";
      setState((shown) => (failed && shown.kind === "ok" ? { ...shown, stale: next } : next));
      setRetried((was) => (failed && was !== null ? "failed" : null));
    };
    void read();
    const timer = setInterval(read, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [hash, round, navigate]);
  const retry = () => {
    setRetried("reading");
    setRound((count) => count + 1);
  };
  return { state, retried, retry };
}

// A photo of the work. The link's secret goes in the body, so the photo has no address to share.
function Proof({ proofId, alt }: { readonly proofId: string; readonly alt: string }) {
  const t = useText();
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url: string | null = null;
    let live = true;
    postForFile("/tracking/photos", { token: tokenOf(window.location.hash), proofId }).then((answer) => {
      if (!live) return;
      if (answer.kind !== "ok") {
        setFailed(true);
        return;
      }
      url = URL.createObjectURL(answer.body);
      setSrc(url);
    });
    return () => {
      live = false;
      if (url !== null) URL.revokeObjectURL(url);
    };
  }, [proofId]);
  if (failed) return <p className="text-meta text-muted">{t("tracking.proof.unavailable")}</p>;
  return src === null ? (
    <span aria-hidden="true" className="block aspect-[4/3] w-full rounded-control bg-sunken" />
  ) : (
    <img src={src} alt={alt} className="aspect-[4/3] w-full rounded-control bg-sunken object-cover" />
  );
}

// What staff answered the reporter, newest first, never who wrote it.
function Replies({ replies }: { readonly replies: Tracked["replies"] }) {
  const t = useText();
  if (replies.length === 0) return null;
  return (
    <section aria-labelledby="tracking-replies" className={REPORT_PART}>
      <h2 id="tracking-replies" className="text-heading">
        {t("tracking.replies")}
      </h2>
      <ol className="flex flex-col gap-3">
        {replies.map((one, index) => (
          // Two replies may share a time and words, so their order is their key.
          // biome-ignore lint/suspicious/noArrayIndexKey: the list is read whole each time and never reordered
          <li key={index} className="flex flex-col gap-1">
            <span className="text-meta text-muted tabular-nums">
              {t("stage.reachedAt", { date: longDate(t, one.at), time: clockTime(one.at), zone: one.at.zone })}
            </span>
            <p className="rounded-control bg-shoal px-3 py-2 break-words whitespace-pre-line">{one.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

// How far the report has come: the last stage reached, or set aside.
const standing = ({ rejected, stages }: Tracked) =>
  rejected === null ? stages.findLast((stage) => stage.reachedAt !== null)?.status : "invalid";

// What a read brought that the one before did not have: a new stage by its name, and staff's words.
function newsSince(t: Text, before: Tracked, now: Tracked): string {
  const replies = now.replies.filter(
    ({ text, at }) => !before.replies.some((one) => one.text === text && one.at.utc === at.utc),
  );
  return [
    ...(standing(now) === standing(before) ? [] : [t(`stage.long.${standing(now)}`)]),
    ...replies.map(({ text }) => `${t("tracking.replies")}: ${text}`),
  ].join(". ");
}

// The page renews itself: what is new is read out too, in its own time, for one who does not see it come in.
function Renewed({ tracking }: { readonly tracking: Tracked }) {
  const t = useText();
  const [read, setRead] = useState({ tracking, news: "" });
  if (read.tracking !== tracking) setRead({ tracking, news: newsSince(t, read.tracking, tracking) || read.news });
  return <StatusRegion message={read.news} />;
}

function TrackingView({ tracking }: { readonly tracking: Tracked }) {
  const t = useText();
  return (
    <div className="grid gap-8 md:gap-10 lg:grid-cols-2 lg:items-start lg:gap-x-12">
      <Renewed tracking={tracking} />
      {/* Nothing stands between the first part and the band, so it has no line at any width. */}
      <div className="flex min-w-0 flex-col gap-8 *:first:border-t-0 *:first:pt-0 md:gap-10">
        <ReportStatus
          tracking={tracking}
          photo={(proofId, alt) => <Proof proofId={proofId} alt={alt} />}
          promise={t("tracking.contactPromise")}
        >
          <p className="text-meta text-muted">{t("tracking.updated")}</p>
        </ReportStatus>
        <Replies replies={tracking.replies} />
      </div>
      <div className="flex min-w-0 flex-col gap-8 md:gap-10">
        <ReportEvent tracking={tracking} />
        <ContactBlock contact={tracking.contact} />
      </div>
    </div>
  );
}

// No report at this address: no link, or one expired or mistyped. The way on is the full link, or
// this phone's own list.
function NotFound() {
  const t = useText();
  return (
    <div className="flex w-full flex-col gap-3 md:w-auto md:flex-row md:flex-wrap">
      <Link to="/reports" className={buttonStyles({ variant: "primary", size: "main", className: "md:px-6" })}>
        <Icon name="inbox" />
        {t("tracking.openReports")}
      </Link>
      <Link to="/" className={buttonStyles({ size: "main", className: "wrap-anywhere md:px-6" })}>
        {t("tracking.back")}
      </Link>
    </div>
  );
}

// Too many reads from this network. Told aloud as it comes, and not again as its minutes go down with each read.
function Limited({ limit, minutes }: { readonly limit: number; readonly minutes: number }) {
  const t = useText();
  const [told, setTold] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setTold(true), 1000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Notice kind="limit">
      <p role={told ? undefined : "alert"}>{t("tracking.limit", { limit, minutes })}</p>
    </Notice>
  );
}

// The note that the report cannot be reached goes once it is: the keyboard, if it stood on the note's button, goes on to
// what the page now holds.
const PAGE = "tracking-page";
const handOn = (note: HTMLDivElement) => () => {
  if (note.contains(document.activeElement)) document.getElementById(PAGE)?.focus({ preventScroll: true });
};

// The tracking page (`/track`): anyone with the link, no sign-in. Never the reporter's name or
// number, the coordinates, or RT and RW. A report that cannot be reached now is never said to be
// not found.
export function TrackingScreen({ savedAt }: { readonly savedAt: Instant }) {
  const t = useText();
  const { state, retried, retry } = useTracking();
  const unread = state.kind === "ok" ? state.stale : state;
  const unreachable = unread?.kind === "unavailable";
  // With no script nothing will load: the page names itself, and the noscript line says why.
  const reading = useHydrated() && state.kind === "loading";
  const found = state.kind === "ok" ? state.tracking : null;
  return (
    <>
      <TitleBand
        // A read that failed or waits names the page, never a loading that is not happening.
        title={
          found?.ticketNumber ??
          t(state.kind === "notFound" ? "tracking.notFound" : reading ? "tracking.loading" : "tracking.eyebrow")
        }
        lead={
          found
            ? t("ownReport.lead", { hazard: hazardKey(found.hazardType), village: found.place.villageName })
            : state.kind === "notFound"
              ? t("tracking.notFoundHint")
              : null
        }
        above={found || reading ? <p className="text-on-hero-muted">{t("tracking.eyebrow")}</p> : null}
      />
      <div
        id={PAGE}
        tabIndex={-1}
        className={cn(COLUMN, "flex flex-col gap-8 pt-2 pb-8 outline-none md:gap-10 md:pt-4 md:pb-10")}
      >
        {/* The page kept for no signal holds no report: its saved time matters only beside the note
          that the report cannot be reached. */}
        <SavedNotice savedAt={savedAt} when={unreachable} />
        {state.kind === "notFound" ? <NotFound /> : null}
        <noscript>
          <Notice kind="info">
            <p>{t("tracking.noscript")}</p>
            <a href="/reports" className="self-start font-semibold underline">
              {t("tracking.openReports")}
            </a>
          </Notice>
        </noscript>
        {unread?.kind === "limit" ? <Limited limit={unread.limit} minutes={unread.minutes} /> : null}
        {unreachable ? (
          <Notice kind="danger">
            <p>{t("tracking.unavailable")}</p>
            <div ref={handOn} className="flex flex-col items-start gap-2">
              {retried === "failed" ? <p role="alert">{t("tracking.still")}</p> : null}
              <Button type="button" onClick={retry} busyLabel={retried === "reading" ? t("tracking.loading") : null}>
                <Icon name="rotateCw" className="size-5" />
                {t("failed.reload")}
              </Button>
            </div>
          </Notice>
        ) : null}
        {state.kind === "ok" ? <TrackingView tracking={state.tracking} /> : null}
        <section aria-labelledby="tracking-help" className="flex flex-col gap-4">
          <h2 id="tracking-help" className="text-heading">
            {t("tracking.help")}
          </h2>
          <NumberLines
            size="small"
            className="lg:grid-cols-3"
            rows={["112", "117", "113"].map((number) => ({ number, label: t(`tracking.call${number}`) }))}
          />
        </section>
        <p className="text-meta text-muted">{t("tracking.footer")}</p>
        {state.kind === "notFound" ? null : (
          <Link to="/" className={buttonStyles({ variant: "link", className: "-ms-2 self-start wrap-anywhere" })}>
            {t("tracking.back")}
          </Link>
        )}
      </div>
    </>
  );
}
