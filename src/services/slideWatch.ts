import { sourceHealth } from "../adapters/postgres/signals";
import { floodLevels, floodsTaken, regencyCentres, regencyNames, strongQuakes } from "../adapters/postgres/slideWatch";
import type { DeskSlideWatch } from "../contract/desk";
import { STRONG_MAGNITUDE, slideWatch, type WatchReason } from "../domain/slideWatch";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../domain/time";
import type { StaffPrincipal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { admitted, type DeskAnswer } from "./desk";
import { at, draftZone } from "./draftView";

const BACK_MS = 3 * DAY_MS;
const HEARD_MS = 30 * MINUTE_MS;
// A day's flood levels hold until noon of the next, as long as their source may be behind.
const LEVELS_MS = 36 * HOUR_MS;

type Reason = DeskSlideWatch["regencies"][number]["reasons"][number];

function reasonView(reason: WatchReason, regencyCode: string): Reason {
  if (reason.kind === "season") return { ...reason };
  const until = at(reason.untilMs, draftZone(regencyCode));
  return reason.kind === "flood" ? { kind: "flood", until } : { kind: "quake", magnitude: reason.magnitude, until };
}

// "Rawan longsor": the regencies of this account where a landslide is likelier now, and why.
export async function deskSlideWatch(
  bindings: ServiceBindings,
  staff: StaffPrincipal,
): Promise<DeskAnswer<DeskSlideWatch>> {
  const refused = await admitted(bindings, staff, "readQueue", "desk.read");
  if (refused) return refused;
  const { db } = bindings;
  const nowMs = bindings.clock.now();
  const now = new Date(nowMs);
  const since = new Date(nowMs - BACK_MS);
  const [levels, floods, quakes, sources] = await Promise.all([
    floodLevels(db, staff.scope, new Date(nowMs - LEVELS_MS), now),
    floodsTaken(db, staff.scope, since),
    strongQuakes(db, since, now, STRONG_MAGNITUDE),
    sourceHealth(db, new Date(nowMs - HEARD_MS)),
  ]);
  const centres = quakes.length === 0 ? new Map() : await regencyCentres(db, staff.scope);
  const watched = slideWatch({ nowMs, levels, floods, quakes, centres });
  const names = await regencyNames(
    db,
    watched.map(({ regencyCode }) => regencyCode),
  );
  return {
    kind: "ok",
    body: {
      account: { label: staff.label },
      // Where the flood levels cannot be read, the list is short of what it should be.
      levelsRead: sources.some(({ name, okSinceMs }) => name === "floodLevels" && okSinceMs !== null),
      regencies: watched.map(({ regencyCode, reasons }) => ({
        code: regencyCode,
        ...(names.get(regencyCode) ?? { name: regencyCode, province: "" }),
        reasons: reasons.map((reason) => reasonView(reason, regencyCode)),
      })),
    },
  };
}
