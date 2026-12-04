import { createElement, type FC } from "react";
import type { ApiCall } from "../../src/api/bridge";

// The API as a route test answers it: one answer per method and path, anything else fails loudly.
export const api =
  (answers: Record<string, () => Response>): ApiCall =>
  async (method, path) => {
    const answer = answers[`${method} ${path.split("?")[0]}`];
    if (!answer) throw new Error(`no answer for ${method} ${path}`);
    return answer();
  };
export const json =
  (body: unknown, status = 200) =>
  () =>
    Response.json(body, { status });
// Route arguments are built by the framework; each test passes only what the function reads.
export type Args = never;
export const routeElement = (Component: unknown, props: object) => createElement(Component as FC<object>, props);
export const post = (url: string, entries: [string, string][]) => {
  const body = new FormData();
  for (const [name, value] of entries) body.append(name, value);
  return new Request(url, { method: "POST", body });
};
export const unwrap = (value: unknown) => (value as { data: unknown; init: ResponseInit | null }) ?? null;
// A visitor's request, in the language their cookie names.
export const visit = (path = "/", cookie = "") => new Request(`http://x${path}`, cookie ? { headers: { cookie } } : {});
