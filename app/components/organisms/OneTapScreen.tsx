import { Button, buttonStyles, Icon, Notice, useHydrated } from "@centurisk97/platform/kit";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { OneTapStart } from "../../../src/contract/emergency";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import { hazardKey } from "../../../src/copy/hazardKey";
import { SELECTABLE_HAZARD_TYPES } from "../../../src/domain/hazards";
import { OFFLINE_PHOTOS } from "../../../src/domain/offline";
import { isRecentFile, photoFix, preparePhoto, readPosition } from "../../lib/device";
import { useFocusOnChange, useOnline } from "../../lib/hooks";
import { useKeptFocus } from "../../lib/keptFocus";
import { bpbdRows } from "../../lib/numbers";
import {
  type DeskAnswer,
  isAtDesk,
  isFresh,
  keepReport,
  keptReports,
  newReport,
  type OfflineReport,
  photoText,
  postKept,
  postKeptPhoto,
  sendKept,
  sendLive,
  sendWhileOpen,
  turnsDownTap,
  waitingReports,
  watchKept,
  whyItWaits,
} from "../../lib/offline";
import { useText } from "../../lib/text";
import { KeptReports, PRESS_MS, RemoveKept, TurnedDown, waitingText } from "./KeptReports";
import { NumberLines } from "./NumberLines";

type Step =
  | { readonly kind: "ready" | "reading" }
  | { readonly kind: "sending"; readonly clientId: string }
  // It did not get through: the report waits on this phone and goes again by itself.
  // With why the service made it wait, in its own words: the phone or the number sent one just before.
  // And whether a tap on this page made it, not one before the page was left.
  | {
      readonly kind: "kept";
      readonly report: OfflineReport;
      readonly limit: ErrorEnvelope | null;
      readonly tapped?: true;
    }
  | { readonly kind: "noPosition"; readonly reason: "denied" | "unavailable" | "timeout" | "unsupported" }
  | { readonly kind: "refused"; readonly clientId: string; readonly envelope: ErrorEnvelope }
  | ({ readonly kind: "sent"; readonly sent: object } & DeskAnswer);

// The report the page itself tells of; the others that wait here have a card of their own.
const ownOf = (step: Step): string | null =>
  step.kind === "kept" ? step.report.clientId : "clientId" in step ? step.clientId : null;

// A kept report as the phone has it now: turned down by the desk it goes no more, and the page says why; taken off by
// another page, this one is ready for the next.
function standsNow(step: Step): Step {
  if (step.kind !== "kept") return step;
  const { clientId } = step.report;
  const report = keptReports().find((one) => one.clientId === clientId);
  if (report === undefined) return { kind: "ready" };
  if (report.refused) return { kind: "refused", clientId, envelope: report.refused };
  return { ...step, limit: whyItWaits(clientId) };
}

const BUSY: readonly Step["kind"][] = ["reading", "sending"];

// The phone's point to the desk. Nothing is sent without one. With no signal, or a service that does not take it
// now, it is kept on the phone, with the moment it was made and an id of its own, and sent again until it is taken.
async function sendPoint(sender: string, onSending: (clientId: string) => void): Promise<Step> {
  const read = await readPosition();
  if (read.kind !== "read") return { kind: "noPosition", reason: read.kind };
  const report = newReport(read.position, sender);
  const kept = { kind: "kept", report, limit: null, tapped: true } as const;
  if (navigator.onLine === false) {
    keepReport(report);
    return kept;
  }
  const { clientId } = report;
  onSending(clientId);
  const answer = await sendLive(report);
  if (answer.kind === "ok") return { kind: "sent", clientId, sent: answer.body };
  if (turnsDownTap(answer)) return { kind: "refused", clientId, envelope: answer.envelope };
  return { ...kept, limit: whyItWaits(clientId) };
}

// What a kept report tells now, from what it told before: a photo is read while the rest is filled in.
type Change = (change: (now: OfflineReport) => OfflineReport) => boolean;

// Up to 3 photos straight from the camera, kept with the report and sent after it (LR-06). A file
// that is not a new one, or one the phone cannot read or keep, is named and left out.
function KeptPhotos({ report, onChange }: { readonly report: OfflineReport; readonly onChange: Change }) {
  const t = useText();
  const [note, setNote] = useState<string | null>(null);
  const [taking, setTaking] = useState(false);
  const photos = report.photos ?? [];
  const room = photos.length < OFFLINE_PHOTOS;
  // The button pressed goes with its photo, or with the last one there is room for. A photo is ready long after its
  // press, and leaves the focus of a reporter who went on.
  const keepFocus = useKeptFocus(() => document.getElementById(room ? "take-photo" : `kept-photo-${photos.length}`));
  const take = async (file: File | undefined) => {
    if (file === undefined) return;
    if (!isRecentFile(file, Date.now())) return setNote("emergency.offline.photoOld");
    setTaking(true);
    const [bytes, fix] = await Promise.all([preparePhoto(file), photoFix()]);
    setTaking(false);
    if (bytes === null) return setNote("emergency.offline.photoBroken");
    const kept = onChange((now) => ({ ...now, photos: [...(now.photos ?? []), { jpeg: photoText(bytes), fix }] }));
    setNote(kept ? null : "emergency.offline.photoFull");
  };
  return (
    <fieldset onFocus={keepFocus} className="flex flex-col gap-2">
      <legend className="mb-1.5 font-semibold">{t("emergency.offline.photos")}</legend>
      <p className="text-meta text-muted">{t("emergency.offline.photosHint")}</p>
      {photos.length > 0 ? (
        <ul className="grid grid-cols-3 gap-2">
          {photos.map((photo, index) => (
            <li key={photo.jpeg.slice(-24)}>
              <button
                type="button"
                id={`kept-photo-${index + 1}`}
                aria-label={t("emergency.offline.removePhoto", { number: index + 1 })}
                onClick={() => onChange((now) => ({ ...now, photos: photos.filter((_, at) => at !== index) }))}
                className="relative block aspect-square w-full overflow-hidden rounded-control bg-sunken"
              >
                <img src={`data:image/jpeg;base64,${photo.jpeg}`} alt="" className="size-full object-cover" />
                <span className="absolute end-1 top-1 rounded-full bg-surface p-1 text-ink">
                  <Icon name="x" className="size-4" />
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {room ? (
        <label className={buttonStyles({ variant: "secondary", size: "main", className: "cursor-pointer" })}>
          <Icon name="camera" className="size-5" />
          {t(taking ? "emergency.busy" : "emergency.offline.takePhoto")}
          <input
            id="take-photo"
            type="file"
            accept="image/jpeg"
            capture="environment"
            className="sr-only"
            aria-disabled={taking ? true : undefined}
            onClick={(event) => taking && event.preventDefault()}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void take(file);
            }}
          />
        </label>
      ) : null}
      {note === null ? null : (
        <p role="alert" className="text-meta text-danger">
          {t(note)}
        </p>
      )}
    </fieldset>
  );
}

// What a kept report may still tell before it goes: its kind, whether anyone is hurt, its photos.
function KeptDetails({ report, onChange }: { readonly report: OfflineReport; readonly onChange: Change }) {
  const t = useText();
  return (
    <div className="flex flex-col gap-4">
      <label className="flex flex-col gap-1.5">
        <span className="font-semibold">{t("emergency.offline.hazard")}</span>
        <select
          value={report.hazardType ?? ""}
          onChange={({ target }) => onChange((now) => ({ ...now, hazardType: target.value || undefined }))}
          className="min-h-target rounded-control border border-control bg-surface px-3 text-ink"
        >
          <option value="">{t("emergency.offline.hazardUnknown")}</option>
          {SELECTABLE_HAZARD_TYPES.map((id) => (
            <option key={id} value={id}>
              {t(hazardKey(id))}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 font-semibold">{t("card.emergency.victims.title")}</legend>
        {(["yes", "no", "unknown"] as const).map((id) => (
          <label key={id} className="flex min-h-target-min items-center gap-3">
            <input
              type="radio"
              name="victims"
              value={id}
              checked={(report.victims ?? "unknown") === id}
              onChange={() => onChange((now) => ({ ...now, victims: id }))}
              className="size-5"
            />
            {t(`card.emergency.victims.${id}`)}
          </label>
        ))}
      </fieldset>
      <KeptPhotos report={report} onChange={onChange} />
    </div>
  );
}

// "Darurat sekali ketuk": who to call at once, and the phone's point on its way to the desk.
export function OneTapScreen({ start }: { readonly start: OneTapStart }) {
  const t = useText();
  const hydrated = useHydrated();
  const online = useOnline();
  const [search, setSearch] = useSearchParams();
  const tapped = search.has("ketuk");
  const [step, setStep] = useState<Step>({ kind: "ready" });
  const started = useRef(false);
  const { sender } = start;
  const send = useCallback(async () => {
    setStep({ kind: "reading" });
    setStep(await sendPoint(sender, (clientId) => setStep({ kind: "sending", clientId })));
  }, [sender]);
  // The report whose photos are on their way.
  const [photosGoing, setPhotosGoing] = useState<string | null>(null);
  const flush = useCallback(async (pressedId?: string) => {
    await sendKept(postKept, postKeptPhoto, pressedId);
    setPhotosGoing(null);
    setStep(standsNow);
  }, []);
  useEffect(() => sendWhileOpen(flush), [flush]);
  // Told as soon as the point is in, its photos still on their way, whichever page of this phone sent it. One kept
  // before never takes the place of the button that sends the point now, nor of the answer to a new press.
  useEffect(
    () =>
      watchKept((answer) => {
        const hasPhotos = (id: string | null) =>
          keptReports().some(({ clientId, photos = [] }) => clientId === id && photos.length > 0);
        // One the desk had before has no number to tell: it has its line below, as the others have.
        if (!answer?.sent) {
          setPhotosGoing((id) => (hasPhotos(id) ? id : null));
          return setStep(standsNow);
        }
        const { clientId, sent } = answer;
        if (hasPhotos(clientId)) setPhotosGoing(clientId);
        setStep((now) =>
          (now.kind === "kept" || now.kind === "sent") && ownOf(now) === clientId
            ? { ...answer, kind: "sent", sent }
            : now,
        );
      }),
    [],
  );
  // One kept before the page was left still waits: it is told again, with the button that sends it. An older one has its
  // card below, as one of another number has: here it would stand in the way of an emergency now.
  useEffect(() => {
    const report = waitingReports().findLast(
      (one) => isFresh(one) && one.refused === undefined && (one.sender ?? sender) === sender,
    );
    if (report) setStep({ kind: "kept", report, limit: whyItWaits(report.clientId) });
  }, [sender]);
  // "Kirim sekarang": the button says it is on its way, and what did not go again is told beside it.
  const [trying, setTrying] = useState(false);
  const [tries, setTries] = useState(0);
  const sendNow = async (clientId: string) => {
    setTrying(true);
    await Promise.all([flush(clientId), new Promise((resolve) => setTimeout(resolve, PRESS_MS))]);
    setTrying(false);
    setTries((count) => count + 1);
  };
  // What the phone could not keep is not shown as kept. A photo read only after its report went is kept with it
  // and goes after it, on the same ticket, and the report stays told as sent.
  const details =
    (shown: OfflineReport): Change =>
    (change) => {
      const waits = keptReports().find((one) => one.clientId === shown.clientId);
      // Taken off by another page of this phone: nothing told here brings it back.
      if (!waits && !isAtDesk(shown.clientId)) {
        setStep(standsNow);
        return false;
      }
      const report = change(waits ?? { ...shown, arrived: true });
      const kept = keepReport(report);
      if (kept && !waits) {
        setPhotosGoing(shown.clientId);
        void flush();
      }
      if (kept) setStep((now) => (now.kind === "kept" ? { ...now, report } : now));
      return kept;
    };
  // The tap was on the home: it is taken once, and a page opened again does not send.
  useEffect(() => {
    if (!tapped || started.current) return;
    started.current = true;
    setSearch({}, { replace: true });
    void send();
  }, [tapped, setSearch, send]);
  const own = ownOf(step);
  const contact = step.kind === "sent" ? step.sent.contact : start.contact;
  const waiting = step.kind === "kept" ? waitingText(t, online, step.limit, step.report.clientId) : null;
  // Whether the report its reporter asked to take off was: the desk may have it by now.
  const [removed, setRemoved] = useState<boolean | null>(null);
  const onRemoved = (gone: boolean) => {
    setRemoved(gone);
    if (!gone) return;
    setTries(0);
    setStep({ kind: "ready" });
  };
  // The button pressed is gone once the point is sent, or taken off this phone; once it is kept, what may be told with
  // it pushes the button out of sight.
  useFocusOnChange(
    { sent: "point-sent", kept: "point-kept", ready: "point-removed" }[step.kind as string] ?? null,
    removed ? `${step.kind} removed` : step.kind,
  );
  // What went wrong stands over the button and pushes it down: both stay in sight, or the last of it with the button.
  const failed = step.kind === "refused" || step.kind === "noPosition" || (step.kind === "kept" && tries > 0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each try that fails is told again.
  useEffect(() => {
    if (failed) document.getElementById("send-point")?.scrollIntoView({ block: "nearest" });
  }, [failed, tries]);
  const atOnce = step.kind === "kept" && step.tapped === true;
  const keptLine =
    step.kind === "kept" && tries === 0 ? (
      <p
        // The focus reads it, and what it says later is read as it changes.
        {...(atOnce ? { id: "point-kept", tabIndex: -1, "aria-live": "polite" } : {})}
        className="flex items-start gap-2 font-semibold"
      >
        <Icon name="clock" className="mt-0.5 size-5 text-primary" />
        {waiting}
      </p>
    ) : null;
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-display">{t("emergency.title")}</h1>
      <section aria-labelledby="call-now" className="flex flex-col gap-3">
        <h2 id="call-now" className="text-heading">
          {t("emergency.callNow")}
        </h2>
        <NumberLines
          size="small"
          rows={[
            { number: "112", label: t("emergency.call112") },
            { number: "117", label: t("emergency.call117") },
            ...bpbdRows(t, contact),
          ]}
        />
        {contact.level === "national" ? (
          // Once the place is read, a number not recorded there is not awaited any more.
          <p className="text-meta text-muted">
            {t(step.kind === "sent" ? "card.sent.contact.missing" : "emergency.noBpbd")}
          </p>
        ) : null}
      </section>
      <section aria-labelledby="point" className="flex flex-col gap-4 rounded-dock bg-surface p-4 md:p-6">
        <h2 id="point" className="text-heading">
          {t("emergency.point")}
        </h2>
        {step.kind === "sent" ? null : (
          <p className="text-muted">{t("emergency.under", { name: start.name, number: start.maskedNumber })}</p>
        )}
        {/* What is on its way, and what became of it, each in a box of its own: a box is read whole at every change. The
            lines the focus goes to stand in none, as the focus reads them. */}
        <div>
          <div role="status">
            {step.kind === "reading" ? <p className="font-semibold">{t("emergency.reading")}</p> : null}
            {step.kind === "sending" ? <p className="font-semibold">{t("emergency.sending")}</p> : null}
            {step.kind === "kept" && trying ? <p className="sr-only">{t("emergency.sending")}</p> : null}
          </div>
          {step.kind === "ready" && removed ? (
            <p id="point-removed" tabIndex={-1} className="flex items-start gap-2 font-semibold">
              <Icon name="circleCheck" className="mt-0.5 size-5 text-primary" />
              {t("emergency.kept.removed")}
            </p>
          ) : null}
          {step.kind === "sent" ? (
            <p id="point-sent" tabIndex={-1} className="flex items-start gap-2 font-semibold">
              <Icon name="circleCheck" className="mt-0.5 size-5 text-primary" />
              {t("emergency.sent", { ticketNumber: step.sent.ticketNumber })}
            </p>
          ) : null}
          {atOnce ? keptLine : null}
          <div role="status">
            {atOnce ? null : keptLine}
            {step.kind === "sent" ? (
              <>
                {photosGoing === step.clientId ? <p className="mt-3">{t("card.photos.sending")}</p> : null}
                {removed === false ? <p className="mt-3">{t("emergency.kept.alreadySent")}</p> : null}
                {step.photosRefused ? (
                  <p className="mt-3">{t("emergency.offline.photosRefused", { count: step.photosRefused })}</p>
                ) : null}
              </>
            ) : null}
          </div>
          {step.kind === "sent" ? <p className="mt-3">{t("emergency.sentNext")}</p> : null}
        </div>
        {step.kind === "noPosition" ? (
          <Notice kind="error">
            <p>{t(`emergency.position.${step.reason}`)}</p>
          </Notice>
        ) : null}
        {step.kind === "kept" ? <KeptDetails report={step.report} onChange={details(step.report)} /> : null}
        {step.kind === "refused" ? <TurnedDown envelope={step.envelope} /> : null}
        {step.kind === "sent" ? (
          // Where words are added to it: it stands off a phone's first screen there.
          <a
            href={`/reports/${step.sent.ticketNumber}#own-follow-up`}
            className={buttonStyles({ variant: "accent", size: "main" })}
          >
            {t("emergency.track")}
          </a>
        ) : (
          <>
            {step.kind === "kept" && tries > 0 ? (
              // Another try takes the words off, not their room, so the button stays under the finger.
              <div className={trying ? "invisible" : undefined}>
                <Notice key={tries} kind="error">
                  <p>{waiting}</p>
                </Notice>
              </div>
            ) : null}
            {hydrated ? (
              <Button
                id="send-point"
                variant="danger"
                size="main"
                className="scroll-mb-4"
                busyLabel={trying ? t("emergency.sending") : BUSY.includes(step.kind) ? t("emergency.busy") : null}
                onClick={() => void (step.kind === "kept" ? sendNow(step.report.clientId) : send())}
              >
                <Icon name="mapPin" className="size-5" />
                {t(
                  step.kind === "kept"
                    ? "emergency.offline.sendNow"
                    : step.kind === "ready"
                      ? "emergency.send"
                      : "emergency.again",
                )}
              </Button>
            ) : (
              <p>{t("emergency.noscript")}</p>
            )}
            <Link to="/report?emergency=1" className={buttonStyles({ variant: "secondary", size: "main" })}>
              {t("emergency.chat")}
            </Link>
            {own !== null && waitingReports().some((one) => one.clientId === own) ? (
              <RemoveKept key={own} clientId={own} onAnswer={onRemoved} />
            ) : null}
          </>
        )}
      </section>
      <KeptReports except={own} />
    </div>
  );
}
