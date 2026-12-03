import { deskReport } from "../adapters/postgres/desk";
import { rejectReport, releaseReport } from "../adapters/postgres/doubt";
import { checkDecision, type Decision } from "../domain/doubt";
import type { StaffPrincipal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { changeTicket, type DeskChange } from "./desk";

// An officer's decision on a report in the folder, at the revision they read.
export async function decideDoubt(
  bindings: ServiceBindings,
  staff: StaffPrincipal,
  ticketNumber: string,
  typed: {
    readonly decision: Decision;
    readonly reason: string;
    readonly note: string;
    readonly revision: number;
  },
): Promise<DeskChange> {
  return changeTicket(bindings, staff, "decideDoubt", ticketNumber, async (found, now) => {
    if (found.revision !== typed.revision) return { kind: "changed", status: found.status };
    if (found.doubt === null) return { kind: "transitionRefused" };
    const check = checkDecision(typed.decision, typed.reason, typed.note);
    if (check.kind === "invalid") return check;
    const decided = {
      ticketNumber,
      revision: typed.revision,
      reason: check.reason,
      note: check.note,
      from: found.status,
    };
    const write = typed.decision === "real" ? releaseReport : rejectReport;
    if (await write(bindings.db, staff, decided, now)) return null;
    const current = (await deskReport(bindings.db, staff.scope, ticketNumber)) as {
      readonly status: typeof found.status;
    };
    return { kind: "changed", status: current.status };
  });
}
