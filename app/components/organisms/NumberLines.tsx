import { Icon } from "@centurisk97/platform/kit";
import { cn } from "../../lib/cn";

// 112 in the emergency red, large enough to be read from across a room: the whole panel is the call.
export function EmergencyCall({ label }: { readonly label: string }) {
  return (
    <a
      href="tel:112"
      className="@container flex flex-1 flex-col justify-between gap-3 rounded-dock bg-signal p-5 text-on-signal no-underline transition-colors duration-100 hover:bg-signal-deep motion-reduce:transition-none lg:p-7"
    >
      <span className="flex items-start justify-between gap-4">
        <b className="text-[5rem] supports-[font-size:1cqi]:text-[min(40cqi,10.5rem)] leading-[0.84] font-semibold tracking-[-0.05em]">
          112
        </b>
        <span
          aria-hidden="true"
          className="hidden size-12 shrink-0 items-center justify-center rounded-full bg-on-signal text-signal @min-[14rem]:flex lg:size-14"
        >
          <Icon name="phone" className="size-6" />
        </span>
      </span>{" "}
      <span className="text-card font-semibold lg:text-heading">{label}</span>
    </a>
  );
}

type NumberLine = {
  readonly number: string;
  readonly label: string;
  // What to know of the number before relying on it.
  readonly note?: string | undefined;
  // Where its messages are written, for a number that takes WhatsApp: the line opens the chat, and rings nobody.
  readonly chat?: string;
};

const SIZE = {
  large:
    "text-[min(16vw,3.25rem)] leading-none tracking-[-0.035em] md:text-[4rem] lg:text-[4.75rem] lg:tracking-[-0.04em]",
  small: "text-[min(12vw,2rem)] leading-none tracking-[-0.025em]",
} as const;

// A BPBD's own number, not a short national one: at a small size too it leaves no room beside it for who answers.
const LONG = 8;

// Numbers to call on hairlines, each line the call: the number first, then who answers. A large one has its words
// under it on a wide screen; a small one has them beside it, or under it where the number is long or the text large.
export function NumberLines({
  rows,
  size,
  className,
}: {
  readonly rows: readonly NumberLine[];
  readonly size: keyof typeof SIZE;
  readonly className?: string;
}) {
  return (
    <ul className={cn("grid grid-cols-[minmax(0,1fr)] gap-x-8", className)}>
      {rows.map(({ number, label, note, chat }) => (
        <li key={number} className="@container border-t border-line">
          <a
            {...(chat
              ? { href: chat, target: "_blank", rel: "noopener noreferrer" }
              : { href: `tel:${number.replace(/[^\d+]/g, "")}` })}
            className={cn(
              "group grid min-h-target-main grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-3.5 text-ink no-underline @max-[15rem]:grid-cols-[minmax(0,1fr)_auto]",
              size === "large" && "md:grid-cols-[minmax(0,1fr)_auto] md:py-5",
              number.length > LONG && "grid-cols-[minmax(0,1fr)_auto]",
            )}
          >
            <b
              className={cn(
                "min-w-[2.2em] font-semibold decoration-3 underline-offset-6 group-hover:underline",
                SIZE[size],
                size === "small" && number.length > LONG && "text-[min(8.4vw,2rem)] leading-none",
                chat && "text-[min(5.2vw,1.5rem)] leading-tight tracking-normal",
                number === "112" && "text-signal-ink",
              )}
            >
              {number}
            </b>{" "}
            <span
              className={cn(
                "min-w-0 @max-[15rem]:col-span-2 @max-[15rem]:col-start-1 @max-[15rem]:row-start-2",
                size === "large" && "md:col-span-2 md:col-start-1 md:row-start-2 lg:text-card",
                number.length > LONG && "col-span-2 col-start-1 row-start-2",
              )}
            >
              {label}
            </span>
            <Icon
              name={chat ? "messageSquare" : "phone"}
              className={cn("size-5 text-primary", number === "112" && "text-signal-ink")}
            />
          </a>
          {note ? <p className="pb-5 text-meta text-muted">{note}</p> : null}
        </li>
      ))}
    </ul>
  );
}
