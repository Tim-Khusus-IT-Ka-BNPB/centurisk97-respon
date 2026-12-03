import { type ReactNode, useMemo } from "react";
import { makeText, type Texts } from "../../../src/copy/text";
import { cn } from "../../lib/cn";
import { TextContext } from "../../lib/text";
import { type BannerSigap, PageBanner } from "../organisms/PageBanner";
import { SideRail } from "../organisms/SideRail";
import { SiteFooter } from "../organisms/SiteFooter";
import { SiteHeader } from "../organisms/SiteHeader";
import { TabBar } from "../organisms/TabBar";

const SITE = "max-w-[72rem]";

// A page that draws its own frame (the desk) still needs its share of the copy.
export function WithTexts({ texts, children }: { readonly texts: Texts; readonly children: ReactNode }) {
  const text = useMemo(() => makeText(texts), [texts]);
  return <TextContext.Provider value={text}>{children}</TextContext.Provider>;
}

// Every page: the copy it was handed, the header band, its column, and on public pages the footer.
export function Page({
  texts,
  wide = false,
  publicPage = true,
  hero,
  banner,
  aside,
  children,
  dock,
}: {
  readonly texts: Texts;
  // Public pages use a wide container that fills the screen; the report uses one centred column.
  readonly wide?: boolean;
  readonly publicPage?: boolean;
  // A full-width opening band above the column, for the home.
  readonly hero?: ReactNode;
  // A text page's title band: its catalogue keys.
  readonly banner?: { readonly title: string; readonly lead?: string; readonly sigap?: BannerSigap };
  readonly children: ReactNode;
  // A column beside the content on a wide screen, as the report's progress beside its conversation.
  readonly aside?: ReactNode;
  // The message box, docked under the content column.
  readonly dock?: ReactNode;
}) {
  const text = useMemo(() => makeText(texts), [texts]);
  // The header, any band and the footer share the site's width; a page of one task keeps a narrower
  // column under them, centred.
  const width = wide || aside ? SITE : "max-w-[40rem]";
  return (
    <TextContext.Provider value={text}>
      <div
        className={cn(
          "flex min-h-dvh flex-col",
          // Room under the footer for the tab bar on a narrow screen, beside the rail on a wide one.
          publicPage && "pb-[calc(4.5rem+1px+env(safe-area-inset-bottom))] lg:ps-[4.75rem] lg:pb-0",
        )}
        lang={text("app.lang")}
      >
        {publicPage ? <SideRail /> : null}
        <SiteHeader nav={publicPage} width={SITE} />
        {hero}
        {banner ? <PageBanner titleKey={banner.title} leadKey={banner.lead} sigap={banner.sigap} /> : null}
        <main
          className={cn(
            "mx-auto grid w-full flex-1 grid-cols-1 px-4 md:px-6 md:pt-10",
            // The conversation keeps a phone's screen for itself, and fills it, so its box is at the bottom.
            dock ? "pt-4" : "content-start pt-8",
            aside ? "gap-10 lg:grid-cols-[minmax(0,1fr)_19rem]" : "",
            dock ? "" : "pb-8 md:pb-10",
            width,
          )}
        >
          <div className={cn("flex min-w-0 flex-col md:gap-6", dock ? "gap-4" : "gap-6")}>
            {children}
            {dock}
          </div>
          {aside ? (
            <aside className="hidden lg:block">
              <div className="sticky top-6">{aside}</div>
            </aside>
          ) : null}
        </main>
        {publicPage ? <SiteFooter width={SITE} /> : null}
        {publicPage ? <TabBar /> : null}
      </div>
    </TextContext.Provider>
  );
}
