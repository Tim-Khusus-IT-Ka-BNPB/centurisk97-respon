import { buttonStyles, Icon } from "@centurisk97/platform/kit";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";

// The 112 line: call now when a life is at risk. Only the newest one is drawn as this panel. At the foot of a
// report's steps it is quiet, with no panel round it, and stays in sight while a low screen scrolls the steps.
export function LifeLine({
  textKey = "notice.lifeLine",
  titleKey,
  quiet = false,
}: {
  readonly textKey?: string;
  readonly titleKey?: string | undefined;
  readonly quiet?: boolean;
}) {
  const t = useText();
  return (
    <div
      className={cn(
        "@container",
        quiet
          ? // The words that scroll under it fade out over it, never cut through.
            "sticky bottom-0 border-t border-line bg-surface pt-4 pb-6 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-6 before:bg-linear-to-t before:from-surface"
          : "rounded-control bg-signal-tint p-2.5 md:p-3",
      )}
    >
      {titleKey === undefined ? null : <p className="pb-1 font-bold">{t(titleKey)}</p>}
      <div className="flex items-center justify-between gap-3 @max-[13rem]:flex-col @max-[13rem]:items-stretch">
        <p className={cn("min-w-0 text-meta", !quiet && "md:text-body")}>{t(textKey)}</p>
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
