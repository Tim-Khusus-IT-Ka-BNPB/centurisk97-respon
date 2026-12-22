import { Agent, fetch as fetchOverH2 } from "undici";
import { fromBase64Url, toBase64Url } from "./webPush";

// Apple's push service, for the iOS app's phones. A phone is kept as the address Apple takes its messages at,
// https://api.push.apple.com/3/device/<token>, so it sits beside the browsers' phones with no keys of its own.

export type ApnsKeys = { readonly key: string; readonly keyId: string; readonly teamId: string };

const DEVICE = /^https:\/\/api\.push\.apple\.com\/3\/device\/[0-9a-f]{64,200}$/;
export const isApnsPhone = (endpoint: string): boolean => DEVICE.test(endpoint);
export const apnsPhone = (token: string) => `https://api.push.apple.com/3/device/${token}`;

// How long Apple may hold a message for a phone that is off: a day, as for the browsers.
const TTL_SECONDS = 86_400;

// The message as Apple wants it: the alert, and the page the tap opens. The app's bundle id is the topic.
export function apnsRequest(endpoint: string, message: { title: string; body: string; url: string }, nowMs: number) {
  return new Request(endpoint, {
    method: "POST",
    headers: {
      "apns-topic": "id.go.bnpb.respon",
      "apns-push-type": "alert",
      "apns-priority": "10",
      // A later one that opens the same page takes its place, as in the browsers.
      "apns-collapse-id": message.url,
      "apns-expiration": String(Math.floor(nowMs / 1000) + TTL_SECONDS),
      "content-type": "application/json",
    },
    body: JSON.stringify({
      aps: { alert: { title: message.title, body: message.body }, sound: "default" },
      url: message.url,
    }),
  });
}

// Apple refuses a new token made within 20 minutes of the last and an old one past an hour, so one is kept
// for 40 minutes.
const TOKEN_LIFE_MS = 40 * 60_000;

export function apnsSigner(keys: ApnsKeys) {
  // Held from the moment it is asked for, so many messages at once wait for one token and never make their own.
  let held: { readonly madeAt: number; readonly token: Promise<string> } | null = null;
  const sign = async (nowMs: number): Promise<string> => {
    const signer = await crypto.subtle.importKey(
      "pkcs8",
      fromBase64Url(keys.key),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
    const part = (value: object) => toBase64Url(new TextEncoder().encode(JSON.stringify(value)));
    const unsigned = `${part({ alg: "ES256", kid: keys.keyId })}.${part({ iss: keys.teamId, iat: Math.floor(nowMs / 1000) })}`;
    const signature = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      signer,
      new TextEncoder().encode(unsigned),
    );
    return `${unsigned}.${toBase64Url(signature)}`;
  };
  return (nowMs: number): Promise<string> => {
    if (held === null || nowMs - held.madeAt >= TOKEN_LIFE_MS) held = { madeAt: nowMs, token: sign(nowMs) };
    return held.token;
  };
}

type Send = (request: Request) => Promise<Response>;

// The scheduled run's send: Apple's messages signed and sent over HTTP/2, which is all Apple speaks; every other
// push service through the plain fetch.
export function pushSend(
  keys: ApnsKeys | null,
  clock: { now(): number },
  plain: Send = fetch.bind(globalThis),
  overH2: Send = h2Send(),
): Send {
  const sign = keys === null ? null : apnsSigner(keys);
  return async (request) => {
    if (sign === null || !isApnsPhone(request.url)) return plain(request);
    request.headers.set("authorization", `bearer ${await sign(clock.now())}`);
    return overH2(request);
  };
}

export const h2Send = (): Send => {
  // A few connections carry many messages each: a hundred at once never opens a hundred.
  const dispatcher = new Agent({ allowH2: true, connections: 4 });
  return async (request) =>
    (await fetchOverH2(request.url, {
      method: request.method,
      headers: Object.fromEntries(request.headers),
      body: await request.text(),
      signal: request.signal,
      dispatcher,
    })) as unknown as Response;
};
