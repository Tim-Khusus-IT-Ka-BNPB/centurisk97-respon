import { BrandLockup, Icon, NumbersSheet, SiteHeader, ThemeSwitch } from "@centurisk97/platform/kit";
import { useState } from "react";
import { useLocation } from "react-router";
import { callNowRows, INFORMATION } from "../../lib/numbers";
import { RouterLink } from "../../lib/routerLink";
import { sheetKeys } from "../../lib/sheetKeys";
import { SiteLink } from "../../lib/siteLink";
import { useText } from "../../lib/text";
import { useThemeSwitch } from "../../lib/themeSwitch";
import { LanguagePicker } from "./LanguagePicker";
import { NotKept } from "./NotKept";

// The band no taller than its marks, so a public page and a report open high. The desk's own way in, which has
// neither the places nor the call, keeps the kit's height.
const LOW = "contents [&>header>div]:min-h-15 [&>header>div]:py-1";

// CallLink's look on the kit's own opener of the numbers. Both go while they are open, when the opener is only the
// cross that closes them; it keeps its width then, narrow enough for the service's name beside it at 320.
const CALL_OPENER =
  "contents [&_summary]:w-auto [&_summary]:min-w-[4.75rem] [&_summary]:gap-1.5 [&_summary]:text-card [&_summary]:font-bold [&>details:not([open])>summary]:text-signal-ink [&>details:not([open])>summary]:after:content-['112']";

// 112 in the emergency red, the number itself beside the phone, so it is read before anything is pressed. It leads
// to the numbers page, never to a call: a tap in a pocket must not ring 112.
function CallLink() {
  const t = useText();
  const name = `112 ${t("nav.numbers")}`;
  return (
    <SiteLink
      href="/numbers"
      aria-label={name}
      title={name}
      className="inline-flex min-h-target-min items-center gap-1.5 rounded-control px-2 text-card font-bold text-signal-ink no-underline hover:bg-danger-tint"
    >
      <Icon name="phone" />
      112
    </SiteLink>
  );
}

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
  const [languageLost, setLanguageLost] = useState(false);
  const { pathname } = useLocation();
  return (
    <div className={nav || sheet ? LOW : "contents"}>
      <SiteHeader
        skip={t("nav.skip")}
        home={{ href: "/", current: pathname === "/" }}
        brand={<BrandLockup name={t("app.brand")} organisation={t("home.contact.organisation")} />}
        link={RouterLink}
      >
        {languages ? (
          <LanguagePicker className={nav ? "hidden lg:inline-flex" : undefined} onLost={setLanguageLost} />
        ) : null}
        {nav ? <CallLink /> : null}
        {sheet ? (
          <div ref={sheetKeys} className={CALL_OPENER}>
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
          </div>
        ) : null}
        {/* A report's header keeps the language and the call at 320: the theme waits for more room. */}
        {theme ? (
          <ThemeSwitch {...themeSwitch} className={nav ? "hidden lg:block" : sheet ? "hidden sm:block" : undefined} />
        ) : null}
      </SiteHeader>
      {/* A line of its own under the band, ending where its switch stands. */}
      <NotKept
        failed={themeSwitch.failed || languageLost}
        className="border-b border-line bg-header px-[max(1rem,calc((100%-72rem)/2+1.5rem))] py-2 text-end"
      />
    </div>
  );
}
