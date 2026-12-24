import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";
import { NationMap } from "./NationMap";
import { SigapAvatar } from "./SigapAvatar";

const APP = { appName: "app.name" };

// The opening band of a text page: its title, large, and one short line of what it is for, on the navy the
// maps lie on, with the country's villages faint behind where a wide screen leaves them room beside the words.
// Beside them there, under them on a phone: what the page puts there, as help's search, and, where Sigap has
// something of use to say, his face with that line.
export function PageBanner({
  titleKey,
  leadKey,
  sigapKey,
  children,
}: {
  readonly titleKey: string;
  readonly leadKey?: string;
  readonly sigapKey?: string;
  readonly children?: ReactNode;
}) {
  const t = useText();
  const beside = Boolean(sigapKey || children);
  return (
    <section className="navy relative isolate overflow-hidden border-b-2 border-band-edge">
      <NationMap className="absolute! top-1/2 right-0 -z-10 hidden w-[56rem] -translate-y-1/2 opacity-30 lg:block" />
      <div
        className={cn(
          "mx-auto grid max-w-[72rem] grid-cols-[minmax(0,1fr)] items-end gap-x-10 gap-y-4 px-4 pt-5 pb-6 md:px-6 md:pt-9 md:pb-10",
          beside && "md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]",
        )}
      >
        <div className="flex flex-col gap-2">
          <h1 className="text-display text-balance">{t(titleKey, APP)}</h1>
          {leadKey ? (
            <p className="max-w-[62ch] text-pretty text-on-hero-muted md:text-card">{t(leadKey, APP)}</p>
          ) : null}
        </div>
        {beside ? (
          <div className="flex flex-col gap-4">
            {children}
            {sigapKey ? (
              <p className="flex items-center gap-3 text-meta text-on-hero">
                <SigapAvatar className="size-11 ring-0" />
                <span className="min-w-0">{t(sigapKey)}</span>
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
