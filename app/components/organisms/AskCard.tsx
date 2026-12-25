import { breakAfterSlash, useMountFocus } from "@centurisk97/platform/kit";
import { type ComponentProps, type ReactNode, useState } from "react";
import { cn } from "../../lib/cn";
import type { SigapPose } from "../../lib/sigap";
import { SigapFigure } from "./SigapFigure";

// One step of a report: a white card, Sigap asking its question. The question takes focus when the card arrives,
// unless something else does. In little room its words flow round him and under him, at their full width.
export function AskCard({
  headingId,
  describedBy,
  title,
  lead,
  progress,
  pose,
  tall = true,
  focusHeading = true,
  notices,
  children,
  ...section
}: {
  readonly headingId: string;
  // What stands over the card and is to be read with its question.
  readonly describedBy?: string | undefined;
  readonly title: ReactNode;
  readonly lead?: ReactNode;
  readonly progress?: string | null;
  readonly pose: SigapPose;
  // On a phone Sigap stands large, unless what the card holds needs the room.
  readonly tall?: boolean;
  readonly focusHeading?: boolean;
  // Said before the question: what went wrong with the last answer.
  readonly notices?: ReactNode;
  readonly children?: ReactNode;
} & Omit<ComponentProps<"section">, "children" | "title" | "className">) {
  // Only as it arrives: a card that stays leaves the focus, and the page, where the reporter has them.
  const [arrives] = useState(focusHeading);
  const heading = useMountFocus<HTMLHeadingElement>(arrives);
  return (
    <section
      {...section}
      aria-labelledby={headingId}
      className={cn(
        "@container relative flex min-w-0 animate-settle flex-col gap-3 rounded-dock bg-surface p-4 min-[27rem]:mt-12 md:gap-4 md:p-6",
        "@min-[42rem]/talk:mt-4 @min-[42rem]/talk:min-h-60",
        tall && "mt-2",
      )}
    >
      {notices}
      <div className="flow-root @[23rem]:flex @[23rem]:gap-4">
        <SigapFigure pose={pose} tall={tall} />
        <div className="min-w-0 @[23rem]:flex-1 @[23rem]:self-center">
          <h2
            id={headingId}
            aria-describedby={describedBy}
            tabIndex={-1}
            ref={heading}
            autoFocus={arrives}
            className="text-heading"
          >
            {typeof title === "string" ? breakAfterSlash(title) : title}
          </h2>
          {progress ? <p className="mt-1.5 text-meta text-muted tabular-nums">{progress}</p> : null}
          {lead ? <p className="mt-1.5">{typeof lead === "string" ? breakAfterSlash(lead) : lead}</p> : null}
        </div>
      </div>
      {children}
    </section>
  );
}
