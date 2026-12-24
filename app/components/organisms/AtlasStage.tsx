import type { ReactNode } from "react";

// Situasi terkini's frame, and one event's: its title and its map as one navy stage, and a calm column of words docked on it. On a
// wide screen the stage stays, the whole height under the menu row, while the column beside it runs on; on a
// phone the map is a band and the column follows. Both keep to the site's own edges, which the header's words
// stand on, while the navy and the column's ground reach the screen's.
export function AtlasStage({
  title,
  lead,
  map,
  children,
}: {
  readonly title: string;
  readonly lead: string;
  readonly map: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="@container">
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:bg-hero">
        <section
          aria-labelledby="atlas-title"
          className="navy flex flex-col lg:sticky lg:top-[calc(3.5rem+1px)] lg:min-h-[max(30rem,calc(100dvh-3.5rem-1px))] lg:self-start"
        >
          <div className="flex flex-col gap-1 px-4 pt-4 pb-3 md:px-6 lg:gap-2 lg:pt-9 lg:pl-[max(1.5rem,calc(50cqw-34.5rem))]">
            <h1 id="atlas-title" className="text-display text-balance">
              {title}
            </h1>
            <p className="max-w-[44ch] text-pretty text-on-hero-muted max-lg:text-meta">{lead}</p>
          </div>
          {map}
        </section>
        {/* A plain width first: an iPad of iOS 15 knows no cqw, and the list would take the map's room. */}
        <div className="relative -mt-[18px] rounded-t-dock border-line bg-surface px-4 pt-4 pb-10 max-lg:border-t md:px-6 lg:mt-0 lg:min-h-[calc(100dvh-3.5rem-1px)] lg:w-[26rem] lg:supports-[width:1cqw]:w-[calc(max(1.5rem,50cqw-34.5rem)+clamp(24rem,36cqw,29rem))] lg:rounded-none lg:rounded-tl-dock lg:border-l lg:pt-7 lg:pr-[max(1.5rem,calc(50cqw-34.5rem))] lg:pl-8">
          <div className="flex flex-col gap-4">{children}</div>
        </div>
      </div>
    </div>
  );
}
