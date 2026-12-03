import { sourceStates } from "../adapters/postgres/signals";
import type { DeskSummary } from "../contract/desk";
import { MINUTE_MS } from "../domain/time";
import type { StaffPrincipal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { at } from "./draftView";

// Respon asks data-processor each minute: unheard of for this long, it is away.
const AWAY_MS = 10 * MINUTE_MS;

// Outside data that stopped coming, for Pusdalops; null while all of it comes, and to everyone else.
export async function stoppedData(bindings: ServiceBindings, staff: StaffPrincipal): Promise<DeskSummary["data"]> {
  if (staff.scope.level !== "national" || bindings.settings.signals === null) return null;
  const sources = await sourceStates(bindings.db);
  const heard = Math.max(...sources.map((one) => one.syncedAt.getTime()));
  if (sources.length > 0 && bindings.clock.now() - heard > AWAY_MS)
    return { away: at(new Date(heard), "WIB"), sources: [] };
  const stopped = sources.filter((one) => !one.well);
  if (stopped.length === 0) return null;
  return {
    away: null,
    sources: stopped.map(({ name, credit, asOf }) => ({ name, credit, asOf: asOf === null ? null : at(asOf, "WIB") })),
  };
}
