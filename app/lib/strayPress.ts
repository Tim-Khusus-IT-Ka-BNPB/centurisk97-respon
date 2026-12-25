import { useEffect, useLayoutEffect } from "react";
import { useLocation } from "react-router";

// Longer than a double press takes.
export const STRAY_MS = 600;

// When the page in view took the place of another, on the clock a press is timed by; 0, the moment this page load was
// asked for, until then.
let changed = 0;
let drawn = false;

// The second of two quick presses on a link lands on the page the first one opened, where a number to call may stand
// under the finger. Such a press never calls; a later one does, and one by keyboard always.
export function useNoStrayCalls(): void {
  const { pathname } = useLocation();
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new address is a new page.
  useLayoutEffect(() => {
    if (drawn) changed = performance.now();
    drawn = true;
  }, [pathname]);
  useEffect(() => {
    const hold = (event: MouseEvent) => {
      const stray = event.detail > 0 && event.timeStamp - changed < STRAY_MS;
      if (stray && (event.target as Element).closest("a[href^='tel:']")) event.preventDefault();
    };
    document.addEventListener("click", hold, true);
    return () => document.removeEventListener("click", hold, true);
  }, []);
}
