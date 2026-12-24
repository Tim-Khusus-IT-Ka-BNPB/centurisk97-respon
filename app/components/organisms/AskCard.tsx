import { breakAfterSlash, useMountFocus } from "@centurisk97/platform/kit";
import type { ComponentProps, ReactNode } from "react";
import type { SigapPose } from "../../lib/sigap";
import { SigapFigure } from "./SigapFigure";

// One step of a report: a white card, Sigap beside its question. The question takes focus when the card arrives,
// unless something else does. In little room its words flow round him and under him, at their full width.
export function AskCard({
  headingId,
  title,
  lead,
  progress,
  pose,
  focusHeading = true,
  notices,
  children,
  ...section
}: {
  readonly headingId: string;
  readonly title: ReactNode;
  readonly lead?: ReactNode;
  readonly progress?: string | null;
  readonly pose: SigapPose;
  readonly focusHeading?: boolean;
  // Said before the question: what went wrong with the last answer.
  readonly notices?: ReactNode;
  readonly children?: ReactNode;
} & Omit<ComponentProps<"section">, "children" | "title" | "className">) {
  const heading = useMountFocus<HTMLHeadingElement>(focusHeading);
  return (
    <section
      {...section}
      aria-labelledby={headingId}
      className="@container flex min-w-0 animate-settle flex-col gap-3 rounded-dock bg-surface p-4 md:mt-8 md:gap-4 md:p-6"
    >
      {notices}
      <div className="flow-root @[26rem]:flex @[26rem]:gap-4">
        <SigapFigure
          pose={pose}
          className="float-end ms-2 -mt-2 h-21 w-14 @[26rem]:-mt-16 @[26rem]:ms-0 @[26rem]:h-39 @[26rem]:w-25"
        />
        <div className="min-w-0 @[26rem]:flex-1 @[26rem]:self-center">
          <h2 id={headingId} tabIndex={-1} ref={heading} autoFocus={focusHeading} className="text-heading">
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
