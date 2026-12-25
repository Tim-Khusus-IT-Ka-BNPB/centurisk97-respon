import { type FocusEvent, useEffect, useRef } from "react";

// A control can go with its own answer, as "Hapus" goes with its photo, and the focus would fall back to the top of the
// page. What `to` names takes it then, without a jump. The handler goes on the part that holds the controls.
export function useKeptFocus(to: (gone: Element) => HTMLElement | null): (event: FocusEvent<HTMLElement>) => void {
  const held = useRef<Element | null>(null);
  useEffect(() => {
    const gone = held.current;
    if (gone === null || gone.isConnected) return;
    held.current = null;
    if (document.activeElement === document.body) to(gone)?.focus({ preventScroll: true });
  });
  return (event) => {
    held.current = event.target;
  };
}
