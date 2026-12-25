import { useHydrated } from "@centurisk97/platform/kit";
import { useEffect, useRef } from "react";
import { useLocation } from "react-router";

// A page that takes the place of another is told by its name, as one the browser itself loads is: its title takes the
// focus, or the section its link leads to, and the page stays where the router put it. Where the new page has put the
// focus somewhere itself, it stays there.
export function useToldPage(): void {
  const { pathname, hash } = useLocation();
  const loaded = useRef(!useHydrated());
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new address is a page just opened.
  useEffect(() => {
    const byBrowser = loaded.current;
    loaded.current = false;
    if (byBrowser || document.activeElement !== document.body) return;
    const name = document.getElementById(hash.slice(1)) ?? document.querySelector("h1");
    name?.setAttribute("tabindex", "-1");
    name?.focus({ preventScroll: true });
  }, [pathname]);
}
