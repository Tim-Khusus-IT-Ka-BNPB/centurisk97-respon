import { isOwnAddress } from "../../src/domain/ownAddress";

// The colour theme a person picked for this browser: light, the default, or dark. Kept in a cookie
// so the server draws the page in that theme from the first paint.
export type Theme = "light" | "dark";

export const themeFromCookie = (header: string | null): Theme =>
  /(?:^|;\s*)theme=dark(?:;|$)/.test(header ?? "") ? "dark" : "light";

// The theme the page is drawn in, for when what the server said of it was lost with a refresh.
export const drawnTheme = (): Theme =>
  globalThis.document?.documentElement.dataset.theme === "dark" ? "dark" : "light";

// One button flips between the two.
export const nextTheme = (current: Theme): Theme => (current === "light" ? "dark" : "light");

// Where to return after a switch: a page of the site `here` names, never another host.
export const safeReturn = (path: unknown, here: string): string => (isOwnAddress(path, here) ? path : "/");
