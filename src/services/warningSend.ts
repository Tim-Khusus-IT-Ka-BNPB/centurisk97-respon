import { referenceFile } from "../adapters/postgres/reports";
import {
  latestPause,
  type Outcome,
  type QueuedRow,
  queueRises,
  sentLevels,
  settleQueued,
  sweepWarnings,
  takeQueued,
} from "../adapters/postgres/warnings";
import { copy } from "../copy";
import { localDate } from "../domain/eventTime";
import { checkForecastFile } from "../domain/forecast";
import { HOUR_MS, MINUTE_MS } from "../domain/time";
import { heldAtNight, mergedRises, type Rise, risenWarnings, statusRises } from "../domain/warnings";
import { apnsRequest, isApnsPhone } from "../platform/apns";
import { PhoneKeysError, type PushKeys, pushRequest } from "../platform/webPush";
import type { ServiceBindings } from "./bindings";

// Hands one request to a push service; the Worker's own fetch outside tests.
export type PushSend = (request: Request) => Promise<Response>;

type Sender = Pick<ServiceBindings, "db" | "settings" | "clock">;

// Upstream's hourly status file (DP-13), as its bucket holds it; null where there is none, as on
// staging, which has no upstream bucket.
export type StatusRead = () => Promise<unknown>;
const noStatus: StatusRead = async () => null;

const dayName = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

// Landslide, wind and smoke models have not passed their back-test: their warnings still go, labelled
// as a hypothesis (upstream KI-01, KEPUTUSAN-KEMAMPUAN Q1). Flood has passed.
const HYPOTHESIS: ReadonlySet<string> = new Set(["LSR", "CEX", "ASP"]);

// What the phone shows, and the page it opens. Always says it is our outlook, not BMKG's (Q2).
export function messageOf(rise: Rise) {
  const hypothesis = HYPOTHESIS.has(rise.hazard);
  const title = copy.format("warn.push.title", {
    level: copy.text(`info.level.${rise.level}`),
    hazard: copy.text(`warn.push.hazard.${rise.hazard}`),
    regency: rise.regencyName,
  });
  return {
    title: hypothesis ? copy.format("warn.push.hypothesisTitle", { title }) : title,
    body: copy.format(hypothesis ? "warn.push.hypothesisBody" : "warn.push.body", {
      day: dayName.format(Date.parse(rise.date)),
    }),
    url: `/info?regency=${rise.regencyCode}`,
  };
}

// A phone its push service no longer knows: 404 or 410, or Apple's 400 for a token of another build (a simulator's
// or a development build's), which no retry mends.
const isGone = async (answer: Response | null, apple: boolean) =>
  answer?.status === 404 ||
  answer?.status === 410 ||
  (apple && answer?.status === 400 && (await answer.json().catch(() => null))?.reason === "BadDeviceToken");

// How long a warning may wait to be told: past it the outlook of the moment decides anew.
const KEPT_MS = 6 * HOUR_MS;

// The scheduled run (M07 TASK-003): each rise of the outlook, and of upstream's status file (DP-13), queued for the
// phones that asked for it, a phone told at most once a day of a regency's hazard. Nothing is queued while paused,
// with no push keys, or with no fresh outlook to read.
export async function queueWarnings(bindings: Sender, readStatus: StatusRead = noStatus): Promise<void> {
  const { db, settings, clock } = bindings;
  const nowMs = clock.now();
  const today = localDate(nowMs, "WIB");
  const stopped = settings.push === null || (await latestPause(db))?.paused === true;
  await sweepWarnings(db, today, new Date(stopped ? nowMs : nowMs - KEPT_MS));
  if (stopped) return;
  const file = checkForecastFile(await referenceFile(db, "forecast"));
  if (file === null) return;
  const sent = await sentLevels(db);
  const names = new Map(file.kab.map((regency) => [regency.id, regency.nama]));
  const status = await readStatus().catch(() => null);
  const rises = mergedRises(risenWarnings(file, sent, nowMs), statusRises(status, names, sent, nowMs));
  for (const [, one] of Map.groupBy(rises, (rise) => rise.regencyCode))
    await queueRises(db, one, today, new Date(nowMs), settings.apns !== null);
}

// Warnings taken at a time, how many of them are handed over at once, and how long a push service may take. A batch
// is this process's alone for longer than its slowest could last.
const BATCH = 500;
const AT_ONCE = 100;
const SEND_MS = 5000;
const TAKEN_MS = 5 * MINUTE_MS;
// After a passing failure it is tried again this long after, each time later; past the last, given up.
const AGAIN_MS = [1, 5, 15, 60, 120].map((minutes) => minutes * MINUTE_MS);
const LEVELS = [3, 2, 1] as const;

// The network, a push service in trouble or one that asks for patience: the same message may get through later.
const passes = (answer: Response | null) => answer === null || answer.status === 429 || answer.status >= 500;

async function tell(bindings: Sender, send: PushSend, queued: QueuedRow): Promise<Outcome> {
  const { settings, clock } = bindings;
  const { endpoint, p256dh, auth } = queued;
  // The iOS app's phones go through Apple, and only while its key is set.
  const apple = isApnsPhone(endpoint);
  // The phone stopped its warnings meanwhile.
  if (p256dh === null || auth === null || (apple && settings.apns === null)) return { ...queued, kind: "dropped" };
  const message = messageOf({
    regencyCode: queued.regency_code,
    regencyName: queued.regency_name,
    hazard: queued.hazard,
    date: queued.date,
    level: queued.level,
  });
  const target = { endpoint, p256dh, auth };
  const request = apple
    ? apnsRequest(endpoint, message, clock.now())
    : await pushRequest(settings.push as PushKeys, target, JSON.stringify(message), clock.now()).catch(
        (error: unknown) => {
          if (error instanceof PhoneKeysError) return null;
          throw error;
        },
      );
  // Keys of the right shape that are no keys: one phone's never stand in the way of the others'.
  if (request === null) return { ...queued, kind: "dropped" };
  const answer = await send(new Request(request, { signal: AbortSignal.timeout(SEND_MS) })).catch(() => null);
  if (answer?.ok) return { ...queued, kind: "told" };
  if (await isGone(answer, apple)) return { ...queued, kind: "gone" };
  const waitMs = passes(answer) ? AGAIN_MS[queued.tries - 1] : undefined;
  return waitMs === undefined
    ? { ...queued, kind: "dropped" }
    : { ...queued, kind: "again", dueAt: new Date(clock.now() + waitMs) };
}

// Tells the phones queued, the gravest first, until none is due or an officer pauses. Several processes may do this
// at once: each takes its own. A process told to stop writes down who was told and leaves the rest of its batch to
// the others. A fault of the server's own, as a key that cannot sign, drops nobody: those phones wait, the rest are
// told, and then it is thrown. Answers how many were told.
export async function deliverWarnings(bindings: Sender, send: PushSend, stopping?: AbortSignal): Promise<number> {
  const { db, settings, clock } = bindings;
  if (settings.push === null) return 0;
  let told = 0;
  let fault: { readonly error: unknown } | null = null;
  while (!stopping?.aborted) {
    const nowMs = clock.now();
    if ((await latestPause(db))?.paused === true) break;
    const today = localDate(nowMs, "WIB");
    // Looked for anew at each batch: a grave one queued meanwhile goes before the milder ones left.
    let batch: QueuedRow[] = [];
    for (const level of LEVELS)
      if (batch.length === 0 && !heldAtNight(level, nowMs))
        batch = await takeQueued(db, level, BATCH, today, new Date(nowMs), new Date(nowMs + TAKEN_MS));
    if (batch.length === 0) break;
    const outcomes: Outcome[] = [];
    const left = batch.values();
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (const queued of left)
          outcomes.push(
            stopping?.aborted
              ? { ...queued, kind: "again", dueAt: new Date(nowMs) }
              : await tell(bindings, send, queued).catch((error: unknown): Outcome => {
                  fault = { error };
                  return { ...queued, kind: "again", dueAt: new Date(nowMs + TAKEN_MS) };
                }),
          );
      }),
    );
    await settleQueued(db, outcomes, today);
    told += outcomes.filter((one) => one.kind === "told").length;
  }
  if (fault !== null) throw (fault as { readonly error: unknown }).error;
  return told;
}
