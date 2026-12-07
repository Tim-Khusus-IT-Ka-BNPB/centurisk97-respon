import { BrandLockup, Icon, ThemeSwitch } from "@centurisk97/platform/kit";
import { Link, useLocation } from "react-router";
import { cn } from "../../lib/cn";
import { wholeLoadProps } from "../../lib/nav";
import { useText } from "../../lib/text";
import { useThemeSwitch } from "../../lib/themeSwitch";
import { LanguagePicker } from "./LanguagePicker";
import { NumbersSheet } from "./NumbersSheet";

// The band on every page: the skip to the page's own content, the way home, the language and the
// theme. On a public page it also has the way to the numbers to call, at every width; below 1024px
// the language and the theme sit in the bottom bar's Lainnya sheet, so the band stays one row.
export function SiteHeader({
  nav,
  width,
  languages = true,
  theme = true,
  sheet = false,
}: {
  readonly nav: boolean;
  readonly width: string;
  // On a report's pages the call icon opens the numbers over the draft, so nothing is left or fetched.
  readonly sheet?: boolean;
  // A page shown with no connection offers no language: picking one needs the service.
  readonly languages?: boolean;
  // Nor, on the page that says there is no signal, a theme.
  readonly theme?: boolean;
}) {
  const t = useText();
  const themeSwitch = useThemeSwitch();
  const { pathname } = useLocation();
  return (
    <header className="relative border-b border-line bg-header">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:inline-flex focus:min-h-target focus:items-center focus:rounded-control focus:bg-primary focus:px-4 focus:font-semibold focus:text-on-primary focus:shadow-float"
      >
        {t("nav.skip")}
      </a>
      <div
        className={cn(
          "mx-auto flex min-h-16 items-center justify-between gap-3 px-4 py-2 sm:gap-6 md:px-6 lg:min-h-[4.5rem]",
          width,
        )}
      >
        <div className="@container min-w-0 flex-1">
          {/* The home has no item in the wide row: its link, the logo, carries the mark there. */}
          <Link
            to="/"
            aria-current={pathname === "/" ? "page" : undefined}
            className="-mx-1 inline-flex min-h-target-min max-w-full items-center rounded-control px-1"
          >
            <BrandLockup name={t("app.brand")} organisation={t("home.contact.organisation")} />
          </Link>
        </div>
        <div className="flex shrink-0 items-center gap-2 lg:gap-4">
          {languages ? <LanguagePicker className={nav ? "hidden lg:inline-flex" : undefined} /> : null}
          {/* The numbers page, never a call: a tap in a pocket must not ring 112. */}
          {nav ? (
            <Link
              to="/numbers"
              {...wholeLoadProps("/numbers")}
              aria-label={t("nav.numbers")}
              title={t("nav.numbers")}
              className="inline-flex size-target-min items-center justify-center rounded-control text-ink hover:bg-sunken"
            >
              <Icon name="phone" />
            </Link>
          ) : null}
          {sheet ? <NumbersSheet /> : null}
          {/* A report's header keeps the language and the call at 320: the theme waits for more room. */}
          {theme ? (
            <ThemeSwitch {...themeSwitch} className={nav ? "hidden lg:block" : sheet ? "hidden sm:block" : undefined} />
          ) : null}
        </div>
      </div>
    </header>
  );
}
