import type { ReactNode } from "react";
import { cn } from "../../lib/cn";

// The three parts of a report's page: the way through it, the conversation, and the land it is about. A phone has the
// way as a slim trail over the conversation, and the land waits for a wider screen. The page itself scrolls; on a
// wide screen the two sides stay beside it.
export function ReportFrame({
  way,
  land,
  dock,
  children,
}: {
  readonly way: ReactNode;
  readonly land: ReactNode;
  // The message box, under the conversation and at hand on every step.
  readonly dock?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    // In dark the shallows and a card are all but one shade: the page's own ground sets the cards apart.
    <div className="grid flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] bg-shoal in-data-[theme=dark]:bg-bg lg:grid-cols-[14.5rem_minmax(0,1fr)_18rem] lg:grid-rows-1 min-[75rem]:grid-cols-[clamp(17rem,23vw,21rem)_minmax(0,1fr)_clamp(20rem,28vw,30rem)]">
      {way}
      <div className="flex min-w-0 flex-col">
        {/* A conversation grows from its message box up, as in a messenger. */}
        <div
          className={cn(
            "mx-auto flex w-full max-w-[46rem] flex-1 flex-col gap-4 px-4 pt-4 pb-5 md:gap-5 md:px-6 md:pt-6 min-[75rem]:px-8",
            dock ? "justify-end" : "md:pb-8",
          )}
        >
          {children}
        </div>
        {dock}
      </div>
      {land}
    </div>
  );
}
