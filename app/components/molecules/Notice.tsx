import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";
import { buttonStyles } from "../atoms/Button";
import { Icon } from "../atoms/Icon";
import type { IconName } from "../atoms/icons";

type NoticeKind = "info" | "refusal" | "limit" | "danger" | "error";

const LOOK: Readonly<Record<NoticeKind, { panel: string; icon: IconName; iconColour: string }>> = {
  info: { panel: "bg-sunken", icon: "info", iconColour: "text-ink" },
  refusal: { panel: "bg-sunken", icon: "messageCircleX", iconColour: "text-ink" },
  limit: { panel: "bg-sunken", icon: "clock", iconColour: "text-ink" },
  danger: { panel: "bg-warn-tint", icon: "triangleAlert", iconColour: "text-warn-icon" },
  error: { panel: "bg-danger-tint text-danger", icon: "circleAlert", iconColour: "text-danger" },
};

// A tinted panel with an icon and words: the state is never carried by colour alone.
export function Notice({ kind, children }: { readonly kind: NoticeKind; readonly children: ReactNode }) {
  const look = LOOK[kind];
  return (
    <div
      role={kind === "error" ? "alert" : undefined}
      className={cn("flex items-start gap-3 rounded-control p-3.5 text-body", look.panel)}
    >
      <Icon name={look.icon} className={cn("mt-0.5", look.iconColour)} />
      <div className="flex min-w-0 flex-col gap-1">{children}</div>
    </div>
  );
}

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
