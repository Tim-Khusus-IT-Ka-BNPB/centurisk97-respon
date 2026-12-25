import { useSyncExternalStore } from "react";
import type { LanguageId } from "../../src/copy/languages";
import { isLost, withinTimeout } from "./network";
import type { Theme } from "./theme";

// What was picked on this page: newer than what the server said of it when the page came.
type Picked = { readonly theme?: Theme | undefined };

let picked: Picked = {};
const listeners = new Set<() => void>();
const listen = (changed: () => void) => {
  listeners.add(changed);
  return () => listeners.delete(changed);
};
const now = () => picked;
export const usePicked = (): Picked => useSyncExternalStore(listen, now, now);

const show = (more: Picked) => {
  picked = { ...picked, ...more };
  for (const changed of listeners) changed();
};

// Posts a choice as its form does with no script, but not through the router: with no signal the router cannot load
// the route's own script, and a post that fails there takes the page's place. The service leads back to a page once
// the choice is kept, and that is all this browser is told of it; any other answer, or none, is a choice not kept.
async function keep(name: "theme" | "language", choice: string): Promise<boolean> {
  const stop = new AbortController();
  const body = new URLSearchParams({ [name]: choice });
  const answer = await withinTimeout(
    fetch(`/${name}`, { method: "POST", body, redirect: "manual", signal: stop.signal }),
  );
  stop.abort();
  return !isLost(answer) && answer.type === "opaqueredirect";
}

// Whether the page's data can be read now, asked for beside the router: a read that fails there takes the page's place.
// The service worker answers a lost one with an order to load the page whole; one that comes makes it keep the page anew.
// A page that says there is nothing at its address comes as a 404 the router reads as any other.
export async function readAnew(page: string): Promise<boolean> {
  const { pathname, search } = new URL(page, location.origin);
  const answer = await withinTimeout(fetch(`${pathname === "/" ? "/_root" : pathname}.data${search}`));
  if (isLost(answer) || answer.status >= 500) return false;
  return answer.headers.has("X-Remix-Response") && !answer.headers.has("X-Remix-Reload-Document");
}

let lastKept: Theme | undefined;
let lastPress: Promise<boolean> = Promise.resolve(true);

// Shown from the press on, and taken back when it could not be kept. Presses go one after another, so the last theme
// pressed is the last one kept.
export async function pickTheme(theme: Theme): Promise<boolean> {
  show({ theme });
  const press = lastPress.then(() => keep("theme", theme));
  lastPress = press;
  const kept = await press;
  if (kept) lastKept = theme;
  else if (lastPress === press) show({ theme: lastKept });
  return kept;
}

// Whether the page's words can be read in it now. If not, the choice is taken back: the page stays in the language it
// is in, and so does the next one.
export async function pickLanguage(language: LanguageId, page: string): Promise<boolean> {
  const former = document.documentElement.lang;
  if ((await keep("language", language)) && (await readAnew(page))) return true;
  void keep("language", former);
  return false;
}
