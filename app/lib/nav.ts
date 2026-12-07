import type { IconName } from "@centurisk97/platform/kit";

// The site menu's item for a page: the home only on itself, any other also on the pages under it.
export const isCurrent = (pathname: string, to: string): boolean =>
  to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`);

// The pages the service worker keeps at install. Every way to them is a whole page load, so a tap
// opens them as a reload does, from the kept copy too, and never asks the server's route map first.
const WHOLE = ["/prepare", "/numbers"] as const;
// A draft's own page is never in the worker's kept route map. A link to it drawn while the router could read
// only that map (a kept page, no signal) would be learned as no page at all, and a tap with signal back would
// end on the error page (Kia D1), so it loads whole too.
const DRAFT = /^\/report\/[^/?#]+/;
export const wholeLoad = (to: string): boolean =>
  DRAFT.test(to) || WHOLE.some((path) => to === path || to.startsWith(`${path}#`) || to.startsWith(`${path}?`));
// A link's props by that rule: a whole page load, whose route the router never needs to look up.
export const wholeLoadProps = (to: string) =>
  wholeLoad(to) ? ({ reloadDocument: true, discover: "none" } as const) : {};

export type NavItem = { readonly to: string; readonly icon: IconName; readonly label: string };

// One list of places, in one order, for the row, the bar, the sheet and the footer, so they never drift.
export const NAV = {
  home: { to: "/", icon: "house", label: "nav.home" },
  info: { to: "/info", icon: "sun", label: "nav.info" },
  feed: { to: "/feed", icon: "map", label: "nav.feed" },
  missing: { to: "/missing", icon: "userSearch", label: "nav.missing" },
  numbers: { to: "/numbers", icon: "phone", label: "nav.numbers" },
  help: { to: "/help", icon: "circleHelp", label: "help.title" },
  reports: { to: "/reports", icon: "inbox", label: "nav.reports" },
  report: { to: "/report", icon: "send", label: "nav.report" },
  emergency: { to: "/emergency", icon: "siren", label: "nav.emergency" },
  education: { to: "/prepare", icon: "lifeBuoy", label: "nav.education" },
  about: { to: "/about", icon: "info", label: "nav.about" },
  privacy: { to: "/privacy", icon: "shield", label: "nav.privacy" },
  photos: { to: "/about#about-photos", icon: "images", label: "nav.photos" },
} as const satisfies Record<string, NavItem>;

// The wide screen's row; the home is the logo, and Laporan saya and the report button stand apart.
export const ROW_PLACES: readonly NavItem[] = [NAV.info, NAV.feed, NAV.missing, NAV.numbers, NAV.help];

// The phone's bar before the report in its middle; Laporan saya and Lainnya follow it.
export const BAR_START: readonly NavItem[] = [NAV.home, NAV.info];

// The Lainnya sheet's groups; its settings group holds the language and the theme.
export const SHEET_GROUPS: readonly { readonly key: string; readonly items: readonly NavItem[] }[] = [
  { key: "emergency", items: [NAV.numbers, NAV.emergency] },
  { key: "services", items: [NAV.feed, NAV.missing] },
  { key: "guide", items: [NAV.help, NAV.education, NAV.about] },
];

// The footer's site map.
export const FOOTER_SERVICES: readonly NavItem[] = [
  NAV.report,
  NAV.emergency,
  NAV.missing,
  NAV.reports,
  NAV.info,
  NAV.feed,
];
export const FOOTER_HELP: readonly NavItem[] = [NAV.numbers, NAV.help, NAV.education];
export const FOOTER_ABOUT: readonly NavItem[] = [NAV.about, NAV.privacy, NAV.photos];
