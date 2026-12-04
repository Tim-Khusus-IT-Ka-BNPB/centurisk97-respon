import { BAR_START, NAV, type NavItem } from "../../lib/nav";
import { useText } from "../../lib/text";
import { Icon } from "../atoms/Icon";
import { barCell, CellLabel } from "../molecules/BarCell";
import { PlaceLink } from "../molecules/PlaceLink";
import { MoreSheet } from "./MoreSheet";

function Place({ item, tour }: { readonly item: NavItem; readonly tour?: string }) {
  const t = useText();
  return (
    <li className="min-w-0">
      <PlaceLink to={item.to} className={barCell} tour={tour}>
        <Icon name={item.icon} className="size-6 shrink-0" />
        <CellLabel>{t(item.label)}</CellLabel>
      </PlaceLink>
    </li>
  );
}

// Below 1024px the public pages' places sit in a bar at the bottom, where a thumb reaches: the home,
// Info daerah, the report in the middle as the one filled mark, Laporan saya, and Lainnya for the
// rest. The page's bottom space (Page) matches its height. It steps aside while a field is being
// typed in, so the keyboard does not push it over the field.
export function TabBar() {
  const t = useText();
  return (
    <nav
      aria-label={t("nav.bar.label")}
      className="hide-while-typing fixed inset-x-0 bottom-0 z-30 border-t border-line bg-header pb-[env(safe-area-inset-bottom)] shadow-dock lg:hidden"
    >
      <ul className="relative mx-auto grid max-w-[40rem] grid-cols-5 bg-header">
        {BAR_START.map((item) => (
          <Place key={item.to} item={item} />
        ))}
        <li className="min-w-0">
          <PlaceLink
            to={NAV.report.to}
            className={() =>
              "group/report flex h-18 flex-col items-center justify-start gap-0.5 px-1 pt-1.5 text-center text-[0.75rem] leading-tight font-bold text-ink no-underline"
            }
          >
            <span className="flex size-target items-center justify-center rounded-control bg-primary text-on-primary shadow-card group-hover/report:bg-[color-mix(in_oklab,var(--primary),var(--ink)_22%)]">
              <Icon name={NAV.report.icon} className="size-6" />
            </span>
            {t("nav.bar.report")}
          </PlaceLink>
        </li>
        <Place item={NAV.reports} tour="reports" />
        <li className="min-w-0">
          <MoreSheet />
        </li>
      </ul>
    </nav>
  );
}
