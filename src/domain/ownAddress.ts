// Whether an address opens a page of this site: a path that, read as a browser reads it, stays on the site that
// `here`, any address of it, names. Not URL.parse: older phones have none.
export function isOwnAddress(address: unknown, here: string): address is string {
  if (typeof address !== "string" || !address.startsWith("/")) return false;
  try {
    return new URL(address, here).origin === new URL(here).origin;
  } catch {
    return false;
  }
}
