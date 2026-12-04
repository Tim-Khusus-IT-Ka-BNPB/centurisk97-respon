import { cn } from "../../lib/cn";
import { NAV, ROW_PLACES } from "../../lib/nav";
import { useText } from "../../lib/text";
import { buttonStyles } from "../atoms/Button";
import { Icon } from "../atoms/Icon";
import { PlaceLink } from "../molecules/PlaceLink";

// A tab's look: the page open in the primary colour, bold, with a bar under it; a hover only fills.
const tab = (current: boolean) =>
  cn(
    "relative inline-flex min-h-target items-center gap-2 whitespace-nowrap rounded-control px-3 text-body no-underline transition-colors duration-100 motion-reduce:transition-none",
    current
      ? "font-bold text-primary after:absolute after:inset-x-3 after:-bottom-1 after:h-[3px] after:bg-primary"
      : "font-medium text-ink hover:bg-sunken",
  );

// From 1024px, the places with their names in a row under the header that stays on screen as the
// page scrolls. The home is the logo; Laporan saya and the report button keep the end of the row,
// and only the places scroll sideways when a language's names are too long for it.
export function NavRow({ width }: { readonly width: string }) {
  const t = useText();
  return (
    <nav aria-label={t("nav.main")} className="sticky top-0 z-30 hidden border-b border-line bg-header lg:block">
      <div
        className={cn("mx-auto grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 md:px-6", width)}
      >
        <ul className="fade-x flex gap-1 overflow-x-auto py-1">
          {ROW_PLACES.map(({ to, icon, label }) => (
            <li key={to} className="shrink-0">
              <PlaceLink to={to} className={tab}>
                <Icon name={icon} className="size-5 shrink-0" />
                {t(label)}
              </PlaceLink>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2 py-1">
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
