import { useEffect, useLayoutEffect } from "react";
import { useLocation } from "react-router";

// Longer than a double press takes, and wider than its two lie apart.
export const STRAY_MS = 600;
const STRAY_PX = 30;

// When the page in view took the place of another, on the clock a press is timed by; 0, the moment this page load was
// asked for, until then.
let changed = 0;
let drawn = false;
// When a press closed what lay over the page, on the same clock.
let uncovered = Number.NEGATIVE_INFINITY;
// The press before, and the page it was on.
let before = { at: Number.NEGATIVE_INFINITY, x: 0, y: 0, page: 0 };

// The dialog or the kit's sheet that lies over the page now.
const cover = () =>
  document
    .querySelector("dialog[open], details[open] > .fixed, details[open] > [data-scrim]")
    ?.closest("dialog, details");

// The second of two quick presses on a link lands on the page the first one opened, on whatever stands under the finger
// there, and beside a dialog or a sheet on what stood behind it: it does nothing at all. And nothing calls on a page
// that just came, wherever it is pressed. A later press works, and one by keyboard always.
export function useNoStrayPress(): void {
  const { pathname } = useLocation();
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new address is a new page.
  useLayoutEffect(() => {
    if (drawn) changed = performance.now();
    drawn = true;
  }, [pathname]);
  useEffect(() => {
    const isStray = ({ timeStamp: at, clientX: x, clientY: y }: MouseEvent, over: boolean) => {
      const again = at - before.at < STRAY_MS && Math.hypot(x - before.x, y - before.y) < STRAY_PX;
      // What the press opened in place of a sheet is meant to be pressed: only its double lands there by mistake.
      return again ? before.page !== changed || at - uncovered < STRAY_MS : !over && at - uncovered < STRAY_MS;
    };
    // The focus goes as a press goes down, before its click: into a field it would raise the phone's keyboard.
    const down = (event: MouseEvent) => {
      if (isStray(event, Boolean(cover()))) event.preventDefault();
    };
    const hold = (event: MouseEvent) => {
      if (event.detail === 0) return;
      const over = cover();
      const stray = isStray(event, Boolean(over));
      before = { at: event.timeStamp, x: event.clientX, y: event.clientY, page: changed };
      if (stray) event.stopPropagation();
      const calls = (event.target as Element).closest("a[href^='tel:']") !== null;
      if (stray || (calls && event.timeStamp - changed < STRAY_MS)) event.preventDefault();
      if (over)
        setTimeout(() => {
          if (!over.hasAttribute("open")) uncovered = event.timeStamp;
        });
    };
    document.addEventListener("mousedown", down, true);
    document.addEventListener("click", hold, true);
    return () => {
      document.removeEventListener("mousedown", down, true);
      document.removeEventListener("click", hold, true);
    };
  }, []);
}
