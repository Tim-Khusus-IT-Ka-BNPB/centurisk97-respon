import { buttonStyles, Icon } from "@centurisk97/platform/kit";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";

// When a life is at risk, before anything else on the page: the call to 112 and one other way. On a phone the two
// share the panel's width, one under the other where their words are long, and come before the note; below 360px the
// panel is tighter, so 112 sits above the bottom bar in every language.
export function DangerPanel({
  title,
  note,
  row = false,
  children,
}: {
  // The page's own heading, at its own level.
  readonly title: ReactNode;
  readonly note?: string;
  // The ways at the end of the line on a wide screen, for a panel as wide as the page.
  readonly row?: boolean;
  readonly children: ReactNode;
}) {
  const t = useText();
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-dock bg-signal-tint p-4 text-ink max-[359px]:gap-2 max-[359px]:p-3 md:p-6",
        row ? "md:grid md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:gap-x-10 md:gap-y-1" : "md:h-full",
      )}
    >
      {title}
      {note ? <p className={cn("order-last max-w-[52ch]", !row && "md:order-none")}>{note}</p> : null}
      <div
        className={cn(
          "flex flex-wrap gap-2 *:grow md:*:grow-0",
          row ? "md:col-start-2 md:row-span-2 md:row-start-1" : "md:mt-auto md:pt-3",
        )}
      >
        <a href="tel:112" className={buttonStyles({ variant: "signal", size: "main" })}>
          <Icon name="phone" />
          {t("notice.lifeLine.call")}
        </a>
        {children}
      </div>
    </div>
  );
}
