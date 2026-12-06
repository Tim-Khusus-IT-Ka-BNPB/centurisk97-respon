import { type DoubtRecord, doubtOf, folderState, folderWeek, stopOf } from "../adapters/postgres/doubt";
import type { DeskReport, DeskSummary } from "../contract/desk";
import type { Zone } from "../domain/eventTime";
import { DAY_MS } from "../domain/time";
import { MODEL_CONCERNS } from "../domain/triage";
import type { StaffPrincipal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { at } from "./draftView";

// What the desk is shown of the folder: reports set aside as no report at all.

const SHOWN = ["in", "released", "invalid", "left"] as const;

// A report that is or was in the folder, for the desk: since when, what came since, what was decided. Why it is
// there is told by what its level rests on; `concerns` is what the rule before levels kept of it.
export async function doubtView(
  bindings: ServiceBindings,
  ticketNumber: string,
  zone: Zone,
): Promise<DeskReport["doubtCase"]> {
  const doubt = await doubtOf(bindings.db, ticketNumber);
  const state = SHOWN.find((one) => one === doubt?.state);
  if (doubt === null || state === undefined) return null;
  const { first, second, decided } = doubt;
  return {
    state,
    group: doubt.group,
    kind: doubt.kind,
    concerns: concernsOf(first, second),
    enteredAt: at(doubt.enteredAt as Date, zone),
    fresh: [...doubt.fresh],
    decided:
      decided === null
        ? null
        : { at: at(decided.at, zone), by: decided.label, reason: decided.reason, note: decided.note },
  };
}

// What either answer of the AI named on a row from before levels, "unlikely" among it. A reading names nothing
// here: its words are told with the report's level.
function concernsOf(first: DoubtRecord["first"], second: DoubtRecord["second"]) {
  const old = [first, second].flatMap((answer) => ("concerns" in answer ? [answer] : []));
  const named = MODEL_CONCERNS.filter((one) => old.some((answer) => answer.concerns.includes(one)));
  return old.some((answer) => answer.plausible === "unlikely") ? ["unlikely" as const, ...named] : named;
}

// The folder's figures in the desk's menu, on every page; null when it holds nothing to show.
export async function doubtSummary(bindings: ServiceBindings, staff: StaffPrincipal): Promise<DeskSummary["folder"]> {
  const { doubtSinceMs } = bindings.settings;
  const figures = staff.scope.level === "national" && doubtSinceMs !== null;
  const [folder, week, stop] = await Promise.all([
    folderState(bindings.db, staff.scope),
    figures ? folderWeek(bindings.db, new Date(bindings.clock.now() - 7 * DAY_MS)) : null,
    figures ? stopOf(bindings.db, new Date(doubtSinceMs)) : null,
  ]);
  if (doubtSinceMs === null && folder.waiting === 0) return null;
  return { ...folder, week, stopped: stop === null ? null : { ...stop, at: at(stop.at, "WIB") } };
}
