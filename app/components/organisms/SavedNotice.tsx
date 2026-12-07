import { Notice } from "@centurisk97/platform/kit";
import { clockTime, dateText, type Instant, localDateOf } from "../../../src/copy/time";
import { useKept } from "../../lib/kept";
import { useText } from "../../lib/text";

// A copy kept on this device, opened with no signal or while the service fails, says when it was
// saved (the time its server drew it), so nothing on it reads as today's. A fresh page says nothing.
// The month is in the page's language.
export function SavedNotice({ savedAt, when = true }: { readonly savedAt: Instant; readonly when?: boolean }) {
  const t = useText();
  const kept = useKept();
  if (!kept || !when) return null;
  return (
    <Notice kind="limit">
      <p className="tabular-nums">
        {t("page.savedAt", { date: dateText(t, localDateOf(savedAt)), time: clockTime(savedAt), zone: savedAt.zone })}
      </p>
    </Notice>
  );
}

// When a page was drawn, which a copy kept for no signal tells.
export const drawnNow = (): Instant => ({ utc: new Date().toISOString(), zone: "WIB" });
