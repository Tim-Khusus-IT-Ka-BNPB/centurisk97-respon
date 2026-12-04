// With no signal a link inside the app would ask the server which page it leads to and die there, so
// the tap does nothing. While the browser is offline, every plain click on a link to another page of
// this site becomes a full page load, which the service worker answers from its kept copy or with the
// page that says there is no signal. One listener for the whole site, ahead of the router's own.
export function followLinksOffline(target: Document): () => void {
  const click = (event: MouseEvent) => {
    if (navigator.onLine || event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
    if (link === null || link.target || link.hasAttribute("download")) return;
    const url = new URL(link.href);
    const here = new URL(target.location.href);
    if (url.origin !== here.origin) return;
    // A jump within this page needs nothing from the server.
    if (url.pathname === here.pathname && url.search === here.search && url.hash !== "") return;
    event.preventDefault();
    event.stopPropagation();
    target.location.assign(url.href);
  };
  target.addEventListener("click", click, true);
  return () => target.removeEventListener("click", click, true);
}
