import { useCallback } from "react";
import { type Location, useLocation } from "react-router";

// Under which name the router keeps how far each entry of the history was scrolled. A link to a section is the
// browser's own, so its entry has no key: under the one name all of them shared, Back between sections found the
// place just left and the page did not move. Each is kept by its address now, for a way back from another page; and
// a jump within the page asks by a name nothing is kept under, so it leads to its section.
export function useScrollKey(): (to: Location) => string {
  const { pathname, search, hash } = useLocation();
  return useCallback(
    (to) => {
      if (to.key !== "default" || to.hash === "") return to.key;
      const jump = to.hash !== hash && to.pathname === pathname && to.search === search;
      return jump ? `jump ${performance.now()}` : `${to.pathname}${to.search}${to.hash}`;
    },
    [pathname, search, hash],
  );
}
