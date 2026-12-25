import type { ReactNode } from "react";
import { cn } from "../../lib/cn";

// The conversation's column, for the cards and the message box alike: with the width for it, Sigap stands in the room
// before them.
export const talkColumn =
  "mx-auto w-full max-w-[46rem] ps-4 pe-4 md:ps-6 md:pe-6 min-[75rem]:pe-8 @min-[42rem]/talk:max-w-[58rem] @min-[42rem]/talk:ps-54";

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
    // In dark the shallows and a card are all but one shade: the page's own ground sets the cards apart. With large
    // letters the two sides give way first, so the conversation keeps a width to be read in.
    <div className="grid flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] bg-shoal in-data-[theme=dark]:bg-bg lg:grid-cols-[minmax(0,14.5rem)_minmax(min(24rem,45vw),1fr)_minmax(0,18rem)] lg:grid-rows-1 min-[75rem]:grid-cols-[minmax(0,clamp(17rem,19vw,21rem))_minmax(min(24rem,45vw),1fr)_minmax(0,clamp(19rem,24vw,30rem))]">
      {way}
      <div className="@container/talk flex min-w-0 flex-col">
        {/* A conversation grows from its message box up, as in a messenger. */}
        <div
          className={cn(
            talkColumn,
            "flex flex-1 flex-col gap-4 pt-4 pb-5 md:gap-5 md:pt-6",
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
