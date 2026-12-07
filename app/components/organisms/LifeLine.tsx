import { buttonStyles, Icon } from "@centurisk97/platform/kit";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";

// The 112 line: call now when a life is at risk. Only the newest one is drawn as this panel. A draft's
// side panel says the report is kept there too.
export function LifeLine({ textKey = "notice.lifeLine" }: { readonly textKey?: string }) {
  const t = useText();
  return (
    <div className="@container rounded-control bg-signal-tint p-2.5 md:p-3">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-meta md:text-body">{t(textKey)}</p>
        {/* In little room the button is its number alone; its name stays whole. */}
        <a
          href="tel:112"
          aria-label={t("notice.lifeLine.call")}
          className={cn(buttonStyles({ variant: "signal", size: "min" }), "shrink-0 px-3 @actions:px-4")}
        >
          <Icon name="phone" />
          <span className="@actions:hidden">112</span>
          <span className="hidden @actions:inline">{t("notice.lifeLine.call")}</span>
        </a>
      </div>
    </div>
  );
}
