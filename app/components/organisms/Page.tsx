import { SitePage } from "@centurisk97/platform/kit";
import { type ReactNode, useMemo } from "react";
import { makeText, type Texts } from "../../../src/copy/text";
import { cn } from "../../lib/cn";
import { TextContext } from "../../lib/text";
import { PageBanner } from "./PageBanner";
import { PlacesRow } from "./PlacesRow";
import { SiteBand } from "./SiteBand";
import { SiteMap } from "./SiteMap";
import { TabBar } from "./TabBar";

// A page that draws its own frame (the desk) still needs its share of the copy.
export function WithTexts({ texts, children }: { readonly texts: Texts; readonly children: ReactNode }) {
  const text = useMemo(() => makeText(texts), [texts]);
  return <TextContext.Provider value={text}>{children}</TextContext.Provider>;
}

// Every page of respon in the kit's page frame: the copy it was handed, the header band, its column, and on
// public pages the menu row, the footer and the phone's bar.
export function Page({
  texts,
  wide = false,
  bleed = false,
  publicPage = true,
  connected = true,
  callSheet = false,
  report = false,
  hero,
  banner,
  aside,
  children,
}: {
  readonly texts: Texts;
  // Public pages use a wide container that fills the screen; the report uses one centred column.
  readonly wide?: boolean;
  // A page that opens on a map: its content reaches the screen's edges and keeps its own column.
  readonly bleed?: boolean;
  readonly publicPage?: boolean;
  // False on the page that says there is no signal: no switch there could reach the service.
  readonly connected?: boolean;
  // A report's pages: the header's call icon opens the numbers over the page.
  readonly callSheet?: boolean;
  // A report's page, edge to edge: what is in it lays out its own parts (ReportFrame).
  readonly report?: boolean;
  // A full-width opening band above the column, for the home.
  readonly hero?: ReactNode;
  // A text page's title band: its catalogue keys.
  readonly banner?: {
    readonly title: string;
    readonly lead?: string;
    // What Sigap says there, on the few pages where it helps.
    readonly sigap?: string;
    // What the band holds under its words, as help's search.
    readonly children?: ReactNode;
  };
  readonly children: ReactNode;
  // A column beside the content on a wide screen.
  readonly aside?: ReactNode;
}) {
  const text = useMemo(() => makeText(texts), [texts]);
  return (
    <TextContext.Provider value={text}>
      <SitePage
        lang={text("app.lang")}
        // Room under the footer for the bottom bar on a narrow screen. A band wider than its column (bleed) counts
        // the scrollbar into the screen's width, which would scroll the page sideways by as much.
        className={cn(
          publicPage && "overflow-x-clip pb-dock lg:pb-0",
          bleed && "[&_main]:max-w-none [&_main]:p-0",
          report && "report-page",
        )}
        header={<SiteBand nav={publicPage} languages={connected} theme={connected} sheet={callSheet} />}
        nav={publicPage ? <PlacesRow /> : null}
        hero={hero}
        banner={
          banner ? (
            <PageBanner titleKey={banner.title} leadKey={banner.lead} sigapKey={banner.sigap}>
              {banner.children}
            </PageBanner>
          ) : null
        }
        wide={wide}
        aside={aside}
        footer={publicPage ? <SiteMap /> : null}
        bar={publicPage ? <TabBar /> : null}
      >
        {children}
      </SitePage>
    </TextContext.Provider>
  );
}
