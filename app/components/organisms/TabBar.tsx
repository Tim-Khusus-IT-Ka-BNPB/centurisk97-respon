import { Icon } from "@centurisk97/platform/kit";
import { BAR_START, NAV, type NavItem } from "../../lib/nav";
import { useText } from "../../lib/text";
import { barCell, CellLabel } from "./BarCell";
import { MoreSheet } from "./MoreSheet";
import { PlaceLink } from "./PlaceLink";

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
      data-site-bar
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
              "group/report flex h-bar flex-col items-center justify-start gap-0.5 px-1 pt-1.5 text-center text-tab font-bold text-ink no-underline"
            }
          >
            {/* 36px, so its label sits level with the others' one-line labels; the whole cell is what is pressed. */}
            <span className="flex size-9 items-center justify-center rounded-control bg-primary text-on-primary shadow-card group-hover/report:bg-primary-deep">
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
