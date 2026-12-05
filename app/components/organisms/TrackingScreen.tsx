import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { Tracked } from "../../../src/contract/tracking";
import { clockTime, type Instant, longDate } from "../../../src/copy/time";
import { postForFile, postJson } from "../../lib/clientApi";
import { useHydrated } from "../../lib/hooks";
import { useText } from "../../lib/text";
import { buttonStyles } from "../atoms/Button";
import { Icon } from "../atoms/Icon";
import { CallRow } from "../molecules/CallRow";
import { Notice } from "../molecules/Notice";
import { SavedNotice } from "../molecules/SavedNotice";
import { ContactBlock } from "./cards/TicketCards";
import { ReportEvent, ReportStatus } from "./ReportProgress";

type TrackingState =
  | { readonly kind: "loading" }
  // Stale: the last read failed; the report shown is the one read before, with the unreachable note.
  | { readonly kind: "ok"; readonly tracking: Tracked; readonly stale?: boolean }
  | { readonly kind: "notFound" }
  | { readonly kind: "limit"; readonly limit: number; readonly minutes: number }
  | { readonly kind: "unavailable" };

const REFRESH_MS = 30_000;

// The token from the link's fragment ("#t=..."), which never reaches the server in an address.
const tokenOf = (hash: string): string => new URLSearchParams(hash.replace(/^#/, "")).get("t") ?? "";

// One read of the report. The token goes in the body of a POST.
async function readTracking(token: string): Promise<TrackingState> {
  const answer = await postJson<Tracked>("/tracking", { token });
  if (answer.kind === "ok") return { kind: "ok", tracking: answer.body };
  if (answer.kind === "unreachable") return { kind: "unavailable" };
  // A token no report has, or one no link could carry (refused as malformed), is not found.
  if (answer.status === 404 || answer.status === 400) return { kind: "notFound" };
  if (answer.status !== 429) return { kind: "unavailable" };
  const { error, retryAt } = answer.envelope;
  const retryMs = retryAt ? Date.parse(retryAt.utc) - Date.now() : 0;
  return { kind: "limit", limit: Number(error.params.limit), minutes: Math.max(1, Math.ceil(retryMs / 60_000)) };
}

// Reads the report on arrival and every 30 seconds while the tab is in view; a retry reads it at once.
// An address with no link in it names no report: nothing is asked.
function useTracking(): { readonly state: TrackingState; readonly retry: () => void } {
  const [state, setState] = useState<TrackingState>({ kind: "loading" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    const token = tokenOf(window.location.hash);
    if (token === "") {
      setState({ kind: "notFound" });
      return;
    }
    // A retry says it is reading again, unless a report is on screen: that stays while it is read.
    if (round > 0) setState((shown) => (shown.kind === "ok" ? shown : { kind: "loading" }));
    let live = true;
    const read = async () => {
      if (document.visibilityState === "hidden") return;
      const next = await readTracking(token);
      // One failed read never takes a report off the screen.
      if (live)
        setState((shown) => (next.kind === "unavailable" && shown.kind === "ok" ? { ...shown, stale: true } : next));
    };
    void read();
    const timer = setInterval(read, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [round]);
  return { state, retry: () => setRound((count) => count + 1) };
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
    <section aria-labelledby="tracking-replies" className="flex flex-col gap-3 card-surface p-4 md:p-5">
      <h2 id="tracking-replies" className="text-card font-bold">
        {t("tracking.replies")}
      </h2>
      <ol className="flex flex-col gap-3">
        {replies.map((one, index) => (
          // Two replies may share a time and words, so their order is their key.
          // biome-ignore lint/suspicious/noArrayIndexKey: the list is read whole each time and never reordered
          <li key={index} className="flex flex-col gap-1">
            <span className="text-meta text-muted tabular-nums">
              {t("stage.reachedAt", { date: longDate(one.at), time: clockTime(one.at), zone: one.at.zone })}
            </span>
            <p className="rounded-control bg-selected px-3 py-2 break-words whitespace-pre-line">{one.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function TrackingView({ tracking }: { readonly tracking: Tracked }) {
  const t = useText();
  return (
    <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
      <div className="flex flex-col gap-6">
        <ReportStatus tracking={tracking} photo={(proofId, alt) => <Proof proofId={proofId} alt={alt} />}>
          <p>{t("tracking.contactPromise")}</p>
          <p className="text-meta text-muted">{t("tracking.updated")}</p>
        </ReportStatus>
        <Replies replies={tracking.replies} />
      </div>
      <div className="flex flex-col gap-6">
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
    <section className="flex flex-col items-start gap-4 card-surface p-6 md:p-8">
      <span className="grid size-12 place-items-center rounded-control bg-sunken text-ink">
        <Icon name="link" />
      </span>
      <h1 className="text-page font-bold">{t("tracking.notFound")}</h1>
      <p className="max-w-[60ch] text-muted">{t("tracking.notFoundHint")}</p>
      <div className="flex w-full flex-col gap-3 md:w-auto md:flex-row md:flex-wrap">
        <Link to="/reports" className={buttonStyles({ variant: "primary", className: "w-full md:w-auto" })}>
          <Icon name="inbox" />
          {t("tracking.openReports")}
        </Link>
        <Link to="/" className={buttonStyles({ variant: "secondary", className: "w-full md:w-auto" })}>
          {t("tracking.back")}
        </Link>
      </div>
    </section>
  );
}

// The tracking page (`/track`): anyone with the link, no sign-in. Never the reporter's name or
// number, the coordinates, or RT and RW. A report that cannot be reached now is never said to be
// not found.
export function TrackingScreen({ savedAt }: { readonly savedAt: Instant }) {
  const t = useText();
  const { state, retry } = useTracking();
  const unreachable = state.kind === "unavailable" || (state.kind === "ok" && state.stale === true);
  // With no script nothing will load: the page names itself, and the noscript line says why.
  const reading = useHydrated() && state.kind === "loading";
  return (
    <div className="flex flex-col gap-6">
      {/* The page kept for no signal holds no report: its saved time matters only beside the note
          that the report cannot be reached. */}
      <SavedNotice savedAt={savedAt} when={unreachable} />
      {state.kind === "notFound" ? (
        <NotFound />
      ) : (
        <header className="flex flex-col gap-1">
          {/* A read that failed or waits names the page, never a loading that is not happening. */}
          {state.kind === "ok" || reading ? <p className="text-muted">{t("tracking.eyebrow")}</p> : null}
          <h1 className="text-display font-bold tabular-nums break-words">
            {state.kind === "ok"
              ? state.tracking.ticketNumber
              : reading
                ? t("tracking.loading")
                : t("tracking.eyebrow")}
          </h1>
        </header>
      )}
      <noscript>
        <Notice kind="info">
          <p>{t("tracking.noscript")}</p>
          <a href="/reports" className="self-start font-semibold underline">
            {t("tracking.openReports")}
          </a>
        </Notice>
      </noscript>
      {state.kind === "limit" ? (
        <Notice kind="limit">{t("tracking.limit", { limit: state.limit, minutes: state.minutes })}</Notice>
      ) : null}
      {unreachable ? (
        <Notice kind="danger">
          <p>{t("tracking.unavailable")}</p>
          <button type="button" onClick={retry} className={buttonStyles({ className: "self-start" })}>
            <Icon name="rotateCw" className="size-5" />
            {t("tracking.retry")}
          </button>
        </Notice>
      ) : null}
      {state.kind === "ok" ? <TrackingView tracking={state.tracking} /> : null}
      <section aria-labelledby="tracking-help" className="flex flex-col gap-3 card-surface p-4 md:p-5">
        <h2 id="tracking-help" className="text-card font-bold">
          {t("tracking.help")}
        </h2>
        <ul className="grid gap-3 sm:grid-cols-3">
          {(["112", "117", "113"] as const).map((number) => (
            <li key={number} className="flex min-w-0">
              <CallRow number={number} label={t(`tracking.call${number}`)} first={number === "112"} />
            </li>
          ))}
        </ul>
      </section>
      <p className="text-meta text-muted">{t("tracking.footer")}</p>
      {state.kind === "notFound" ? null : (
        <Link to="/" className={buttonStyles({ variant: "link", className: "-ms-2 self-start" })}>
          {t("tracking.back")}
        </Link>
      )}
    </div>
  );
}
