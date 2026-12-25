import { useHydrated } from "@centurisk97/platform/kit";
import { useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router";

// A page is told by its title, or by the part of it named here, which takes the focus while the page stays where the
// router put it. Where the page has put the focus somewhere itself, it stays there.
export function tellPage(part?: HTMLElement | null): void {
  if (document.activeElement !== document.body) return;
  const name = part ?? document.querySelector("h1");
  // A link keeps its place among what Tab reaches.
  if (name !== null && name.tabIndex < 0) name.setAttribute("tabindex", "-1");
  name?.focus({ preventScroll: true });
}

// A page that takes the place of another is told, as one the browser itself loads is: by its title, or the section its
// link leads to. So is the same page asked for something else, once what was pressed is gone from it: by the half of a
// switch that is on (data-told), where it has one. An address only put right by the page itself is no other page.
export function useToldPage(): void {
  const { pathname, search, hash } = useLocation();
  const replaced = useNavigationType() === "REPLACE";
  const loaded = useRef(!useHydrated());
  const shown = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new address is a page just opened.
  useEffect(() => {
    const [byBrowser, same] = [loaded.current, shown.current === pathname];
    loaded.current = false;
    shown.current = pathname;
    if (byBrowser || (same && replaced)) return;
    tellPage(document.getElementById(hash.slice(1)) ?? (same ? document.querySelector("[data-told]") : null));
  }, [pathname, search]);
}
