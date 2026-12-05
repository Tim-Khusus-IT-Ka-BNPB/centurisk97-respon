import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";
import { Emblem } from "../atoms/Emblem";
import { KrisLogo } from "../atoms/KrisLogo";

// BNPB's emblem, its KRIS mark (the owner's choice, 3 December) and the service's name over BNPB's full
// name. In the header all of it follows the room left beside the buttons (the parent is its container):
// a phone has the emblem, the swirl and the name; more room brings the full name, then the whole KRIS
// mark. The footer has the KRIS mark on its own line.
export function BrandLockup({ tone = "page" }: { readonly tone?: "page" | "hero" }) {
  const t = useText();
  const hero = tone === "hero";
  return (
    <span className={cn("inline-flex items-center", hero ? "gap-3" : "gap-2 @[22rem]:gap-3")}>
      <span className="flex shrink-0 items-center gap-1 @[22rem]:gap-1.5">
        <Emblem size={hero ? 32 : 40} className={hero ? undefined : "size-8 @[22rem]:size-10"} />
        {hero ? null : <KrisLogo place="header" />}
      </span>
      {/* In the header the name takes a second line rather than run under the buttons (a narrow phone,
          large text). Where the text is so large that its longest word (about 4.4 of its own width) has
          no room beside the marks (76px), the brand is its marks and the name is read out only. */}
      <span
        className={cn(
          "flex flex-col leading-tight",
          hero ? "" : "min-w-0 text-balance @max-[calc(76px+4.4rem)]:sr-only",
        )}
      >
        <span
          className={cn(
            "font-bold tracking-[-0.01em]",
            hero ? "text-body text-on-hero" : "text-body leading-tight @[22rem]:text-card",
          )}
        >
          {t("app.brand")}
        </span>
        <span className={cn("text-meta", hero ? "text-on-hero-muted" : "hidden text-muted @[24.3rem]:block")}>
          {t("home.contact.organisation")}
        </span>
      </span>
    </span>
  );
}
