import { hitCounter, lowerCounter } from "../adapters/postgres/limits";
import { isOverLimit, LIMITS, type LimitId, retryAt, windowStart } from "../domain/limits";
import { hmacKey } from "../platform/keys";
import type { Principal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";

type FixedLimitId = {
  [Id in LimitId]: (typeof LIMITS)[Id]["window"] extends "minute" | "clockHour" | "wibDay" ? Id : never;
}[LimitId];

type LimitSubject =
  | { readonly kind: "numberSlot"; readonly numberKey: string; readonly ownerSlot: string }
  | { readonly kind: "device"; readonly deviceId: string }
  | { readonly kind: "address"; readonly bucket: string }
  | { readonly kind: "staff"; readonly staffId: string };

export type LimitRefusal = { readonly limitId: LimitId; readonly retryAtMs: number | null };

export type LimitCheck = readonly [FixedLimitId, LimitSubject];
const windowOf = (limitId: FixedLimitId) => LIMITS[limitId].window as "minute" | "clockHour" | "wibDay";

// Subject keys are HMACs, so a counter row never holds a number, a device id or an address.
async function subjectKey(secret: string, subject: LimitSubject): Promise<string> {
  if (subject.kind === "address") return hmacKey(secret, "address", subject.bucket);
  if (subject.kind === "device") return hmacKey(secret, "subject", `device:${subject.deviceId}`);
  if (subject.kind === "staff") return hmacKey(secret, "subject", `staff:${subject.staffId}`);
  return hmacKey(secret, "subject", `${subject.numberKey}:${subject.ownerSlot}`);
}

// Counts this request against each limit in turn and stops at the first one it is over.
export async function checkLimits(
  bindings: ServiceBindings,
  checks: readonly LimitCheck[],
  nowMs = bindings.clock.now(),
): Promise<LimitRefusal | null> {
  for (const [limitId, subject] of checks) {
    const window = windowOf(limitId);
    const key = await subjectKey(bindings.settings.keyHmacSecret, subject);
    const count = await hitCounter(bindings.db, limitId, key, new Date(windowStart(window, nowMs)));
    if (isOverLimit(limitId, count)) return { limitId, retryAtMs: retryAt(window, nowMs) };
  }
  return null;
}

// Opening a draft or a sent report counts against the phone and the address.
export function checkReadLimits(
  bindings: ServiceBindings,
  principal: Principal,
  address: string,
): Promise<LimitRefusal | null> {
  return checkLimits(bindings, [
    ...(principal.kind === "device"
      ? ([["device.draftReads", { kind: "device", deviceId: principal.deviceId }]] as const)
      : []),
    ["address.draftReads", { kind: "address", bucket: address }],
  ]);
}

// Takes a request's count back off the window it was counted in at that moment: for a request that
// turned out to repeat one counted before, so the two count once.
export async function giveBack(bindings: ServiceBindings, [limitId, subject]: LimitCheck, countedAtMs: number) {
  const key = await subjectKey(bindings.settings.keyHmacSecret, subject);
  await lowerCounter(bindings.db, limitId, key, new Date(windowStart(windowOf(limitId), countedAtMs)));
}
