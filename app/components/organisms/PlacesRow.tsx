import { buttonStyles, Icon, NavRow, NavTab } from "@centurisk97/platform/kit";
import type { ComponentProps } from "react";
import { useLocation } from "react-router";
import { isCurrent, NAV, ROW_PLACES } from "../../lib/nav";
import { SiteLink } from "../../lib/siteLink";
import { useText } from "../../lib/text";

// The kit's row, the place open underlined in BNPB's orange; its name stays navy and bold.
const ROW = "contents [&_[aria-current=page]]:after:bg-accent";

// The mark Sigap's tour finds Laporan saya by.
const ReportsLink = (props: ComponentProps<typeof SiteLink>) => <SiteLink {...props} data-tour="reports" />;

// From 1024px, the public site's places in the kit's menu row. The home is the logo; Laporan saya and the report
// button keep the end of the row. The row's places and Laporan saya are labels only, so the row stays one line at
// every width in the longest language (Balinese, since the feed became Situasi terkini).
export function PlacesRow() {
  const t = useText();
  const { pathname } = useLocation();
  return (
    <div className={ROW}>
      <NavRow
        label={t("nav.main")}
        places={ROW_PLACES.map(({ to, label }) => ({ href: to, label: t(label), current: isCurrent(pathname, to) }))}
        link={SiteLink}
      >
        <NavTab href={NAV.reports.to} current={isCurrent(pathname, NAV.reports.to)} link={ReportsLink}>
          {t(NAV.reports.label)}
        </NavTab>
        <SiteLink
          href={NAV.report.to}
          className={buttonStyles({ variant: "accent", className: "whitespace-nowrap no-underline" })}
        >
          <Icon name={NAV.report.icon} className="size-5 shrink-0" />
          {t(NAV.report.label)}
        </SiteLink>
      </NavRow>
    </div>
  );
}
