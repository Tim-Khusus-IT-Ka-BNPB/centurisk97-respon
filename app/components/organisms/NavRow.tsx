import { cn } from "../../lib/cn";
import { NAV, ROW_PLACES } from "../../lib/nav";
import { useText } from "../../lib/text";
import { buttonStyles } from "../atoms/Button";
import { Icon } from "../atoms/Icon";
import { PlaceLink } from "../molecules/PlaceLink";

// A tab's look: the page open in the primary colour, bold, with a bar under it; a hover only fills.
// Below 1280px the places drop their icons and tighten, so every name fits whole at 1024 in the
// longest language.
const tab = (current: boolean) =>
  cn(
    "relative inline-flex min-h-target items-center gap-2 whitespace-nowrap rounded-control px-2 text-body no-underline transition-colors duration-100 motion-reduce:transition-none xl:px-2.5",
    current
      ? "font-bold text-primary after:absolute after:inset-x-2 after:-bottom-1 after:h-mark after:bg-primary xl:after:inset-x-2.5"
      : "font-medium text-ink hover:bg-sunken",
  );

// From 1024px, the places with their names in a row under the header that stays on screen as the
// page scrolls. The home is the logo; Laporan saya and the report button keep the end of the row.
// Nothing hides under a fade: the row is sized to fit every name.
export function NavRow({ width }: { readonly width: string }) {
  const t = useText();
  return (
    <nav aria-label={t("nav.main")} className="sticky top-0 z-30 hidden border-b border-line bg-header lg:block">
      <div className={cn("mx-auto flex min-h-14 items-center justify-between gap-3 px-4 md:px-6", width)}>
        <ul className="flex min-w-0 gap-0.5 py-1">
          {ROW_PLACES.map(({ to, icon, label }) => (
            <li key={to} className="shrink-0">
              <PlaceLink to={to} className={tab}>
                <Icon name={icon} className="hidden size-5 shrink-0 xl:block" />
                {t(label)}
              </PlaceLink>
            </li>
          ))}
        </ul>
        <div className="flex shrink-0 items-center gap-2 py-1">
          <PlaceLink to={NAV.reports.to} className={tab} tour="reports">
            <Icon name={NAV.reports.icon} className="size-5 shrink-0" />
            {t(NAV.reports.label)}
          </PlaceLink>
          <PlaceLink
            to={NAV.report.to}
            marked={false}
            className={() => buttonStyles({ variant: "primary", className: "whitespace-nowrap no-underline" })}
          >
            <Icon name={NAV.report.icon} className="size-5 shrink-0" />
            {t(NAV.report.label)}
          </PlaceLink>
        </div>
      </div>
    </nav>
  );
}
