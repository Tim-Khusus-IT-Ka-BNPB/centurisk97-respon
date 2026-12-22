import { LANGUAGE_COOKIE, languageFrom } from "../copy/languages";
import { FEED_PERIODS } from "../domain/feedPeriod";
import { SELECTABLE_HAZARD_TYPES } from "../domain/hazards";
import type { EdgeCache } from "../ports/edgeCache";
import { FEED_KEPT } from "../services/kept";
import { THEME_COOKIE } from "./cookies";

const PAGE_SECONDS = 30;
const LARGEST_BYTES = 1024 * 1024;

type Allowed = Readonly<Record<string, (value: string) => boolean>>;

const oneOf = (values: readonly string[]) => (value: string) => values.includes(value);

// The pages drawn the same for everyone who carries nothing: each with its route, and the queries it may hold. Any
// other page, query or cookie is drawn for its visitor alone. A page that shows what residents wrote is never here.
const PAGES: Readonly<Record<string, { readonly route: string; readonly query?: Allowed }>> = {
  "/": { route: "routes/home" },
  "/report": { route: "routes/start", query: { emergency: oneOf(["1"]) } },
  "/feed": {
    route: "routes/feed",
    query: {
      mode: oneOf(["peringatan"]),
      hazard: oneOf(SELECTABLE_HAZARD_TYPES),
      period: oneOf(FEED_PERIODS),
    },
  },
  "/info": { route: "routes/info", query: { regency: (value) => /^\d{2}\.\d{2}$/.test(value) } },
  "/numbers": { route: "routes/numbers" },
  "/prepare": { route: "routes/prepare" },
  "/help": { route: "routes/help" },
  "/about": { route: "routes/about" },
  "/privacy": { route: "routes/privacy" },
  "/offline": { route: "routes/offline" },
};

// The page an address names: itself, or its data for a tap inside the app.
const pageOf = (pathname: string): string =>
  pathname === "/_root.data" ? "/" : pathname.endsWith(".data") ? pathname.slice(0, -".data".length) : pathname;

function mayBeAsked(url: URL): boolean {
  const path = pageOf(url.pathname);
  const page = Object.hasOwn(PAGES, path) ? PAGES[path] : undefined;
  if (page === undefined) return false;
  const names = [...url.searchParams.keys()];
  if (new Set(names).size !== names.length) return false;
  return names.every((name) => {
    const value = url.searchParams.get(name) as string;
    if (name === "_routes") return url.pathname !== path && value === page.route;
    const allowed = page.query && Object.hasOwn(page.query, name) ? page.query[name] : undefined;
    return allowed?.(value) === true;
  });
}

// The same request with nothing of its visitor but the theme and the language they picked, and the address their
// reads are counted under; null when it carries anything more, which might change the page.
function plainOf(request: Request): { readonly key: string; readonly request: Request } | null {
  const url = new URL(request.url);
  if (request.method !== "GET" || request.headers.has("authorization") || !mayBeAsked(url)) return null;
  const cookie = request.headers.get("cookie") ?? "";
  const cookies = cookie.split(";").flatMap((one) => (one.trim() === "" ? [] : [one.trim()]));
  if (!cookies.every((one) => one.startsWith(`${THEME_COOKIE}=`) || one.startsWith(`${LANGUAGE_COOKIE}=`))) return null;
  const theme = cookies.includes(`${THEME_COOKIE}=dark`) ? "dark" : "light";
  const picked = `${THEME_COOKIE}=${theme}; ${LANGUAGE_COOKIE}=${languageFrom(cookie)}`;
  const headers = new Headers({ cookie: picked });
  const address = request.headers.get("x-client-address");
  if (address !== null) headers.set("x-client-address", address);
  url.searchParams.sort();
  // The feed's begin as what it is drawn from, so an officer's change forgets both.
  const kind = pageOf(url.pathname) === "/feed" ? FEED_KEPT : "page";
  return { key: `${kind} ${picked} ${url.pathname}${url.search}`, request: new Request(url, { headers }) };
}

type Drawn = { readonly status: number; readonly headers: [string, string][]; readonly body: Uint8Array<ArrayBuffer> };

class NotKept extends Error {
  constructor(readonly drawn: Drawn) {
    super("Not a page to keep");
  }
}

const answerOf = ({ status, headers, body }: Drawn) => new Response(body, { status, headers });

// The page as it was drawn, under a nonce of its own (answerHeaders.ts): one handed to many would tell the next
// visitor's. Both are as long, and Latin-1 keeps every byte of the page as it is.
function anew(drawn: Drawn): Drawn {
  const old = drawn.headers.flatMap(([, value]) => /'nonce-([^']+)'/.exec(value)?.[1] ?? [])[0];
  if (old === undefined) return drawn;
  const nonce = crypto.randomUUID();
  const page = Buffer.from(drawn.body).toString("latin1").replaceAll(old, nonce);
  return {
    status: drawn.status,
    headers: drawn.headers.map(([name, value]) => [name, value.replaceAll(old, nonce)]),
    body: new Uint8Array(Buffer.from(page, "latin1")),
  };
}

// A public page drawn once for all who ask for it within its seconds. Drawn from the plain request alone, so nothing
// of one visitor can be in what another is shown. A page that failed is only for the one it was drawn for.
export async function keptPage(
  kept: EdgeCache,
  origin: string,
  request: Request,
  draw: (request: Request) => Promise<Response>,
): Promise<Response> {
  const plain = plainOf(request);
  if (plain === null) return draw(request);
  let own = false;
  try {
    const page = await kept.keep(`${plain.key} ${origin}`, PAGE_SECONDS, async () => {
      own = true;
      const response = await draw(plain.request);
      const drawn = {
        status: response.status,
        headers: [...response.headers],
        body: new Uint8Array(await response.arrayBuffer()),
      };
      if (drawn.status !== 200 || drawn.body.byteLength > LARGEST_BYTES || response.headers.has("set-cookie"))
        throw new NotKept(drawn);
      return drawn;
    });
    return answerOf(anew(page));
  } catch (error) {
    if (!own) return draw(request);
    if (error instanceof NotKept) return answerOf(error.drawn);
    throw error;
  }
}
