import { useEffect, useLayoutEffect } from "react";
import { useLocation } from "react-router";

// Longer than a double press takes.
export const STRAY_MS = 600;

// When the page in view took the place of another, on the clock a press is timed by; 0, the moment this page load was
// asked for, until then.
let changed = 0;
let drawn = false;
// When a press closed what lay over the page, on the same clock.
let uncovered = Number.NEGATIVE_INFINITY;

// The dialog or the kit's sheet that lies over the page now.
const cover = () =>
  document
    .querySelector("dialog[open], details[open] > .fixed, details[open] > [data-scrim]")
    ?.closest("dialog, details");

// The second of two quick presses on a link lands on the page the first one opened, where a number to call may stand
// under the finger. Such a press never calls; a later one does, and one by keyboard always. Beside a dialog or a sheet
// it falls on what stood behind it, and does nothing at all.
export function useNoStrayPress(): void {
  const { pathname } = useLocation();
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new address is a new page.
  useLayoutEffect(() => {
    if (drawn) changed = performance.now();
    drawn = true;
  }, [pathname]);
  useEffect(() => {
    const hold = (event: MouseEvent) => {
      if (event.detail === 0) return;
      const covered = event.timeStamp - uncovered < STRAY_MS;
      if (covered) event.stopPropagation();
      const calls = (event.target as Element).closest("a[href^='tel:']") !== null;
      if (covered || (calls && event.timeStamp - changed < STRAY_MS)) event.preventDefault();
      const over = cover();
      if (over)
        setTimeout(() => {
          if (!over.hasAttribute("open")) uncovered = event.timeStamp;
        });
    };
    document.addEventListener("click", hold, true);
    return () => document.removeEventListener("click", hold, true);
  }, []);
}
