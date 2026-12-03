import {
  type DoubtRecord,
  doubtOf,
  type FolderState,
  folderState,
  folderWeek,
  stopOf,
} from "../adapters/postgres/doubt";
import type { DeskReport, DeskSummary } from "../contract/desk";
import { DECIDE_WITHIN_MS, REMIND_AFTER_MS } from "../domain/doubt";
import type { Zone } from "../domain/eventTime";
import { DAY_MS } from "../domain/time";
import { MODEL_CONCERNS } from "../domain/triage";
import type { StaffPrincipal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { at } from "./draftView";

// What the desk is shown of the Diragukan folder.

export const decideBy = (enteredAt: Date): number => enteredAt.getTime() + DECIDE_WITHIN_MS;

const SHOWN = ["in", "released", "invalid", "left"] as const;

// A report that is or was in the folder, for the desk: why, since when, what came since, what was decided.
export async function doubtView(
  bindings: ServiceBindings,
  ticketNumber: string,
  zone: Zone,
): Promise<DeskReport["doubtCase"]> {
  const doubt = await doubtOf(bindings.db, ticketNumber);
  const state = SHOWN.find((one) => one === doubt?.state);
  if (doubt === null || state === undefined) return null;
  const { first, second, decided } = doubt;
  const enteredAt = doubt.enteredAt as Date;
  return {
    state,
    group: doubt.group,
    kind: doubt.kind,
    concerns: concernsOf(first, second),
    enteredAt: at(enteredAt, zone),
    decideBy: at(decideBy(enteredAt), zone),
    late: state === "in" && bindings.clock.now() > decideBy(enteredAt),
    fresh: [...doubt.fresh],
    decided:
      decided === null
        ? null
        : { at: at(decided.at, zone), by: decided.label, reason: decided.reason, note: decided.note },
  };
}

// What either answer of the AI named, "unlikely" among it.
function concernsOf(first: DoubtRecord["first"], second: DoubtRecord["second"]) {
  const named = MODEL_CONCERNS.filter((one) => [...first.concerns, ...second.concerns].includes(one));
  const unlikely = [first, second].some((answer) => answer.plausible === "unlikely");
  return unlikely ? ["unlikely" as const, ...named] : named;
}

// Reminders and figures of the folder in the desk's menu, on every page; null when it holds nothing to show.
export async function doubtSummary(bindings: ServiceBindings, staff: StaffPrincipal): Promise<DeskSummary["folder"]> {
  const { doubtSinceMs } = bindings.settings;
  const now = bindings.clock.now();
  const figures = staff.scope.level === "national" && doubtSinceMs !== null;
  const [folder, week, stop] = await Promise.all([
    folderState(bindings.db, staff.scope, new Date(now - DECIDE_WITHIN_MS)),
    figures ? folderWeek(bindings.db, new Date(now - 7 * DAY_MS)) : null,
    figures ? stopOf(bindings.db, new Date(doubtSinceMs)) : null,
  ]);
  if (doubtSinceMs === null && folder.waiting === 0) return null;
  return {
    waiting: folder.waiting,
    fresh: folder.fresh,
    late: folder.late,
    oldest: oldestOf(folder, now),
    week,
    stopped: stop === null ? null : { ...stop, at: at(stop.at, "WIB") },
  };
}

// The report waiting longest, once it has waited a day: the reminder names it.
function oldestOf({ oldest }: FolderState, now: number): NonNullable<DeskSummary["folder"]>["oldest"] {
  if (oldest === null || now - oldest.enteredAt.getTime() < REMIND_AFTER_MS) return null;
  return {
    ticketNumber: oldest.ticketNumber,
    days: Math.floor((now - oldest.enteredAt.getTime()) / DAY_MS),
    decideBy: at(decideBy(oldest.enteredAt), "WIB"),
    late: now > decideBy(oldest.enteredAt),
  };
}
