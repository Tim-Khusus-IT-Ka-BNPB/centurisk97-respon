import { useCallback, useEffect, useState } from "react";

// Longer than a page may take to come: a load the reader stopped, or one that ended as a file, gives the control back.
export const AWAY_MS = 10_000;

// True from the call until the page is shown again, for a way the browser goes by itself, which the router knows
// nothing of. A page left is kept as it stood, and Back brings it so.
export function useAway(): readonly [away: boolean, leave: () => void] {
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!away) return;
    const timer = setTimeout(() => setAway(false), AWAY_MS);
    // Shown again, not for the first time, which on a slow line may come after the press.
    const back = (event: PageTransitionEvent) => {
      if (event.persisted) setAway(false);
    };
    window.addEventListener("pageshow", back);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pageshow", back);
    };
  }, [away]);
  return [away, useCallback(() => setAway(true), [])];
}

// Whether a click or a form sent takes the browser itself to another page of this site: nothing the page or its router
// took, no new tab, no file, no jump within the page.
export function leavesPage(event: Event, here: string): boolean {
  if (event.defaultPrevented) return false;
  const target = event.target as Element;
  if (event.type === "submit") return (target as HTMLFormElement).method !== "dialog";
  const { button, metaKey, ctrlKey, shiftKey, altKey } = event as MouseEvent;
  if (button !== 0 || metaKey || ctrlKey || shiftKey || altKey) return false;
  const link = target.closest("a[href]");
  if (link === null || link.hasAttribute("target") || link.hasAttribute("download")) return false;
  const [to, from] = [new URL(link.getAttribute("href") as string, here), new URL(here)];
  return to.origin === from.origin && (to.pathname !== from.pathname || to.search !== from.search || to.hash === "");
}

// The address a press leads to, as its link names it; a form sent has none.
export const linkOf = (event: Event) => (event.target as Element).closest("a")?.getAttribute("href") ?? null;

// Whether a press would make the browser start again while the page at that address is on its way: one on the same link.
// In the iPhone app any press or form that leads to a page would, as the app shows its page for no signal in place of a
// load cut short. In a browser a reader who thinks better of it still gets the last page asked for. Never a call.
export const startsAgain = (event: Event, here: string, coming: string | null): boolean =>
  leavesPage(event, here) &&
  (document.documentElement.dataset.shell === "ios" || (coming !== null && linkOf(event) === coming));
