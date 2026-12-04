import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { useOnline } from "../../lib/hooks";
import { isCurrent } from "../../lib/nav";

// A menu's link to one of the site's places, marked when it is the page open. With no signal it is
// a page load the service worker answers from its kept copy, as a link inside the app would die
// asking the server which page it is.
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
  const online = useOnline();
  const current = marked && isCurrent(pathname, to);
  return (
    <Link
      to={to}
      reloadDocument={!online}
      aria-current={current ? "page" : undefined}
      data-tour={tour}
      className={className(current)}
    >
      {children}
    </Link>
  );
}
