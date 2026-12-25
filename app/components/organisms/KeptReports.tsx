import { ActionRow, Button, Icon, Notice } from "@centurisk97/platform/kit";
import { useLayoutEffect, useState } from "react";
import { useRevalidator } from "react-router";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import type { Text } from "../../../src/copy/text";
import { clockTime, type Instant, longDate } from "../../../src/copy/time";
import { useFocusOnChange, useOnline } from "../../lib/hooks";
import {
  type DeskAnswer,
  goesByItself,
  hasNoSender,
  hasTime,
  isStored,
  type OfflineReport,
  postKept,
  postKeptPhoto,
  removeReport,
  sendKept,
  waitingReports,
  watchKept,
  whyItWaits,
} from "../../lib/offline";
import { limitText } from "../../lib/status";
import { useText } from "../../lib/text";

// A press of "Kirim sekarang" shows for at least this long: with no way out it fails before anyone could see it.
export const PRESS_MS = 600;

// Why a kept report still waits: no signal, a full network or service, or the limit the service named. One the phone
// would not store goes only from the page that is open.
export function waitingText(t: Text, online: boolean, limit: ErrorEnvelope | null, clientId: string): string {
  if (limit !== null) return limitText(t, limit, Date.now());
  if (!isStored(clientId)) return t("emergency.offline.unstored");
  return t(online ? "emergency.offline.waiting" : "emergency.offline.kept");
}

// The desk turned a point down, and why.
export function TurnedDown({ envelope }: { readonly envelope: ErrorEnvelope }) {
  const t = useText();
  const [field] = envelope.fields;
  return (
    <Notice kind={field ? "error" : "limit"}>
      {/* The kit's notice speaks for an error alone. */}
      <p role={field ? undefined : "alert"}>
        {field ? t(field.copyKey, field.params) : limitText(t, envelope, Date.now())}
      </p>
    </Notice>
  );
}

// The way to take a kept report off this phone, asked once more in its place. Whether it was taken off: the desk may
// have it by now.
export function RemoveKept({
  clientId,
  onAnswer,
}: {
  readonly clientId: string;
  readonly onAnswer: (removed: boolean) => void;
}) {
  const t = useText();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const button = `remove-${clientId}`;
  const question = `${button}-ask`;
  useFocusOnChange(asking ? question : button, asking);
  if (!asking)
    return (
      <Button id={button} type="button" variant="quiet" className="self-start" onClick={() => setAsking(true)}>
        {t("emergency.kept.remove")}
      </Button>
    );
  const remove = async () => {
    setBusy(true);
    const gone = await removeReport(clientId);
    setBusy(false);
    onAnswer(gone);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: two buttons under their question, no field of a form.
    <div role="group" aria-labelledby={question} className="flex flex-col gap-3">
      {/* It takes at least the pressed button's room, so a second tap of the same press lands on no button. */}
      <p id={question} tabIndex={-1} className="flex min-h-target items-center font-semibold">
        {t("emergency.kept.removeAsk")}
      </p>
      <ActionRow>
        <Button type="button" busyLabel={busy ? t("emergency.busy") : null} onClick={() => void remove()}>
          {t("emergency.kept.removeYes")}
        </Button>
        <Button type="button" onClick={() => setAsking(false)}>
          {t("emergency.kept.removeNo")}
        </Button>
      </ActionRow>
    </div>
  );
}

// The phone's own clock, in the zone it is set to; one set to no zone of Indonesia is told in WIB.
function savedAt(ms: number): Instant {
  const east = -new Date(ms).getTimezoneOffset();
  return { utc: new Date(ms).toISOString(), zone: east === 480 ? "WITA" : east === 540 ? "WIT" : "WIB" };
}

function KeptReport({
  report,
  onGone,
}: {
  readonly report: OfflineReport;
  // A press made it go: sent, or asked to be taken off this phone, with whether it was.
  readonly onGone: (removed?: boolean) => void;
}) {
  const t = useText();
  const online = useOnline();
  const { revalidate } = useRevalidator();
  const [trying, setTrying] = useState(false);
  const [failed, setFailed] = useState<{ readonly limit: ErrorEnvelope | null; readonly tries: number } | null>(null);
  // One kept too long to go by itself says so until it was tried: from then on it goes like any other.
  const [asks] = useState(!goesByItself(report));
  const heading = `kept-${report.clientId}`;
  // The button pressed goes when the desk turns it down: the focus goes to why.
  const why = `${heading}-why`;
  const [turnedDown, setTurnedDown] = useState(0);
  useFocusOnChange(why, turnedDown);
  const at = savedAt(report.takenAtMs);
  // Told before any press: until its number is on this phone again, none gets it through.
  const noSender = hasNoSender(report.clientId);
  const sendNow = async () => {
    setTrying(true);
    const [run] = await Promise.all([
      sendKept(postKept, postKeptPhoto, report.clientId),
      new Promise((resolve) => setTimeout(resolve, PRESS_MS)),
    ]);
    setTrying(false);
    const left = waitingReports().find((one) => one.clientId === report.clientId);
    if (left?.refused) return setTurnedDown((count) => count + 1);
    if (left) return setFailed((last) => ({ limit: whyItWaits(report.clientId), tries: (last?.tries ?? 0) + 1 }));
    onGone();
    // Laporan saya lists it from here on.
    if (run.sent.length > 0) void revalidate();
  };
  return (
    <section aria-labelledby={heading} className="@container flex flex-col gap-3 rounded-dock bg-shoal p-4 md:p-6">
      <h2 id={heading} className="text-heading">
        {t("emergency.kept.title")}
      </h2>
      {isStored(report.clientId) && hasTime(report) ? (
        <p className="tabular-nums">
          {t("emergency.kept.body", { date: longDate(t, at), time: clockTime(at), zone: at.zone })}
        </p>
      ) : null}
      {failed === null && report.refused === undefined && (noSender || !isStored(report.clientId)) ? (
        <p>{waitingText(t, online, noSender ? whyItWaits(report.clientId) : null, report.clientId)}</p>
      ) : null}
      {report.refused ? (
        <div id={why} tabIndex={-1}>
          <TurnedDown envelope={report.refused} />
        </div>
      ) : (
        <>
          {asks && failed === null ? <p>{t("emergency.kept.old")}</p> : null}
          <Button
            type="button"
            variant="accent"
            busyLabel={trying ? t("emergency.sending") : null}
            onClick={() => void sendNow()}
          >
            <Icon name="send" className="size-5" />
            {t("emergency.offline.sendNow")}
          </Button>
          {failed === null ? null : (
            // Another try takes the words off, not their room.
            <div className={trying ? "invisible" : undefined}>
              <Notice key={failed.tries} kind="error">
                <p>{waitingText(t, online, failed.limit, report.clientId)}</p>
              </Notice>
            </div>
          )}
        </>
      )}
      <RemoveKept clientId={report.clientId} onAnswer={onGone} />
    </section>
  );
}

// What became of one: it reached the desk, or its reporter asked to take it off this phone, and whether it was.
type Told = Partial<DeskAnswer> & { readonly clientId: string; readonly removed?: boolean };
const withLast = (told: readonly Told[], one: Told): readonly Told[] => [
  ...told.filter(({ clientId }) => clientId !== one.clientId),
  { ...told.find(({ clientId }) => clientId === one.clientId), ...one },
];

// Emergency reports that wait on this phone, which only the phone knows of: they are drawn once the page runs, before
// it is painted again, and those the desk turned down, until they are taken off. What becomes of one is told in their
// place. The one-tap page tells of its own report itself.
export function KeptReports({ except = null }: { readonly except?: string | null }) {
  const t = useText();
  const [waiting, setWaiting] = useState<readonly OfflineReport[]>([]);
  const [became, setBecame] = useState<readonly Told[]>([]);
  const others = (one: { readonly clientId: string }) => one.clientId !== except;
  const [kept, told] = [waiting.filter(others), became.filter(others)];
  const [pressed, setPressed] = useState(0);
  useLayoutEffect(() => {
    const read = (answer?: DeskAnswer) => {
      setWaiting(waitingReports());
      if (answer) setBecame((last) => withLast(last, answer));
    };
    read();
    return watchKept(read);
  }, []);
  // The button pressed went with its report. One that went by itself moves nobody.
  useFocusOnChange("kept-told", pressed);
  if (kept.length === 0 && told.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      {told.length === 0 ? null : (
        <div id="kept-told" tabIndex={-1} className="flex flex-col gap-3">
          {told.map((one) => (
            <Notice key={one.clientId} kind="success">
              {one.sent ? <p>{t("emergency.sent", { ticketNumber: one.sent.ticketNumber })}</p> : null}
              {one.photosRefused ? <p>{t("emergency.offline.photosRefused", { count: one.photosRefused })}</p> : null}
              {one.removed ? <p>{t("emergency.kept.removed")}</p> : null}
              {one.removed === false || one.sent === null ? <p>{t("emergency.kept.alreadySent")}</p> : null}
            </Notice>
          ))}
        </div>
      )}
      {kept.map((report) => (
        <KeptReport
          key={report.clientId}
          report={report}
          onGone={(removed) => {
            setWaiting(waitingReports());
            if (removed !== undefined) setBecame((last) => withLast(last, { clientId: report.clientId, removed }));
            setPressed((count) => count + 1);
          }}
        />
      ))}
    </div>
  );
}
