import type { ReactNode } from "react";
import type { SigapScene } from "../../lib/sigap";
import { useText } from "../../lib/text";
import { SigapSays } from "../molecules/Sigap";

const APP = { appName: "app.name" };

export type BannerSigap = { readonly scene: SigapScene; readonly copy: string };

// The opening band of a text page: its title and what it is for, on the home's navy, on help its
// search, and on some pages Sigap beside them with a word for this page.
export function PageBanner({
  titleKey,
  leadKey,
  sigap,
  sigapOnPhone = true,
  children,
}: {
  readonly titleKey: string;
  readonly leadKey?: string;
  readonly sigap?: BannerSigap;
  // False where a phone needs the page's first control on its first screen: the page shows Sigap later.
  readonly sigapOnPhone?: boolean;
  readonly children?: ReactNode;
}) {
  const t = useText();
  return (
    // On the narrowest phones the band is tighter, so what a page leads with fits above the bottom bar.
    <section className="contours border-b-2 border-band-edge text-on-hero">
      <div className="relative mx-auto grid max-w-[72rem] items-end gap-6 px-4 py-8 max-[359px]:py-6 md:grid-cols-[minmax(0,1fr)_22rem] md:px-6 md:py-14">
        <div className="flex flex-col gap-3">
          <h1 className="max-w-[24ch] text-section font-extrabold tracking-[-0.01em] text-balance md:text-[2.5rem] md:tracking-[-0.02em] md:leading-[1.1]">
            {t(titleKey, APP)}
          </h1>
          {leadKey ? (
            <p className="max-w-[60ch] text-card text-on-hero-muted max-[359px]:text-body">{t(leadKey, APP)}</p>
          ) : null}
          {children}
        </div>
        {sigap ? (
          <div className={sigapOnPhone ? undefined : "hidden md:block"}>
            <SigapSays scene={sigap.scene} title={t(`${sigap.copy}.title`)} text={t(`${sigap.copy}.text`)} />
          </div>
        ) : null}
      </div>
    </section>
  );
}
