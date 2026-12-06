import { keepStop, passedThrough, stopOf } from "../adapters/postgres/doubt";
import { ruleStopped } from "../domain/doubt";
import type { ServiceBindings } from "./bindings";

// Whether the folder takes reports (the rules are in src/domain/doubt.ts): it is on, and not stopped by its own
// line since it was started. A report goes in and comes out with its level, at each look of the backing job.

type Runs = Pick<ServiceBindings, "db" | "settings" | "log">;

export async function folderTakes(bindings: Runs, now: Date): Promise<boolean> {
  const { doubtSinceMs } = bindings.settings;
  if (doubtSinceMs === null) return false;
  const since = new Date(doubtSinceMs);
  if ((await stopOf(bindings.db, since)) !== null) return false;
  const passed = await passedThrough(bindings.db, since);
  if (!ruleStopped(passed.released, passed.real)) return true;
  await keepStop(bindings.db, { at: now, ...passed });
  bindings.log.error({ event: "doubt.stopped", errorCode: "doubt.tooManyReal" });
  return false;
}
