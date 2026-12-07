import { BrandLockup, IconLink, NumbersSheet, SiteHeader, ThemeSwitch } from "@centurisk97/platform/kit";
import { useLocation } from "react-router";
import { callNowRows, INFORMATION } from "../../lib/numbers";
import { RouterLink } from "../../lib/routerLink";
import { SiteLink } from "../../lib/siteLink";
import { useText } from "../../lib/text";
import { useThemeSwitch } from "../../lib/themeSwitch";
import { LanguagePicker } from "./LanguagePicker";

// What respon puts in the kit's header band: the way home, the language and the theme. On a public page it also
// has the way to the numbers to call, at every width; below 1024px the language and the theme sit in the bottom
// bar's Lainnya sheet, so the band stays one row. The home has no item in the wide row: its link, the logo,
// carries the mark there.
export function SiteBand({
  nav,
  languages = true,
  theme = true,
  sheet = false,
}: {
  readonly nav: boolean;
  // On a report's pages the call icon opens the numbers over the draft, so nothing is left or fetched: 112 is
  // two taps away on every step with signal, without it and with the service down.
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
    <SiteHeader
      skip={t("nav.skip")}
      home={{ href: "/", current: pathname === "/" }}
      brand={<BrandLockup name={t("app.brand")} organisation={t("home.contact.organisation")} />}
      link={RouterLink}
    >
      {languages ? <LanguagePicker className={nav ? "hidden lg:inline-flex" : undefined} /> : null}
      {/* The numbers page, never a call: a tap in a pocket must not ring 112. */}
      {nav ? <IconLink href="/numbers" label={t("nav.numbers")} icon="phone" link={SiteLink} /> : null}
      {sheet ? (
        <NumbersSheet
          label={t("nav.numbers")}
          close={t("nav.sheet.close")}
          rows={[...callNowRows(), INFORMATION[0]].map(({ number, label }) => ({
            number,
            label: t(label),
            first: number === "112",
          }))}
          caution={t("numbers.caution.112")}
        />
      ) : null}
      {/* A report's header keeps the language and the call at 320: the theme waits for more room. */}
      {theme ? (
        <ThemeSwitch {...themeSwitch} className={nav ? "hidden lg:block" : sheet ? "hidden sm:block" : undefined} />
      ) : null}
    </SiteHeader>
  );
}
