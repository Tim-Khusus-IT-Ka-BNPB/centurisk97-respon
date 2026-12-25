import { useSyncExternalStore } from "react";
import { useLocation } from "react-router";

// The service worker marks a page it answered from its kept copy in the head (public/sw.js). React keeps
// head nodes it does not know across client navigations, so the mark is read once, when the page is
// first drawn here, and taken out; the page it opened at is remembered, and the first navigation after
// it ends it for good: every page reached from there was asked for fresh.
const mark = () => document.querySelector('meta[name="respon-kept"]');
let opened: boolean | undefined;
// Whether this document is the worker's kept copy, whatever page it went on to.
export const openedKept = (): boolean => {
  opened ??= mark() !== null;
  return opened;
};
let keptAt: string | null | undefined;
const read = (key: string) => {
  if (keptAt === undefined) {
    keptAt = openedKept() ? key : null;
    mark()?.remove();
  }
  if (keptAt !== key) keptAt = null;
  return keptAt !== null;
};

const noSubscribe = () => () => {};
// Whether the page in view is the worker's kept copy. Called by the root as well, so the mark is read
// on the first page whether or not that page shows the saved notice.
export function useKept() {
  const { key } = useLocation();
  return useSyncExternalStore(
    noSubscribe,
    () => read(key),
    () => false,
  );
}
