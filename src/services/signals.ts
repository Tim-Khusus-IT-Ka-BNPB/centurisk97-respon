import { dropSignals, lastSeq, purgeSignals, saveFeed } from "../adapters/postgres/signals";
import { DAY_MS } from "../domain/time";
import type { ServiceBindings } from "./bindings";

// A signal is kept this long after it is over: longer than any rule looks back.
const KEPT_MS = 10 * DAY_MS;
const MAX_PAGES = 20;

// Each minute: what data-processor has that is new, copied page by page. When it does not answer, what came
// before stays, and each source counts as away once it has not been heard of for a while.
export async function syncSignals(
  bindings: Pick<ServiceBindings, "db" | "clock" | "signals" | "settings">,
): Promise<void> {
  if (bindings.settings.signals === null) return;
  const now = new Date(bindings.clock.now());
  const since = new Date(now.getTime() - KEPT_MS);
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const seq = await lastSeq(bindings.db);
    const feed = await bindings.signals.after(seq, since);
    if (feed === null) return;
    // Its line is shorter than the copy, so it was made anew: the copy starts over.
    if (feed.last < seq) {
      await dropSignals(bindings.db);
      continue;
    }
    await saveFeed(bindings.db, feed.signals, feed.sources, now);
    if (!feed.more) break;
  }
  await purgeSignals(bindings.db, since);
}
