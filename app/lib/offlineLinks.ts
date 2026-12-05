// With no signal a link inside the app would ask the server which page it leads to and die there, so
// the tap does nothing. While the browser is offline, every plain click on a link to another page of
// this site becomes a full page load, which the service worker answers from its kept copy or with the
// page that says there is no signal. A jump within the page, a link marked data-offline-skip, and a
// click the page's own handler took (a close mark, a chooser opened in a dialog) are left to the page.
export function followLinksOffline(
  target: Document,
  go: (href: string) => void = (href) => target.location.assign(href),
): () => void {
  const pending = new WeakMap<Event, () => void>();
  // Before the page's handlers: hold back the router's own navigation (it skips a prevented click),
  // and note any handler that takes the click after us.
  const hold = (event: MouseEvent) => {
    if (navigator.onLine || event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
    if (link === null || link.target || link.hasAttribute("download")) return;
    if (link.hasAttribute("data-offline-skip")) return;
    const url = new URL(link.href);
    const here = new URL(target.location.href);
    if (url.origin !== here.origin) return;
    // A jump within the page needs nothing from the server. A link to the page already open is loaded
    // like any other: the router would ask the server for it again and die there.
    if (url.pathname === here.pathname && url.search === here.search && url.hash !== "") return;
    event.preventDefault();
    let handled = false;
    event.preventDefault = () => {
      handled = true;
    };
    pending.set(event, () => handled || go(url.href));
  };
  // After the page's handlers: load the page unless one of them took the click.
  const follow = (event: MouseEvent) => pending.get(event)?.();
  target.addEventListener("click", hold, true);
  target.addEventListener("click", follow);
  return () => {
    target.removeEventListener("click", hold, true);
    target.removeEventListener("click", follow);
  };
}
