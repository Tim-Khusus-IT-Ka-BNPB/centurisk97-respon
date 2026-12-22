import { copy } from "../../src/copy";
import type { Route } from "./+types/security";

const MONTHS_AHEAD = 6;

// Where to tell BNPB of a weakness in the site (RFC 9116): the address its contact pages give. It lapses some
// months from the day it is read, so the file is never out of date while the site is up.
export function loader({ context }: Route.LoaderArgs) {
  const expires = new Date();
  expires.setUTCMonth(expires.getUTCMonth() + MONTHS_AHEAD);
  const lines = [
    `Contact: mailto:${copy.text("home.contact.email")}`,
    `Expires: ${expires.toISOString()}`,
    "Preferred-Languages: id, en",
    `Canonical: ${context.origin}/.well-known/security.txt`,
  ];
  return new Response(`${lines.join("\n")}\n`, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
