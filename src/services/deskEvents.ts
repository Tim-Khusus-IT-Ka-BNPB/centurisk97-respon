import { inScope } from "../domain/deskRights";
import { MINUTE_MS } from "../domain/time";
import type { StaffPrincipal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { admitted, type DeskAnswer } from "./desk";

// A line now and then, so nothing on the way closes a connection it takes for idle.
const BEAT_MS = 25_000;
// The browser then connects again by itself, so whoever signed out, or works elsewhere now, hears no more.
const OPEN_MS = 5 * MINUTE_MS;
// How long the browser waits before it connects again.
const RETRY_MS = 3000;

const encoder = new TextEncoder();

// What an open desk hears (server-sent events): that a ticket of its region changed, or that it may have missed
// something. It says which and never what: the desk then reads what its account may read.
export async function deskEvents(
  bindings: ServiceBindings,
  staff: StaffPrincipal,
): Promise<DeskAnswer<ReadableStream<Uint8Array>> | { readonly kind: "full" }> {
  const refused = await admitted(bindings, staff, "readQueue", "desk.read");
  if (refused) return refused;
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let beat: ReturnType<typeof setInterval> | undefined;
  let limit: ReturnType<typeof setTimeout> | undefined;
  const say = (text: string) => controller.enqueue(encoder.encode(`${text}\n\n`));
  const leave = bindings.deskEvents.subscribe(staff.staffId, {
    changed({ ticket, revision, areas }) {
      if (areas.some((area) => inScope(staff.scope, area)))
        say(`event: changed\ndata: ${JSON.stringify({ ticket, revision })}`);
    },
    missed: () => say("event: missed\ndata: {}"),
    closing: () => end(),
  });
  if (leave === null) return { kind: "full" };
  const gone = () => {
    clearInterval(beat);
    clearTimeout(limit);
    leave();
  };
  const end = () => {
    gone();
    controller.close();
  };
  const body = new ReadableStream<Uint8Array>({
    start(own) {
      controller = own;
      say(`retry: ${RETRY_MS}`);
      beat = setInterval(() => say(": still here"), BEAT_MS);
      limit = setTimeout(end, OPEN_MS);
    },
    cancel: gone,
  });
  return { kind: "ok", body };
}
