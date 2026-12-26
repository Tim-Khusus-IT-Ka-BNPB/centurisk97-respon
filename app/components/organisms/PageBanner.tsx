import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";
import { NationMap } from "./NationMap";

const APP = { appName: "app.name" };

// The opening band of a text page: its title, large, and one short line of what it is for, on the navy the
// maps lie on, with the country's villages faint behind where a wide screen leaves them room beside the words.
// Beside them there, under them on a phone: what the page puts there, as help's search.
export function TitleBand({
  title,
  lead,
  above,
  children,
}: {
  readonly title: string;
  readonly lead?: string | null;
  // What stands over the title: the way back, or what kind of page this is.
  readonly above?: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <section className="navy relative isolate overflow-hidden">
      <NationMap className="absolute! top-1/2 right-0 -z-10 hidden w-[56rem] -translate-y-1/2 opacity-30 lg:block" />
      <div
        className={cn(
          "mx-auto grid max-w-[72rem] grid-cols-[minmax(0,1fr)] items-start gap-x-10 gap-y-4 px-4 pt-5 pb-6 md:px-6 md:pt-9 md:pb-10",
          children ? "min-[48rem]:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]" : null,
        )}
      >
        <div className="flex flex-col gap-2 md:gap-3.5">
          {above}
          <h1 className="text-display text-balance">{title}</h1>
          {lead ? <p className="max-w-[62ch] text-balance text-on-hero-muted md:text-card">{lead}</p> : null}
        </div>
        {children ? <div className="flex flex-col gap-4">{children}</div> : null}
      </div>
    </section>
  );
}

// The band of a page whose title and lead are lines of the catalogue.
export function PageBanner({
  titleKey,
  leadKey,
  ...band
}: {
  readonly titleKey: string;
  readonly leadKey?: string;
  readonly children?: ReactNode;
}) {
  const t = useText();
  return <TitleBand title={t(titleKey, APP)} lead={leadKey ? t(leadKey, APP) : null} {...band} />;
}
