import type { ReactNode } from "react";
import { Link } from "react-router";

// The link piece handed to a kit piece that draws links: one that changes the page in place.
export function RouterLink({
  href,
  ...rest
}: {
  readonly href: string;
  readonly rel: string;
  readonly className: string;
  readonly children: ReactNode;
}) {
  return <Link to={href} {...rest} />;
}
