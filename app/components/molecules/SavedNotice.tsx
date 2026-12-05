import { useSyncExternalStore } from "react";
import { clockTime, type Instant, longDate } from "../../../src/copy/time";
import { useText } from "../../lib/text";
import { Notice } from "./Notice";

const noSubscribe = () => () => {};
// Whether the service worker answered this page from the copy it keeps: it marks such a page in its
// head (public/sw.js). The server's render and a page it served fresh have no mark.
const useKept = () =>
  useSyncExternalStore(
    noSubscribe,
    () => document.querySelector('meta[name="respon-kept"]') !== null,
    () => false,
  );

// A copy kept on this device, opened with no signal or while the service fails, says when it was
// saved (the time its server drew it), so nothing on it reads as today's. A fresh page says nothing.
export function SavedNotice({ savedAt, when = true }: { readonly savedAt: Instant; readonly when?: boolean }) {
  const t = useText();
  const kept = useKept();
  if (!kept || !when) return null;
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
