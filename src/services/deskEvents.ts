import { inScope } from "../domain/deskRights";
import { MINUTE_MS } from "../domain/time";
import type { StaffPrincipal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { admitted, type DeskAnswer } from "./desk";

// A line now and then, so nothing on the way closes a connection it takes for idle. Whoever signed out, or works
// elsewhere now, gets none: their line ends there.
const BEAT_MS = 25_000;
// The browser then connects again by itself.
const OPEN_MS = 5 * MINUTE_MS;
// How long the browser waits before it connects again.
const RETRY_MS = 3000;

const encoder = new TextEncoder();

// What an open desk hears (server-sent events): that a ticket of its region changed, or that it may have missed
// something. It says which and never what: the desk then reads what its account may read. `still` tells whether the
// account is the same as when the line opened.
export async function deskEvents(
  bindings: ServiceBindings,
  staff: StaffPrincipal,
  still: () => Promise<boolean>,
): Promise<DeskAnswer<ReadableStream<Uint8Array>> | { readonly kind: "full" }> {
  const refused = await admitted(bindings, staff, "readQueue", "desk.read");
  if (refused) return refused;
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let beat: ReturnType<typeof setInterval> | undefined;
  let limit: ReturnType<typeof setTimeout> | undefined;
  let over = false;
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
    over = true;
    clearInterval(beat);
    clearTimeout(limit);
    leave();
  };
  const end = () => {
    gone();
    controller.close();
  };
  const check = async () => {
    // A check that fails ends no line: the next one tells.
    const here = await still().catch(() => true);
    if (over) return;
    if (here) say(": still here");
    else end();
  };
  const body = new ReadableStream<Uint8Array>({
    start(own) {
      controller = own;
      say(`retry: ${RETRY_MS}`);
      beat = setInterval(check, BEAT_MS);
      limit = setTimeout(end, OPEN_MS);
    },
    cancel: gone,
  });
  return { kind: "ok", body };
}
