import { z } from "zod";
import type { DeskChange, DeskEvents, DeskListener } from "../ports/deskEvents";

const changeSchema: z.ZodType<DeskChange> = z.object({
  ticket: z.string().nullable(),
  revision: z.number().int().nullable(),
  areas: z.array(z.string()),
});

// An officer's own screens, and no more: each holds a connection open.
export const DESKS_PER_ACCOUNT = 20;

// Every open desk of this server, told of the changes the database tells of.
export function deskHub(): {
  readonly events: DeskEvents;
  hear(payload: string): void;
  missed(): void;
  close(): void;
} {
  const open = new Map<DeskListener, string>();
  let stopping = false;
  const each = (tell: (listener: DeskListener) => void) => {
    for (const listener of [...open.keys()]) tell(listener);
  };
  return {
    events: {
      subscribe(account, listener) {
        if (stopping || [...open.values()].filter((one) => one === account).length >= DESKS_PER_ACCOUNT) return null;
        open.set(listener, account);
        return () => void open.delete(listener);
      },
    },
    hear(payload) {
      let told: unknown;
      try {
        told = JSON.parse(payload);
      } catch {
        return;
      }
      const change = changeSchema.safeParse(told);
      if (change.success) each((listener) => listener.changed(change.data));
    },
    missed: () => each((listener) => listener.missed()),
    // A browser connects again at once, and must not be let in by the server that is stopping.
    close() {
      stopping = true;
      each((listener) => listener.closing());
    },
  };
}
