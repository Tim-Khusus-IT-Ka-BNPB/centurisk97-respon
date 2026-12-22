// The colour theme this browser picked, read before a page is drawn.
export const THEME_COOKIE = "theme";

// The parent this project owns alone: ksbnpb.io, for respon.ksbnpb.io, so auth reads the same theme.
// bnpb.go.id is shared with BNPB's other sites, so a host under it shares nothing.
export function sharedDomainOf(origin: string): string | undefined {
  const labels = new URL(origin).hostname.split(".");
  return labels.length === 3 ? labels.slice(1).join(".") : undefined;
}

// Under a parent others use too, a cookie that says who someone is carries the __Host- prefix: no
// sister site can set it. Elsewhere it keeps its name, so phones keep the one they hold.
export function ownCookieName(name: string, origin: string): string {
  const { hostname, protocol } = new URL(origin);
  const shared = protocol === "https:" && hostname.split(".").length > 3;
  return shared ? `__Host-${name}` : name;
}
