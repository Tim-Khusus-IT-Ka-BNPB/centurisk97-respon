import { type ReactNode, useMemo } from "react";
import { makeText, type Texts } from "../../../src/copy/text";
import { cn } from "../../lib/cn";
import { TextContext } from "../../lib/text";
import { NavRow } from "../organisms/NavRow";
import { type BannerSigap, PageBanner } from "../organisms/PageBanner";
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
  connected = true,
  callSheet = false,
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
  // False on the page that says there is no signal: no switch there could reach the service.
  readonly connected?: boolean;
  // A report's pages: the header's call icon opens the numbers over the page.
  readonly callSheet?: boolean;
  // A full-width opening band above the column, for the home.
  readonly hero?: ReactNode;
  // A text page's title band: its catalogue keys.
  readonly banner?: {
    readonly title: string;
    readonly lead?: string;
    readonly sigap?: BannerSigap;
    readonly sigapOnPhone?: boolean;
    // What the band holds under its words, as help's search.
    readonly children?: ReactNode;
  };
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
          // Room under the footer for the bottom bar on a narrow screen.
          publicPage && "pb-dock lg:pb-0",
        )}
        lang={text("app.lang")}
      >
        <SiteHeader nav={publicPage} width={SITE} languages={connected} theme={connected} sheet={callSheet} />
        {publicPage ? <NavRow width={SITE} /> : null}
        {/* The skip link's mark: the page's own opening band and content, after the menus. */}
        <div id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
          {hero}
          {banner ? (
            <PageBanner
              titleKey={banner.title}
              leadKey={banner.lead}
              sigap={banner.sigap}
              sigapOnPhone={banner.sigapOnPhone}
            >
              {banner.children}
            </PageBanner>
          ) : null}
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
                <div className={cn("sticky", publicPage ? "top-20" : "top-6")}>{aside}</div>
              </aside>
            ) : null}
          </main>
        </div>
        {publicPage ? <SiteFooter width={SITE} /> : null}
        {publicPage ? <TabBar /> : null}
      </div>
    </TextContext.Provider>
  );
}
