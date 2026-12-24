import type { ApiCall } from "../../src/api/bridge";
import type { Nation } from "../../src/contract/outlook";
import { regencyRatio } from "../../src/domain/nationMap";
import { textVersion } from "../../src/platform/keys";

// A page's words never wait longer than this for its map.
const NATION_WAIT_MS = 500;

// The outlook over the country for a page that draws the nation's map: null, when none can be read in time, leaves the
// map its quiet dots.
export async function loadNation(api: ApiCall): Promise<Nation | null> {
  const read = async () => {
    const response = await api("GET", "/outlook/nation");
    return response.ok ? ((await response.json()) as Nation | null) : null;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(resolve, NATION_WAIT_MS, null);
  });
  return Promise.race([read().catch(() => null), late]).finally(() => clearTimeout(timer));
}

// A regency the nation's map names, with the shape of its own map (RegencyMap).
export type NamedRegency = Omit<Nation["marks"][number], "x" | "y" | "label"> & { readonly ratio: number };

// The first of them that has a map of its own, for a page that draws it large.
export function firstNamed(nation: Nation | null): NamedRegency | null {
  for (const { code, name, level, threats } of nation?.marks ?? []) {
    const ratio = regencyRatio(code);
    if (ratio !== null) return { code, name, level, threats, ratio };
  }
  return null;
}

const FOR_GOOD = "public, max-age=31536000, immutable";
const A_DAY = "public, max-age=86400";
// In the visitor's own browser alone.
const PRIVATE = "private, max-age=600";

const nothing = (status: number) => new Response(null, { status, headers: { "cache-control": "no-store" } });

// Where the API draws each map, by its name at the pages' address: /map/nation.svg?made=…, /map/regency.svg?code=32.01.
const DRAWN = new Map<string, (code: string) => string>([
  ["nation.svg", () => "/outlook/nation.svg"],
  ["regency.svg", (code) => `/places/regencies/${code}/map.svg`],
]);

// An answer of the API as a picture a browser keeps, which it never does with the answer itself.
async function picture(request: Request, answer: Response, keeping: string): Promise<Response> {
  if (!answer.ok) return nothing(answer.status < 500 ? 404 : answer.status);
  const svg = await answer.text();
  const etag = `W/"${await textVersion(svg)}"`;
  const headers = { "content-type": "image/svg+xml", "cache-control": keeping, etag };
  return request.headers.get("if-none-match")?.includes(etag)
    ? new Response(null, { status: 304, headers })
    : new Response(svg, { headers });
}

// The nation's map is kept for good when its address names the outlook it shows (?made=), a regency's land for a day.
export async function loadMap(request: Request, name: string, api: ApiCall): Promise<Response> {
  const asked = new URL(request.url).searchParams;
  const path = DRAWN.get(name)?.(encodeURIComponent(asked.get("code") ?? ""));
  if (path === undefined) return nothing(404);
  const answer = await api("GET", path);
  const version = answer.headers.get("x-version");
  return picture(request, answer, version === null ? A_DAY : asked.get("made") === version ? FOR_GOOD : "no-cache");
}

// The land around the village of the visitor's own draft: whose the draft is says who may see it, and its address says
// nothing of where that is.
export async function loadDraftLand(request: Request, draftId: string, api: ApiCall): Promise<Response> {
  return picture(request, await api("GET", `/drafts/${encodeURIComponent(draftId)}/land.svg`), PRIVATE);
}
