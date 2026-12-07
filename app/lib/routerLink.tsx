import type { ComponentProps } from "react";
import { Link } from "react-router";

// The link piece handed to a kit piece that draws links: one that changes the page in place.
export function RouterLink({ href, ...rest }: { readonly href: string } & Omit<ComponentProps<typeof Link>, "to">) {
  return <Link to={href} {...rest} />;
}
