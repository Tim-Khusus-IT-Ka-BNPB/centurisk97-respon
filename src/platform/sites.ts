import type { Settings } from "./settings";

// One server may answer on several addresses. Each is a site of its own: its links, its Origin check
// and its sign-in name the address the visitor opened. The first is the main one.
export function sitesOf(settings: Settings): readonly [Settings, ...Settings[]] {
  return [
    settings,
    ...settings.otherSites.map(({ origin, issuer }) => ({
      ...settings,
      appOrigin: origin,
      auth: settings.auth && { ...settings.auth, issuer },
    })),
  ];
}

const LOOPBACK = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;

// Which site a Host header names: only a listed one, or the main one for the container's own health
// check. A server with one address answers on it whatever the header says. -1: none.
export function siteIndex(sites: readonly Settings[], host: string | undefined): number {
  if (sites.length === 1) return 0;
  const name = (host ?? "").toLowerCase();
  const found = sites.findIndex((site) => new URL(site.appOrigin).host === name);
  return found === -1 && LOOPBACK.test(name) ? 0 : found;
}
