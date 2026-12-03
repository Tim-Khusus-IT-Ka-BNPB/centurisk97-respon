import { sourceStates } from "../adapters/postgres/signals";
import type { DeskSources } from "../contract/desk";
import { mayUse } from "../domain/deskRights";
import { MINUTE_MS } from "../domain/time";
import type { StaffPrincipal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { at } from "./draftView";

// Respon asks data-processor each minute: unheard of for this long, it is away.
const AWAY_MS = 10 * MINUTE_MS;

// How each source of outside data does, what stopped first. With data-processor away, all of them stopped.
export async function dataHealth({ db, clock }: ServiceBindings): Promise<Pick<DeskSources, "away" | "sources">> {
  const found = await sourceStates(db);
  const heard = Math.max(...found.map((one) => one.syncedAt.getTime()));
  const away = found.length > 0 && clock.now() - heard > AWAY_MS ? at(new Date(heard), "WIB") : null;
  const sources = found.map(({ name, credit, asOf, well }) => ({
    name,
    credit,
    asOf: asOf === null ? null : at(asOf, "WIB"),
    well: well && away === null,
  }));
  return { away, sources: sources.sort((a, b) => Number(a.well) - Number(b.well)) };
}

// The number beside the menu's "Sumber data"; null for an account that may not see them, and where there are none.
export async function sourcesStopped(bindings: ServiceBindings, staff: StaffPrincipal): Promise<number | null> {
  if (!mayUse(staff.role, "readSources") || bindings.settings.signals === null) return null;
  return (await dataHealth(bindings)).sources.filter(({ well }) => !well).length;
}
