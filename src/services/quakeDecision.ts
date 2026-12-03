import { saveAll, setTie } from "../adapters/postgres/backing";
import { actionRow } from "../adapters/postgres/deskShared";
import { signalByKey } from "../adapters/postgres/signals";
import type { StaffPrincipal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { changeTicket, type DeskChange } from "./desk";

// An officer ties a report to a quake, or takes the tie off. Nothing else of the report moves.
export async function tieQuake(
  bindings: ServiceBindings,
  staff: StaffPrincipal,
  ticketNumber: string,
  picked: { readonly source: string; readonly key: string } | null,
): Promise<DeskChange> {
  return changeTicket(bindings, staff, "tieQuake", ticketNumber, async (found, now) => {
    const quake = picked === null ? null : await signalByKey(bindings.db, picked.source, picked.key);
    if (found.hazardType !== "earthquake" || (picked !== null && quake?.kind !== "quake"))
      return { kind: "transitionRefused" };
    await saveAll(bindings.db, [
      setTie(found.reportId, quake, staff.label, now),
      actionRow(staff, ticketNumber, "quake", now),
    ]);
    return null;
  });
}
