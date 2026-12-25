import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { type Location, useLocation, useNavigationType } from "react-router";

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
      if (jump) return `jump ${performance.now()}`;
      // The names are kept with the tab, so the secret of a tracking link is no part of one.
      return `${to.pathname}${to.search}${to.hash.startsWith("#t=") ? "" : to.hash}`;
    },
    [pathname, search, hash],
  );
}

// A page just opened stands in its place at once, and so does the same page asked for with another search: only a jump
// to a section glides. The router moves the page right after this, as its own part is drawn after the page's.
export function useStillOpening(): void {
  const { pathname, search } = useLocation();
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new address is a page just opened.
  useLayoutEffect(() => {
    document.documentElement.style.scrollBehavior = "auto";
    // Read once so that it counts: Chrome moves a page to its top by the style it last worked out.
    void getComputedStyle(document.documentElement).scrollBehavior;
  }, [pathname, search]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: as above.
  useEffect(() => {
    document.documentElement.style.removeProperty("scroll-behavior");
  }, [pathname, search]);
}

// Back from a section to the page as it was opened goes to where it was read. With no glide WebKit is at the section
// before the router notes that place, so it is noted at the press and as the page is read on, and gone to once the
// router has moved the page.
export function useBackToWhereRead(): void {
  const { pathname, search, hash } = useLocation();
  const back = useNavigationType() === "POP";
  const page = `${pathname}${search}`;
  const read = useRef<{ readonly page: string; readonly y: number } | null>(null);
  const section = useRef("");
  useEffect(() => {
    const note = () => {
      if (location.hash === "") read.current = { page: `${location.pathname}${location.search}`, y: scrollY };
    };
    const pressed = (event: MouseEvent) => {
      if ((event.target as Element).closest("a[href^='#']") !== null) note();
    };
    document.addEventListener("click", pressed, true);
    addEventListener("scroll", note, { passive: true });
    return () => {
      document.removeEventListener("click", pressed, true);
      removeEventListener("scroll", note);
    };
  }, []);
  useEffect(() => {
    if (back && hash === "" && section.current === page && read.current?.page === page) scrollTo(0, read.current.y);
    if (hash === "" && !back) read.current = null;
    section.current = hash === "" ? "" : page;
  }, [back, page, hash]);
}
