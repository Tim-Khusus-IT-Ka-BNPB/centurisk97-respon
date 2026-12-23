import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { BlockList } from "node:net";
import { finished } from "node:stream/promises";

// This machine and private networks. The live site is reached at a public address, so nothing here can load it.
const INSIDE = new BlockList();
INSIDE.addSubnet("127.0.0.0", 8);
INSIDE.addSubnet("10.0.0.0", 8);
INSIDE.addSubnet("172.16.0.0", 12);
INSIDE.addSubnet("192.168.0.0", 16);
INSIDE.addAddress("::1", "ipv6");

// The address a name stands for, or a refusal.
async function inside(name: string): Promise<string> {
  const { address, family } = await lookup(name, { order: "ipv4first" });
  if (!INSIDE.check(address, family === 6 ? "ipv6" : "ipv4"))
    throw new Error(
      `Refused: ${name} is at ${address}, not on this machine or a private network. Nothing was sent there.`,
    );
  return address;
}

// As long as a visitor may wait; after it the answer counts as lost.
export const PATIENCE_MS = 30_000;

export type Ask = {
  readonly method?: string;
  readonly headers?: Record<string, string>;
  readonly body?: string;
  // Ends the wait; without one it is PATIENCE_MS.
  readonly signal?: AbortSignal;
};
type Answer = { readonly status: number; readonly cookies: readonly string[]; readonly location: string | undefined };

export type Asking = (url: string, how?: Ask) => Promise<Answer>;

// The only way `run` reaches a site. Each host's address is found and checked once, before the first request to it, and
// every request goes to that address itself: DNS is not asked again, and a redirect is only told, never followed.
// The Host header keeps the site's name, which is also the one TLS checks the certificate against.
export function connection(given: string | undefined): Asking {
  const found = new Map<string, Promise<string>>();
  const agents = { http: new http.Agent({ keepAlive: true }), https: new https.Agent({ keepAlive: true }) };
  const addressOf = (hostname: string) => {
    const address = found.get(hostname) ?? inside(given ?? hostname);
    found.set(hostname, address);
    return address;
  };

  return async (url, { method = "GET", headers, body, signal } = {}) => {
    const { protocol, hostname, host, port, pathname, search } = new URL(url);
    const address = await addressOf(hostname);
    const secure = protocol === "https:";
    const response = await new Promise<http.IncomingMessage>((done, fail) => {
      (secure ? https : http)
        .request({
          agent: secure ? agents.https : agents.http,
          host: address,
          port: port || (secure ? 443 : 80),
          method,
          path: pathname + search,
          headers: { ...headers, host },
          signal: signal ?? AbortSignal.timeout(PATIENCE_MS),
        })
        .on("response", done)
        .on("error", fail)
        .end(body);
    });
    // Read to its end, as the last byte is what a visitor waits for.
    await finished(response.resume());
    return {
      status: response.statusCode as number,
      cookies: response.headers["set-cookie"] ?? [],
      location: response.headers.location,
    };
  };
}
