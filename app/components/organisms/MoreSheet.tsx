import { Icon, MenuSheet, SheetGroup, SheetRow, sheetRowStyles, ThemeSwitch } from "@centurisk97/platform/kit";
import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { cn } from "../../lib/cn";
import { isCurrent, NAV, SHEET_GROUPS } from "../../lib/nav";
import { SiteLink } from "../../lib/siteLink";
import { useText } from "../../lib/text";
import { useThemeSwitch } from "../../lib/themeSwitch";
import { barCell, CellLabel } from "./BarCell";
import { LanguageLink } from "./LanguagePicker";
import { NotKept } from "./NotKept";

// Lainnya: the rest of the site in the kit's sheet, in named groups, over the page and above the bar. Its opener
// is the bar's last cell, marked as the cell of the page open while the sheet is open. It closes on each new
// page; its settings group holds the language and the theme.
export function MoreSheet() {
  const t = useText();
  const themeSwitch = useThemeSwitch(true);
  const { pathname, search } = useLocation();
  // The theme is the sheet's last row: what is said under it comes into view on a screen the sheet is taller than.
  const theme = useRef<HTMLLIElement>(null);
  const { failed } = themeSwitch;
  useEffect(() => {
    if (failed) theme.current?.scrollIntoView({ block: "nearest" });
  }, [failed]);
  return (
    <MenuSheet
      key={pathname}
      title={t("nav.more")}
      trigger={{
        className: cn(
          barCell(false),
          "group-open:font-bold group-open:text-primary group-open:before:absolute group-open:before:top-0 group-open:before:left-1/2 group-open:before:h-mark group-open:before:w-8 group-open:before:-translate-x-1/2 group-open:before:bg-accent",
        ),
        children: (
          <>
            <Icon name="menu" className="size-6 shrink-0" />
            <CellLabel>{t("nav.more")}</CellLabel>
          </>
        ),
      }}
      close={{ label: t("nav.sheet.close"), href: `${pathname}${search}` }}
      foot={{ href: NAV.privacy.to, label: t(NAV.privacy.label), current: isCurrent(pathname, NAV.privacy.to) }}
      link={SiteLink}
      className="bottom-dock"
    >
      {SHEET_GROUPS.map(({ key, items }) => (
        <SheetGroup key={key} id={`sheet-${key}`} title={t(`nav.sheet.group.${key}`)}>
          {items.map((item) => (
            <SheetRow
              key={item.to}
              href={item.to}
              icon={item.icon}
              tone={item === NAV.emergency ? "signal" : "primary"}
              label={t(item.label)}
              current={isCurrent(pathname, item.to)}
              link={SiteLink}
            />
          ))}
        </SheetGroup>
      ))}
      <SheetGroup id="sheet-settings" title={t("nav.sheet.group.settings")}>
        <li>
          <LanguageLink className={sheetRowStyles} />
        </li>
        <li ref={theme}>
          <ThemeSwitch
            {...themeSwitch}
            className="[&_button]:w-full [&_button]:min-h-target-main [&_button]:justify-start [&_button]:gap-3"
          />
          <NotKept failed={failed} className="px-3 pb-2" />
        </li>
      </SheetGroup>
    </MenuSheet>
  );
}
