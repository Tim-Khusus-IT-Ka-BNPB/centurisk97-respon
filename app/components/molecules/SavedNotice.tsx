import { clockTime, type Instant, longDate } from "../../../src/copy/time";
import { useHydrated, useOnline } from "../../lib/hooks";
import { useText } from "../../lib/text";
import { Notice } from "./Notice";

// A page drawn longer ago than this is a kept copy, as one the service worker answered with while
// the service failed.
const FRESH_MS = 10 * 60 * 1000;

// A copy kept on this device, opened with no signal or while the service fails, says when it was
// saved so nothing on it reads as today's. A page drawn just now says nothing.
export function SavedNotice({ savedAt }: { readonly savedAt: Instant }) {
  const t = useText();
  const hydrated = useHydrated();
  const online = useOnline();
  if (!hydrated || (online && Date.now() - Date.parse(savedAt.utc) < FRESH_MS)) return null;
  return (
    <Notice kind="limit">
      <p className="tabular-nums">
        {t("page.savedAt", { date: longDate(savedAt), time: clockTime(savedAt), zone: savedAt.zone })}
      </p>
    </Notice>
  );
}

// When a page was drawn, which a copy kept for no signal tells.
export const drawnNow = (): Instant => ({ utc: new Date().toISOString(), zone: "WIB" });
