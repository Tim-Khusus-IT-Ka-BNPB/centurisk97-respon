import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";

// The plate is white in both themes so the mark's navy reads on a dark band; a contrast theme would
// repaint the plate with its own background, so it opts out.
const plate = "inline-flex shrink-0 rounded-chip bg-logo-plate forced-color-adjust-none";

// The whole mark's size, so its box is held before it draws.
const WHOLE = { width: 400, height: 93, decoding: "async" } as const;

// BNPB's KRIS mark (Kolaborasi, Responsif, Integratif, Sinkronisasi). In the header it follows the room
// its container has: the swirl alone in little room, the whole mark once the names fit beside it. The
// names beside it speak for it there; the footer's says what it is.
export function KrisLogo({ place }: { readonly place: "header" | "footer" }) {
  const t = useText();
  // The footer's loads with the page: kept at install, it draws from the phone at once, where a lazy one
  // would wait for a scroll to ask for it (IM4).
  if (place === "footer")
    return (
      <span className={cn(plate, "self-start p-1.5")}>
        <img src="/kris-logo.webp" {...WHOLE} alt={t("app.krisLogo")} className="h-auto w-40 max-w-none sm:w-48" />
      </span>
    );
  return (
    <span className={cn(plate, "p-0.5 @[31rem]:p-1")}>
      <img
        src="/kris-swirl.webp"
        width={144}
        height={144}
        alt=""
        decoding="async"
        className="size-7 max-w-none @[22rem]:size-9 @[31rem]:hidden"
      />
      <img
        src="/kris-logo.webp"
        {...WHOLE}
        alt=""
        className="hidden h-8 w-auto max-w-none @[31rem]:block @[34rem]:h-10"
      />
    </span>
  );
}
