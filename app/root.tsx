import { colors } from "@centurisk97/platform/colors";
import { useHydrated } from "@centurisk97/platform/kit";
import { type ReactNode, useEffect, useInsertionEffect } from "react";
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLocation,
  useMatches,
  useRevalidator,
  useRouteLoaderData,
} from "react-router";
import { languageFrom } from "../src/copy/languages";
import { makeText, type Texts } from "../src/copy/text";
import type { Route } from "./+types/root";
import styles from "./app.css?url";
import { FailedScreen } from "./components/organisms/FailedScreen";
import { NavProgress } from "./components/organisms/NavProgress";
import { FAILED_TEXTS } from "./lib/failedTexts";
import { openedKept, useKept } from "./lib/kept";
import { noteServiceTime, postKept, postKeptPhoto, sendKept, sendWhileOpen } from "./lib/offline";
import { followLinksOffline } from "./lib/offlineLinks";
import { openTappedWarnings } from "./lib/push";
import { useBackToWhereRead, useScrollKey, useStillOpening } from "./lib/scrollKey";
import { slideToSections } from "./lib/sectionRow";
import { useNoStrayPress } from "./lib/strayPress";
import { themeFromCookie } from "./lib/theme";
import { useTheme, useToldShell } from "./lib/themeSwitch";
import { useToldPage } from "./lib/toldPage";

// zod, on the desk's pages, tries to make code from text for speed, which a page's policy refuses. Told here, before it
// loads, not to: its own z.config says the same, but would bring all of zod to every page.
if (typeof document !== "undefined") Object.assign(globalThis, { __zod_globalConfig: { jitless: true } });

export const links: Route.LinksFunction = () => [
  { rel: "icon", href: "/favicon-32.png", type: "image/png", sizes: "32x32" },
  { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
  { rel: "manifest", href: "/manifest.webmanifest" },
];

// The site's address, so every page's share links are absolute; the main address every canonical
// link names, and whether a search engine may list pages here (production at the main address only);
// the theme this browser picked, so the page is drawn in it from the first paint; the language its
// public pages are in (the desk is Indonesian); and when the page was drawn, by the service's clock.
export const loader = ({ request, context }: Route.LoaderArgs) => ({
  origin: context.origin,
  mainOrigin: context.mainOrigin,
  indexable: context.indexable,
  theme: themeFromCookie(request.headers.get("cookie")),
  language: new URL(request.url).pathname.startsWith("/desk") ? "id" : languageFrom(request.headers.get("cookie")),
  drawnAtMs: Date.now(),
});

// Only a theme or a language picked changes them, and the page knows its own (lib/picked, its words). Left out of
// every refresh, they stay when it fails, and so does the theme.
export const shouldRevalidate = () => false;

// Every page has its own; this is what is left when the page cannot be shown.
export const meta: Route.MetaFunction = () => [
  { title: makeText(FAILED_TEXTS)("failed.page", { appName: "app.name" }) },
  { name: "robots", content: "noindex, nofollow" },
];

// A page that runs no script: the one the service worker shows at another page's address.
const useScript = () =>
  !useMatches().some((match) => (match.handle as { script?: boolean } | undefined)?.script === false);

export function Layout({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const script = useScript();
  const scrollKey = useScrollKey();
  useBackToWhereRead();
  const loaded = useRouteLoaderData<typeof loader>("root");
  // The words in view name their own language: another tab, or a page that came late, may hold other words than the
  // choice kept.
  const drawn = useMatches().at(-1)?.loaderData as { readonly texts?: Texts } | undefined;
  const language = drawn?.texts?.["app.lang"] ?? loaded?.language ?? "id";
  useToldShell(theme, language);
  // Marked once the script has taken the page over, with all it draws only for script in place.
  const hydrated = useHydrated();
  return (
    // The sticky menu row of a wide screen never covers a heading a link scrolls to.
    <html lang={language} data-theme={theme} data-hydrated={hydrated ? "" : undefined} className="lg:scroll-pt-18">
      <head>
        <meta charSet="utf-8" />
        {/* The page reaches the phone's edges, and the bars and sheets step around its corners, notch and home
            bar by the safe area the phone reports. */}
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content"
        />
        <meta name="color-scheme" content={theme} />
        {/* The browser bar takes the header band's colour. */}
        <meta name="theme-color" content={colors.sunken[theme]} />
        <Meta />
        {/* Its precedence keeps the sheet where a page that cannot be shown draws the head again: asked
            for anew with no signal, it would not come, and that page would be bare. */}
        <link rel="stylesheet" href={styles} precedence="app" />
        <Links />
      </head>
      <body className="font-sans text-body">
        {/* Behind a phone's status bar, in the header's colour, when the page reaches the top edge (the iOS app). */}
        <div aria-hidden="true" className="fixed inset-x-0 top-0 z-40 h-[env(safe-area-inset-top)] bg-header" />
        {children}
        {script ? <ScrollRestoration getKey={scrollKey} /> : null}
        {script ? <Scripts /> : null}
      </body>
    </html>
  );
}

// The service worker that opens pages seen before with no signal (LR-03); built pages only, as the dev
// server's modules change on every save. Checked past the HTTP cache, so a change to any of its parts
// (public/sw/) updates it.
function useOfflinePages() {
  useEffect(() => {
    if (import.meta.env.PROD && "serviceWorker" in navigator)
      void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => undefined);
  }, []);
}

// A report kept on this phone goes as soon as it gets through, on whatever page this phone opens
// (LR-05), and the page is read again so Laporan saya shows it. The one-tap page sends its own and
// shows the ticket.
function useKeptReportsSent() {
  const { pathname } = useLocation();
  const { revalidate } = useRevalidator();
  useEffect(() => {
    if (pathname === "/emergency") return;
    return sendWhileOpen(async () => {
      if ((await sendKept(postKept, postKeptPhoto)).sent.length > 0) void revalidate();
    });
  }, [pathname, revalidate]);
}

export default function App({ loaderData: { drawnAtMs } }: Route.ComponentProps) {
  // Before any part of the page looks at what waits here.
  useInsertionEffect(() => noteServiceTime(drawnAtMs, openedKept()), [drawnAtMs]);
  useOfflinePages();
  useEffect(() => followLinksOffline(document), []);
  useEffect(() => openTappedWarnings(), []);
  useEffect(() => slideToSections(document), []);
  useStillOpening();
  useNoStrayPress();
  useToldPage();
  useKeptReportsSent();
  useKept();
  return (
    <>
      <NavProgress />
      <Outlet />
    </>
  );
}

// In place of a page that cannot be shown. What waits on this phone goes from here too, once it gets through.
export function ErrorBoundary() {
  useEffect(() => sendWhileOpen(async () => void (await sendKept(postKept, postKeptPhoto))), []);
  return <FailedScreen />;
}
