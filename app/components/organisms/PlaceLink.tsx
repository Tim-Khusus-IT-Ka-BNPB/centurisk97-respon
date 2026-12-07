import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { isCurrent, wholeLoadProps } from "../../lib/nav";

// A menu's link to one of the site's places, marked when it is the page open. With no signal the
// site's one offline listener (lib/offlineLinks) makes it a page load the service worker answers; a
// page kept at install is always a whole page load.
export function PlaceLink({
  to,
  className,
  children,
  tour,
  marked = true,
}: {
  readonly to: string;
  readonly className: (current: boolean) => string;
  readonly children: ReactNode;
  // The mark Sigap's tour finds the place by.
  readonly tour?: string;
  // A site map's link points the way and never marks the page open: one menu carries that mark.
  readonly marked?: boolean;
}) {
  const { pathname } = useLocation();
  const current = marked && isCurrent(pathname, to);
  return (
    <Link
      to={to}
      {...wholeLoadProps(to)}
      aria-current={current ? "page" : undefined}
      data-tour={tour}
      className={className(current)}
    >
      {children}
    </Link>
  );
}
