import type { OneTapSent } from "../../src/contract/emergency";
import type { ErrorEnvelope } from "../../src/contract/errors";
import { believable, keptTooLong, LATE_MS, runsBehind, sameClock } from "../../src/domain/offline";
import { type Answer, postForm, postJson } from "./clientApi";
import type { Position } from "./device";
import { isLost, withinTimeout } from "./network";

// Reports made on this phone that did not get through (LR-03 to LR-05), for want of signal or in a crowd: kept
// here, on this phone alone, until they reach the desk. Each has its id from the moment it was made, so a send
// repeated after a lost answer gives the same ticket.
// A camera photo kept with the report (LR-06): the prepared JPEG as text, and the phone's fix read
// when it was taken.
export type KeptPhoto = { readonly jpeg: string; readonly fix: Position | null };

// What the desk said of one it took. An earlier version of the page noted only that it did.
type Ticket = Pick<OneTapSent, "ticketNumber" | "contact">;
type Arrived = Ticket | true;

export type OfflineReport = {
  readonly clientId: string;
  readonly lat: number;
  readonly lon: number;
  readonly accuracyM: number;
  readonly takenAtMs: number;
  // The phone's clock was behind the service's time when it was made: the time above tells how long it waited while the
  // phone still goes by that clock, and never when it was made.
  readonly clockBehind?: boolean;
  // Who it was made under, by the service's mark of their number: it goes under nobody else. None from an earlier
  // version of the page.
  readonly sender?: string;
  readonly hazardType?: string;
  readonly victims?: "yes" | "no" | "unknown";
  readonly photos?: readonly KeptPhoto[];
  // The desk has it, under this ticket, and was told so: only its photos still wait.
  readonly arrived?: Arrived;
  // The desk turned it down for good, and why: it goes no more, and is told until its reporter takes it off this phone.
  readonly refused?: ErrorEnvelope;
};

const KEY = "respon-offline-reports";

// The latest time the service gave this phone, with a page it drew, the one that is open or one before it. It is no
// later than now, whatever the phone's own clock says. A page that came fresh sets it, so one drawn while the service's
// own clock was wrong is put right by the next; the worker's kept copy is of an earlier time, and only raises it.
const SERVED_KEY = "respon-service-time";
let servedMs = 0;
export function noteServiceTime(ms: number, kept: boolean): void {
  servedMs = ms;
  try {
    const before = Number(localStorage.getItem(SERVED_KEY));
    if (kept && Number.isFinite(before)) servedMs = Math.max(ms, before);
    localStorage.setItem(SERVED_KEY, String(servedMs));
  } catch {
    // A phone that stores nothing knows it for as long as this page is open.
  }
}

// When each report of this page was made, by a measure no clock put right in between can change. It may stand still
// while the phone sleeps.
const madeAt = new Map<string, number>();

// When this page was last put out of view, as when the phone sleeps. One made since is as old as that measure says.
let hiddenAt = Number.NEGATIVE_INFINITY;
globalThis.document?.addEventListener("visibilitychange", () => {
  if (document.hidden) hiddenAt = performance.now();
});
const wasInView = (clientId: string): boolean => (madeAt.get(clientId) ?? hiddenAt) > hiddenAt;

// A report of the point the phone read now, under an id of its own and the one who reports.
export function newReport({ lat, lon, accuracy }: Position, sender: string): OfflineReport {
  const report = { clientId: crypto.randomUUID(), lat, lon, accuracyM: accuracy, takenAtMs: Date.now(), sender };
  madeAt.set(report.clientId, performance.now());
  return runsBehind(report.takenAtMs, servedMs) ? { ...report, clockBehind: true } : report;
}

const measuredAge = (clientId: string): number | undefined => {
  const made = madeAt.get(clientId);
  return made === undefined ? undefined : Math.round(performance.now() - made);
};
// How long ago it was made, as the desk judges it: by this page's measure where it was in view all along, or else by the
// phone's clock. Where that was put right or set again since, nobody can tell, unless this page measured hours already.
function ageOf({ clientId, takenAtMs, clockBehind }: OfflineReport): number | undefined {
  const nowMs = Date.now();
  const byClock = nowMs - takenAtMs;
  const measured = measuredAge(clientId);
  if (wasInView(clientId)) return measured;
  const isTold = clockBehind
    ? sameClock(takenAtMs, nowMs, servedMs)
    : believable(takenAtMs, nowMs) || (measured === undefined && keptTooLong(takenAtMs, nowMs));
  if (isTold) return byClock;
  return Number(measured) > LATE_MS ? measured : undefined;
}

// Whether the time it was saved can be told: not where the phone's clock was wrong then, or is behind it now.
export const hasTime = ({ takenAtMs, clockBehind }: OfflineReport): boolean =>
  !clockBehind && !runsBehind(Date.now(), takenAtMs);

// Whether it still tells of an emergency now, as far as anyone can know: later than that it rings at no desk.
export const isFresh = (one: OfflineReport): boolean => (ageOf(one) ?? Number.POSITIVE_INFINITY) <= LATE_MS;

// Those a phone would not store (a private window, or no room left), and the photos of stored ones that gave their
// room to a report: kept for as long as this page is open.
let unstored: readonly OfflineReport[] = [];
const spared = new Map<string, readonly KeptPhoto[]>();

function storedReports(from: () => string | null = () => localStorage.getItem(KEY)): OfflineReport[] {
  try {
    const stored: unknown = JSON.parse(from() ?? "[]");
    return Array.isArray(stored) ? (stored as OfflineReport[]) : [];
  } catch {
    return [];
  }
}

export const keptReports = (): OfflineReport[] => [
  ...storedReports().map((one) => ({ ...one, photos: spared.get(one.clientId) ?? one.photos })),
  ...unstored,
];

// Whether it is still here once this page is closed.
export const isStored = (clientId: string): boolean => storedReports().some((one) => one.clientId === clientId);

// The report whose turn it is in a run, and whether the desk has it while its photos are still on the way.
let going: { readonly clientId: string; readonly arrived: boolean } | null = null;

// Those the desk does not have yet, the oldest first.
export const waitingReports = (): OfflineReport[] =>
  keptReports().filter(
    (one) => !one.arrived && !(going?.arrived && going.clientId === one.clientId) && !live.has(one.clientId),
  );

// Those their reporter took off this phone: nothing read for one later brings it back.
const removed = new Set<string>();

// Those the desk is known to have, from this page's send or another's.
const atDesk = new Set<string>();
export const isAtDesk = (clientId: string): boolean =>
  atDesk.has(clientId) || keptReports().some((one) => one.clientId === clientId && one.arrived !== undefined);

// Told when what waits here changes, with the ticket when the desk took one, and how many of its photos it did not; with
// no ticket for one it had already, under another number or phone than this one is now.
// That photos are lost, or a report is gone with no ticket, is told to the next page that listens when none does now.
export type DeskAnswer = { readonly clientId: string; readonly sent: Ticket | null; readonly photosRefused?: number };
let untold: readonly DeskAnswer[] = [];
type Watcher = (answer?: DeskAnswer) => void;
const watchers = new Set<Watcher>();
const tell: Watcher = (answer) => {
  if (answer) atDesk.add(answer.clientId);
  if (answer && (answer.sent === null || answer.photosRefused) && watchers.size === 0) untold = [...untold, answer];
  for (const watcher of watchers) watcher(answer);
};
export function watchKept(watcher: Watcher): () => void {
  // Another page of this phone sent it, or took it off. Its ticket is read from what that page stored then: by now it
  // may be gone from here.
  const elsewhere = ({ key, oldValue, newValue }: StorageEvent) => {
    if (key !== null && key !== KEY) return;
    const before = storedReports(() => oldValue);
    for (const { clientId, arrived } of storedReports(() => newValue)) {
      if (typeof arrived !== "object" || before.some((one) => one.clientId === clientId && one.arrived)) continue;
      atDesk.add(clientId);
      watcher({ clientId, sent: arrived });
    }
    watcher();
  };
  watchers.add(watcher);
  for (const answer of untold) watcher(answer);
  untold = [];
  addEventListener("storage", elsewhere);
  return () => {
    watchers.delete(watcher);
    removeEventListener("storage", elsewhere);
  };
}

// Whether the phone stored them: storage refused or full stores nothing new.
function store(reports: readonly OfflineReport[]): boolean {
  try {
    if (reports.length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(reports));
    return true;
  } catch {
    return false;
  }
}

const without = (reports: readonly OfflineReport[], clientId: string) =>
  reports.filter((one) => one.clientId !== clientId);

// False when the phone has no room for what the report has now: it stays as it was stored before.
export function keepReport(report: OfflineReport): boolean {
  const { clientId } = report;
  if (removed.has(clientId)) return false;
  const others = without(storedReports(), clientId);
  if (store([...others, report])) {
    unstored = without(unstored, clientId);
    spared.delete(clientId);
    return true;
  }
  if (isStored(clientId) && !spared.has(clientId)) return false;
  // A report comes before photos: its own give their room first, then those of the others, the oldest first.
  const whole = [report, ...others];
  for (let given = 1; given <= whole.length; given += 1) {
    const [own, ...rest] = whole.map((one, at) => (at < given ? { ...one, photos: undefined } : one));
    if (!store([...rest, own as OfflineReport])) continue;
    unstored = without(unstored, clientId);
    for (const { clientId: id, photos } of whole.slice(0, given)) if (photos) spared.set(id, photos);
    return true;
  }
  unstored = [...without(unstored, clientId), report];
  return true;
}

// Photos are kept as text, as the phone's storage holds only text.
export function photoText(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

// The form a kept photo goes in: its place among the report's photos, the phone's offset from UTC
// for a camera time written with none, when the report was saved by the clock its camera went by, and the fix read when
// it was taken.
export function keptPhotoForm(index: number, photo: KeptPhoto, offsetMinutes: number, savedAtMs: number): FormData {
  const form = new FormData();
  const bytes = Uint8Array.from(atob(photo.jpeg), (character) => character.charCodeAt(0));
  form.set("photo", new File([bytes], "foto.jpg", { type: "image/jpeg" }));
  form.set("index", String(index));
  form.set("offset", String(offsetMinutes));
  form.set("savedAt", String(savedAtMs));
  if (photo.fix !== null) {
    const { lat, lon, accuracy, readAt } = photo.fix;
    for (const [name, value] of Object.entries({ lat, lon, accuracy, readAt })) form.set(name, String(value));
  }
  return form;
}

export function dropReport(clientId: string): void {
  unstored = without(unstored, clientId);
  spared.delete(clientId);
  store(without(storedReports(), clientId));
  // Its room is for what the phone could not store before.
  for (const one of keptReports()) if (!isStored(one.clientId) || spared.has(one.clientId)) keepReport(one);
  tell();
}

// Takes one that waits off this phone. The desk may have one that is on its way: its answer comes first, and it stays
// told as that answer says. False when the desk has it; one that another page took off is off this phone too.
export async function removeReport(clientId: string): Promise<boolean> {
  if (going?.clientId === clientId) await running;
  if (isAtDesk(clientId)) return false;
  removed.add(clientId);
  dropReport(clientId);
  return true;
}

// Takes all that waits under a number off this phone, once the number itself is.
export function dropKeptOf(sender: string): void {
  for (const { clientId } of keptReports().filter((one) => one.sender === sender)) {
    removed.add(clientId);
    dropReport(clientId);
  }
}

type Post = (body: OfflineReport) => Promise<Answer<OneTapSent>>;
type PostPhoto = (clientId: string, index: number, photo: KeptPhoto, savedAtMs: number) => Promise<Answer<unknown>>;

type Refusal = Extract<Answer<unknown>, { kind: "refused" }>;

// The number it was made under is not on this phone now, or nobody is known here: it waits until they are.
const NO_SENDER: readonly ErrorEnvelope["error"]["code"][] = [
  "auth.signInFirst",
  "emergency.noSender",
  "draft.notFound",
];
const lacksSender = ({ envelope }: Refusal) => NO_SENDER.includes(envelope.error.code);

// Not carried, too soon after the last, the service down, or nobody to go under: it waits for the next time. Anything
// else the desk turned down for good.
const waits = (answer: Answer<unknown>) =>
  answer.kind === "unreachable" ||
  (answer.kind === "refused" && (answer.status === 429 || answer.status >= 500 || lacksSender(answer)));

// The first of a report's photos that has not gone yet; the same picture taken twice is two.
function nextPhoto(photos: readonly KeptPhoto[], gone: readonly string[]): KeptPhoto | undefined {
  const left = [...gone];
  return photos.find((one) => {
    const at = left.indexOf(one.jpeg);
    if (at === -1) return true;
    left.splice(at, 1);
    return false;
  });
}

// A sent report's photos, one at a time: how many were refused, or null when one has to wait. The next is looked up
// as its turn comes, as one may be taken, or taken off, while the report is on its way; each keeps the place it went in.
async function sendPhotos({ clientId, takenAtMs }: OfflineReport, postPhoto: PostPhoto): Promise<number | null> {
  const gone: string[] = [];
  let refused = 0;
  for (;;) {
    const photo = nextPhoto(keptReports().find((one) => one.clientId === clientId)?.photos ?? [], gone);
    if (photo === undefined) return refused;
    const answer = await postPhoto(clientId, gone.length, photo, takenAtMs);
    if (waits(answer)) return null;
    gone.push(photo.jpeg);
    if (answer.kind === "refused") refused += 1;
  }
}

type Run = {
  readonly sent: readonly OneTapSent[];
  readonly left: number;
};

// Why the desk made one wait at its last try: a limit of the phone or the number itself, in the service's own words, or
// that its number is not on this phone.
const reasons = new Map<string, ErrorEnvelope>();
export const whyItWaits = (clientId: string): ErrorEnvelope | null => reasons.get(clientId) ?? null;
export const hasNoSender = (clientId: string): boolean =>
  whyItWaits(clientId)?.error.copyKey === "emergency.kept.noSender";
function noteWhy(clientId: string, refusal: Refusal): void {
  const { envelope } = refusal;
  const error = { ...envelope.error, copyKey: "emergency.kept.noSender" };
  reasons.set(clientId, lacksSender(refusal) ? { ...envelope, error } : envelope);
}

// Sends what is kept, oldest first, one whose age nobody can tell after the others, each report with its photos. A refused report stays with why, on whatever page it
// was turned down, and goes no more, unless the desk has it; one the network did not carry, or one sent too soon after the last, stays for the next time, and so
// does one that arrived without all its photos: sent again, it is the same ticket and each photo is kept once. One that
// waits for a limit of the phone itself leaves the next its try: an old one never holds back an emergency now.
// Photos that wait never hold back the reports after theirs. One that arrives is told at once, not after its photos.
// The one its reporter pressed goes before all: those that waited longer may use up what the phone may send.
async function sendAll(post: Post, postPhoto: PostPhoto): Promise<Run> {
  const sent: OneTapSent[] = [];
  tried.clear();
  for (;;) {
    // Looked up as its turn comes: it may be taken off this phone while those before it go.
    const left = keptReports().filter((one) => !tried.has(one.clientId) && (one.clientId === first || goesNow(one)));
    const report =
      left.find((one) => one.clientId === first) ?? left.find((one) => ageOf(one) !== undefined) ?? left[0];
    if (report === undefined) break;
    tried.add(report.clientId);
    going = { clientId: report.clientId, arrived: report.arrived !== undefined };
    const answer = await post(report);
    reasons.delete(report.clientId);
    if (answer.kind === "ok") {
      const arrived = { ticketNumber: answer.body.ticketNumber, contact: answer.body.contact };
      sent.push(answer.body);
      if (!report.arrived) {
        going = { clientId: report.clientId, arrived: true };
        // Stored at once: a page closed while its photos go never tells it as waiting again.
        const now = keptReports().find((one) => one.clientId === report.clientId);
        keepReport({ ...report, ...now, arrived });
        tell({ clientId: report.clientId, sent: arrived });
      }
      const photosRefused = await sendPhotos(report, postPhoto);
      if (photosRefused === null) continue;
      if (photosRefused > 0) tell({ clientId: report.clientId, sent: arrived, photosRefused });
    } else if (answer.kind === "refused" && !waits(answer)) {
      // Turned down for its id alone, the desk has it: only the answer to an earlier send was lost.
      if (!report.arrived && answer.status === 409) tell({ clientId: report.clientId, sent: null });
      else if (!report.arrived) {
        // Unless another page of this phone took it off meanwhile.
        if (keptReports().some((one) => one.clientId === report.clientId))
          keepReport({ ...report, photos: undefined, refused: answer.envelope });
        tell();
        continue;
      }
    } else {
      if (answer.kind === "unreachable" || keepsTap(answer)) break;
      noteWhy(report.clientId, answer);
      tell();
      continue;
    }
    dropReport(report.clientId);
  }
  return { sent, left: keptReports().length };
}

// Those a reporter pressed to send, while the page is open; the one pressed last, until its run ends; and those this
// run, or the last one, tried.
const pressed = new Set<string>();
let first: string | undefined;
const tried = new Set<string>();

// Kept for over 14 days by the phone's clock, and by the service's time too where that came after it was made: a clock
// put far ahead since makes none too old, nor does one put right.
const isTooOld = (one: OfflineReport): boolean =>
  keptTooLong(0, ageOf(one) ?? 0) && (servedMs < one.takenAtMs || keptTooLong(one.takenAtMs, servedMs));

// Whether one goes by itself: not once the desk turned it down, nor once it was kept here for over 14 days, unless its
// reporter sends it or the desk has it and only its photos wait.
export const goesByItself = (one: OfflineReport) =>
  one.refused === undefined && (one.arrived !== undefined || pressed.has(one.clientId) || !isTooOld(one));

// One run at a time: a page that asks while one is on its way is told how that one ends. A press that came after that
// one's last try has a run of its own.
let running: Promise<Run> | null = null;
export async function sendKept(post: Post, postPhoto: PostPhoto, pressedId?: string): Promise<Run> {
  if (pressedId !== undefined) pressed.add(pressedId);
  first = pressedId ?? first;
  running ??= sendAll(post, postPhoto).finally(() => {
    running = null;
    going = null;
    first = undefined;
  });
  const run = await running;
  const missed = keptReports().some((one) => one.clientId === pressedId && !tried.has(one.clientId));
  return missed ? sendKept(post, postPhoto, pressedId) : run;
}

// A wait the service asked for (Retry-After) is over once either clock says so: the phone's may be put back meanwhile,
// and this page's measure may stand still while the phone sleeps.
type Wait = { readonly clockMs: number; readonly pageMs: number };
const waitOf = (ms: number): Wait => ({ clockMs: Date.now() + ms, pageMs: performance.now() + ms });
const isOver = (wait: Wait | undefined): boolean =>
  wait === undefined || Date.now() >= wait.clockMs || performance.now() >= wait.pageMs;

// What the service asked this phone to wait with: its reports, or one alone. Only a press of the button sends sooner.
// Photos have a wait of their own, so one refused never keeps an emergency here.
let allWait: Wait | undefined;
const oneWaits = new Map<string, Wait>();
let photosWait: Wait | undefined;

const goesNow = (one: OfflineReport) =>
  goesByItself(one) && !live.has(one.clientId) && isOver(oneWaits.get(one.clientId));

// How long a send may take before the phone keeps what it sent and tries again later: a photo is far larger than a
// point, and one that did arrive is kept once.
const PHOTO_TIMEOUT_MS = 60_000;

async function answered<T>(work: Promise<Answer<T>>, timeoutMs?: number): Promise<Answer<T>> {
  const answer = await withinTimeout(work, timeoutMs);
  return isLost(answer) ? { kind: "unreachable" } : answer;
}

async function postEmergency(body: {
  readonly clientId: string;
  readonly [told: string]: unknown;
}): Promise<Answer<OneTapSent>> {
  const answer = await answered(postJson<OneTapSent>("/emergencies", body));
  if (answer.kind === "refused") {
    const wait = waitOf(answer.retryAfterMs);
    if (keepsTap(answer)) allWait = wait;
    else oneWaits.set(body.clientId, wait);
  }
  return answer;
}

// Sent at once it is no kept report: only its id goes with the point, so a repeat gives one ticket.
export const postLive = ({ takenAtMs: _saved, clockBehind: _clock, ...point }: OfflineReport) => postEmergency(point);

// On its way at once by the press itself: no run sends it a second time meanwhile, and no page tells it as waiting.
const live = new Set<string>();

// A new report goes at once. It is kept before, so a page closed with no answer yet loses nothing, and it stays kept
// unless the desk's answer is final.
export async function sendLive(report: OfflineReport): Promise<Answer<OneTapSent>> {
  live.add(report.clientId);
  keepReport(report);
  const answer = await postLive(report);
  live.delete(report.clientId);
  if (answer.kind === "ok") {
    const arrived = { ticketNumber: answer.body.ticketNumber, contact: answer.body.contact };
    // Noted before it goes: another page of this phone reads its ticket there.
    keepReport({ ...report, arrived });
    tell({ clientId: report.clientId, sent: arrived });
  }
  if (answer.kind === "refused" && lacksSender(answer)) noteWhy(report.clientId, answer);
  if (answer.kind === "ok" || turnsDownTap(answer)) dropReport(report.clientId);
  else tell();
  return answer;
}

// Whether every report waits now: the service failed, or the network this phone shares with others sent too many.
export const keepsTap = ({ status, envelope }: Refusal) =>
  status >= 500 || envelope.error.code === "limit.address.oneTap";
// Whether a tap refused now is told instead of kept and sent again by itself, as at a limit of the phone or the number
// itself.
export const turnsDownTap = (answer: Answer<unknown>): answer is Refusal =>
  answer.kind === "refused" && !keepsTap(answer) && !lacksSender(answer);

// A report kept on the phone goes with when it was saved and when it is sent, both by the phone's
// clock, and with how old it is by this page's own measure when it was made here, for a clock put right meanwhile: the
// desk marks one more than 2 hours late and does not ring for it (LR-09). It goes with whether that clock was known to be
// behind: the service, which knows the time now, tells whether it still is.
export const postKept = ({ photos: _photos, arrived: _arrived, refused: _refused, ...report }: OfflineReport) =>
  postEmergency({
    ...report,
    sentAtMs: Date.now(),
    ageMs: measuredAge(report.clientId),
    wasInView: wasInView(report.clientId),
  });
export const postKeptPhoto: PostPhoto = async (clientId, index, photo, savedAtMs) => {
  if (!isOver(photosWait)) return { kind: "unreachable" };
  const answer = await answered(
    postForm(
      `/emergencies/${clientId}/photos`,
      keptPhotoForm(index, photo, -new Date().getTimezoneOffset(), savedAtMs),
    ),
    PHOTO_TIMEOUT_MS,
  );
  if (answer.kind === "refused") photosWait = waitOf(answer.retryAfterMs);
  return answer;
};

const RETRY_MS = 30_000;

// Sends what waits on this phone by itself while a page is open: at once, when signal comes back, and every 30 to
// 60 s, by chance, so phones that failed in the same moment do not all come back in the same one.
export function sendWhileOpen(send: () => Promise<void>): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const attempt = () => {
    if (keptReports().some(goesNow) && isOver(allWait)) void send();
  };
  const next = () => {
    timer = setTimeout(
      () => {
        attempt();
        next();
      },
      RETRY_MS * (1 + Math.random()),
    );
  };
  attempt();
  next();
  addEventListener("online", attempt);
  return () => {
    clearTimeout(timer);
    removeEventListener("online", attempt);
  };
}
