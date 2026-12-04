import type { ApiCall } from "../../src/api/bridge";
import type { MeResponse } from "../../src/contract/draft";
import type { MissingMine } from "./missingTypes";

export type OwnReportsLoad = {
  // Null when the service did not answer: a page says it could not read them, never that there are none.
  readonly me: MeResponse | null;
  readonly missing: readonly MissingMine[] | null;
};

// Laporan saya's two reads, for the home's summary and the page of its own: the sent reports and
// open drafts of this device's numbers, and the missing persons it reported. A device that never said
// who reports is refused the second (401) and so has none; any other answer that is not a list (a
// limit, the service down) is a read that failed, never "none".
export async function loadOwnReports(api: ApiCall): Promise<OwnReportsLoad> {
  const [response, sought] = await Promise.all([api("GET", "/me"), api("GET", "/missing/mine")]);
  const me = response.ok ? ((await response.json()) as MeResponse) : null;
  const missing = sought.ok ? ((await sought.json()) as MissingMine[]) : sought.status === 401 ? [] : null;
  return { me, missing };
}

// A page whose reads failed answers 503, so the service worker keeps the good copy it has and shows
// that one instead of overwriting it with the failure.
export const ownReportsStatus = (own: OwnReportsLoad) => (own.me === null || own.missing === null ? 503 : 200);

// A tracking link pasted from another device: its token, or null for anything else. A ticket number
// alone never opens a report, for anyone holding it could read it.
// The link's secret: 32 hexadecimal characters (decisions.md, Tracking link).
const TOKEN = /^[0-9a-f]{32}$/i;
export function trackingToken(pasted: string): string | null {
  const url = URL.canParse(pasted.trim(), "http://x") ? new URL(pasted.trim(), "http://x") : null;
  if (url === null || url.pathname !== "/track") return null;
  const token = new URLSearchParams(url.hash.replace(/^#/, "")).get("t") ?? "";
  return TOKEN.test(token) ? token : null;
}
