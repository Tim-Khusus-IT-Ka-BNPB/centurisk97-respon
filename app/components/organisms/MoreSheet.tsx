import { type KeyboardEvent, type MouseEvent, type ReactNode, useRef } from "react";
import { useLocation } from "react-router";
import { cn } from "../../lib/cn";
import { isCurrent, NAV, type NavItem, SHEET_GROUPS } from "../../lib/nav";
import { useText } from "../../lib/text";
import { Icon } from "../atoms/Icon";
import { barCell, CellLabel } from "../molecules/BarCell";
import { LanguageLink } from "../molecules/LanguagePicker";
import { PlaceLink } from "../molecules/PlaceLink";
import { ThemeSwitch } from "../molecules/ThemeSwitch";

const row =
  "flex min-h-target-main w-full items-center gap-3 rounded-control px-3 text-body font-medium text-ink no-underline hover:bg-sunken";

function SheetRow({ item }: { readonly item: NavItem }) {
  const t = useText();
  const { pathname } = useLocation();
  const current = isCurrent(pathname, item.to);
  return (
    <li>
      <PlaceLink to={item.to} className={(here) => cn(row, here && "bg-selected font-bold")}>
        <Icon
          name={item.icon}
          className={cn("size-5 shrink-0", item === NAV.emergency ? "text-signal" : "text-primary")}
        />
        <span className="min-w-0 flex-1">{t(item.label)}</span>
        <Icon
          name={current ? "check" : "chevronRight"}
          className={cn("size-5 shrink-0", current ? "text-primary" : "text-muted")}
        />
      </PlaceLink>
    </li>
  );
}

function Group({ id, title, children }: { readonly id: string; readonly title: string; readonly children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <h3 id={id} className="px-3 text-meta font-semibold text-muted">
        {title}
      </h3>
      <ul className="flex flex-col gap-1">{children}</ul>
    </section>
  );
}

// Lainnya: the rest of the site in named groups, over the page and above the bar. A details element,
// so it opens and closes with no script and in every browser; it closes on each new page. With
// script, Escape, the close mark and a tap beside it close it and give the focus back to Lainnya.
export function MoreSheet() {
  const t = useText();
  const { pathname, search } = useLocation();
  const sheet = useRef<HTMLDetailsElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const close = () => {
    const details = sheet.current as HTMLDetailsElement;
    details.open = false;
    details.querySelector("summary")?.focus();
  };
  const closeClick = (event: MouseEvent) => {
    event.preventDefault();
    close();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && sheet.current?.open) close();
  };
  return (
    <details
      ref={sheet}
      key={pathname}
      className="group"
      onKeyDown={onKeyDown}
      onToggle={() => (sheet.current?.open ? title.current?.focus() : undefined)}
    >
      <summary
        className={cn(
          barCell(false),
          "cursor-pointer list-none group-open:font-bold group-open:text-primary group-open:before:absolute group-open:before:inset-x-4 group-open:before:top-0 group-open:before:h-[3px] group-open:before:bg-primary [&::-webkit-details-marker]:hidden",
        )}
      >
        <Icon name="menu" className="size-6 shrink-0" />
        <CellLabel>{t("nav.more")}</CellLabel>
      </summary>
      <span aria-hidden="true" onClick={close} className="fixed inset-0 -z-10 hidden bg-ink/40 group-open:block" />
      <div className="fixed inset-x-0 bottom-[calc(4.5rem+1px+env(safe-area-inset-bottom))] z-10 max-h-[calc(100dvh-7rem)] overflow-y-auto rounded-t-card border-t border-line bg-header shadow-float">
        <div className="mx-auto flex max-w-[40rem] flex-col gap-5 px-4 pt-3 pb-4">
          <div className="flex items-center justify-between gap-3">
            <h2 ref={title} tabIndex={-1} className="text-card font-bold">
              {t("nav.more")}
            </h2>
            <a
              href={`${pathname}${search}`}
              onClick={closeClick}
              aria-label={t("nav.sheet.close")}
              title={t("nav.sheet.close")}
              className="inline-flex size-target-min items-center justify-center rounded-control text-ink hover:bg-sunken"
            >
              <Icon name="x" />
            </a>
          </div>
          {SHEET_GROUPS.map(({ key, items }) => (
            <Group key={key} id={`sheet-${key}`} title={t(`nav.sheet.group.${key}`)}>
              {items.map((item) => (
                <SheetRow key={item.to} item={item} />
              ))}
            </Group>
          ))}
          <Group id="sheet-settings" title={t("nav.sheet.group.settings")}>
            <li>
              <LanguageLink className={row} />
            </li>
            <li>
              <ThemeSwitch
                withLabel
                className="[&_button]:w-full [&_button]:min-h-target-main [&_button]:justify-start"
              />
            </li>
          </Group>
          <PlaceLink
            to={NAV.privacy.to}
            className={() =>
              "inline-flex min-h-target-min items-center self-start px-3 text-meta text-muted underline hover:text-ink"
            }
          >
            {t(NAV.privacy.label)}
          </PlaceLink>
        </div>
      </div>
    </details>
  );
}
