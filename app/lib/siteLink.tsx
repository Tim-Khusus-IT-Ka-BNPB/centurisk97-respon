import type { ComponentProps } from "react";
import { wholeLoadProps } from "./nav";
import { RouterLink } from "./routerLink";

// The link piece handed to a kit piece for a place of the public site. With no signal the site's one offline
// listener (lib/offlineLinks) makes it a page load the service worker answers; a page kept at install is always
// a whole page load.
export function SiteLink({ href, ...rest }: ComponentProps<typeof RouterLink>) {
  return <RouterLink href={href} {...wholeLoadProps(href)} {...rest} />;
}
