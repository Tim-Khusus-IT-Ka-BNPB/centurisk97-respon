import { cn } from "../../lib/cn";
import { Icon } from "../atoms/Icon";

// A number to call now: the number first, who answers, and the mark of a call. It fills its cell, so
// rows that share a line of a grid share its height however long their words. Where large text leaves
// who answers no room beside a short number (a row under 12rem of that text), it takes the line below.
export function CallRow({
  number,
  label,
  first = false,
}: {
  readonly number: string;
  readonly label: string;
  // The one to call before the others.
  readonly first?: boolean;
}) {
  const short = number.length <= 4;
  return (
    <div className="@container h-full w-full">
      <a
        href={`tel:${number.replace(/[^\d+]/g, "")}`}
        className={cn(
          "grid h-full min-h-target-main w-full items-center gap-x-4 rounded-control border px-4 py-2.5 no-underline wrap-anywhere",
          short ? "grid-cols-[auto_minmax(0,1fr)_auto] @max-[12rem]:gap-y-1" : "grid-cols-[minmax(0,1fr)_auto]",
          first
            ? "border-signal bg-signal text-on-signal hover:bg-signal-deep"
            : "border-line bg-surface text-ink hover:border-signal",
        )}
      >
        {short ? <span className="min-w-[3ch] text-ticket font-extrabold tabular-nums">{number}</span> : null}{" "}
        <span className={cn("flex min-w-0 flex-col", short && "@max-[12rem]:col-span-3 @max-[12rem]:row-start-2")}>
          <span className="font-semibold">{label}</span> {short ? null : <span className="tabular-nums">{number}</span>}
        </span>
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-full",
            short && "@max-[12rem]:col-start-3",
            first ? "bg-on-signal text-signal" : "bg-signal-tint text-signal",
          )}
        >
          <Icon name="phone" className="size-5" />
        </span>
      </a>
    </div>
  );
}
