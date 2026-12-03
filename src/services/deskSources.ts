import type { DeskSources } from "../contract/desk";
import type { StaffPrincipal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { dataHealth } from "./dataHealth";
import { admitted, type DeskAnswer } from "./desk";

// "Sumber data": the outside data reports are judged with, and which of it stopped coming.
export async function deskSources(bindings: ServiceBindings, staff: StaffPrincipal): Promise<DeskAnswer<DeskSources>> {
  const refused = await admitted(bindings, staff, "readSources", "desk.read");
  if (refused) return refused;
  return { kind: "ok", body: { account: { label: staff.label }, ...(await dataHealth(bindings)) } };
}
