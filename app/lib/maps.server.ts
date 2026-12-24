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

const nothing = (status: number) => new Response(null, { status, headers: { "cache-control": "no-store" } });

// Where the API draws each map, by its name at the pages' address: /map/nation.svg?made=…,
// /map/regency.svg?code=32.01, /map/village.svg?code=32.01.01.1001.
const DRAWN = new Map<string, (code: string) => string>([
  ["nation.svg", () => "/outlook/nation.svg"],
  ["regency.svg", (code) => `/places/regencies/${code}/map.svg`],
  ["village.svg", (code) => `/places/villages/${code}/map.svg`],
]);

// A map as a picture a browser keeps, which it never does with an answer of the API: the nation's for good when its
// address names the outlook it shows (?made=), the land of a place for a day.
export async function loadMap(request: Request, name: string, api: ApiCall): Promise<Response> {
  const asked = new URL(request.url).searchParams;
  const path = DRAWN.get(name)?.(encodeURIComponent(asked.get("code") ?? ""));
  if (path === undefined) return nothing(404);
  const answer = await api("GET", path);
  if (!answer.ok) return nothing(answer.status < 500 ? 404 : answer.status);
  const svg = await answer.text();
  const version = answer.headers.get("x-version");
  const etag = `W/"${await textVersion(svg)}"`;
  const headers = {
    "content-type": "image/svg+xml",
    "cache-control": version === null ? A_DAY : asked.get("made") === version ? FOR_GOOD : "no-cache",
    etag,
  };
  return request.headers.get("if-none-match")?.includes(etag)
    ? new Response(null, { status: 304, headers })
    : new Response(svg, { headers });
}
