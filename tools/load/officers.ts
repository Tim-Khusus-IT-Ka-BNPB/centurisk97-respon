import type { Ask, Asking } from "./connect.ts";
import { visitor } from "./visitors.ts";

// The made-up officers, as fill writes them and run signs them in.

// 30 desk reads a second is 600 open desks, as each reads again every 20 seconds while reports keep coming
// (app/lib/deskLive.ts).
export const OFFICERS = 600;
export const DESK_EVERY_S = 20;

export const emailOf = (officer: number): string => `officer-${officer}@load.test`;

export function officersPassword(): string {
  const password = process.env.LOAD_PASSWORD ?? "";
  if (password.length < 12) throw new Error("LOAD_PASSWORD must be set, with 12 characters or more.");
  return password;
}

// A sign-in as a browser makes it: respon leads to auth, and auth back to the desk. Gives the headers this
// officer's desk sends from then on.
export async function signIn(
  ask: Asking,
  origin: string,
  officer: number,
  password: string,
): Promise<Record<string, string>> {
  // Each site's cookies, for that site only.
  const jars = new Map<string, Map<string, string>>();
  const cookiesOf = (url: string) => {
    const { host } = new URL(url);
    const jar = jars.get(host) ?? new Map<string, string>();
    jars.set(host, jar);
    return jar;
  };
  const headersFor = (url: string) => ({
    ...visitor(officer),
    cookie: [...cookiesOf(url)].map(([name, value]) => `${name}=${value}`).join("; "),
  });
  const visit = async (from: string, form: Ask = {}) => {
    let [url, sent] = [from, form];
    for (let hop = 0; hop < 12; hop += 1) {
      const answer = await ask(url, { ...sent, headers: { ...sent.headers, ...headersFor(url) } });
      const jar = cookiesOf(url);
      for (const line of answer.cookies) {
        const pair = line.split(";")[0] as string;
        const name = pair.slice(0, pair.indexOf("="));
        if (pair.endsWith("=")) jar.delete(name);
        else jar.set(name, pair.slice(name.length + 1));
      }
      if (answer.location === undefined) return { url, status: answer.status };
      [url, sent] = [new URL(answer.location, url).href, {}];
    }
    throw new Error("The sign-in leads round in circles.");
  };

  const asked = await visit(`${origin}/api/auth/sign-in?back=/desk`);
  const end = await visit(`${asked.url}/login`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ email: emailOf(officer), password }).toString(),
  });
  if (end.status !== 200 || end.url !== `${origin}/desk`)
    throw new Error(`Not run: ${emailOf(officer)} could not sign in, ${new URL(end.url).host} answered ${end.status}.`);
  return headersFor(origin);
}
