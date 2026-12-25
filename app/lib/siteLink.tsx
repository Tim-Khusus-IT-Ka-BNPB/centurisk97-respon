import type { ComponentProps } from "react";
import { wholeLoadProps } from "./nav";
import { RouterLink } from "./routerLink";

// The link piece handed to a kit piece for a place of the public site. With no signal the site's one offline
// listener (lib/offlineLinks) makes it a page load the service worker answers; a page kept at install is always
// a whole page load. Pressed on its own page it leads to the top, also where the page is loaded again in its place.
export function SiteLink({ href, ...rest }: ComponentProps<typeof RouterLink>) {
  const toTop = () => {
    if (href === location.pathname) scrollTo({ top: 0, behavior: "instant" });
  };
  return <RouterLink href={href} onClick={toTop} {...wholeLoadProps(href)} {...rest} />;
}
