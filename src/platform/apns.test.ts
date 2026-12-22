import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, test, vi } from "vitest";
import { apnsPhone, apnsRequest, apnsSigner, h2Send, isApnsPhone, pushSend } from "./apns";
import { fromBase64Url, toBase64Url } from "./webPush";

const TOKEN = "0a".repeat(32);

async function teamKey() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  return {
    key: btoa(String.fromCharCode(...pkcs8)),
    keyId: "ABC123DEFG",
    teamId: "TEAM12345Z",
    publicKey: pair.publicKey,
  };
}

const decoded = (part: string) => JSON.parse(new TextDecoder().decode(fromBase64Url(part)));

describe("the iOS app's phones at Apple", () => {
  test("a phone is Apple's device address with its hex token, nothing else", () => {
    expect(apnsPhone(TOKEN)).toBe(`https://api.push.apple.com/3/device/${TOKEN}`);
    expect(isApnsPhone(apnsPhone(TOKEN))).toBe(true);
    expect(isApnsPhone(apnsPhone("0a".repeat(31)))).toBe(false);
    expect(isApnsPhone(apnsPhone("0a".repeat(101)))).toBe(false);
    expect(isApnsPhone(apnsPhone(`${"0a".repeat(31)}ZZ`))).toBe(false);
    expect(isApnsPhone(`https://api.sandbox.push.apple.com/3/device/${TOKEN}`)).toBe(false);
    expect(isApnsPhone(`https://web.push.apple.com/3/device/${TOKEN}`)).toBe(false);
    expect(isApnsPhone(`${apnsPhone(TOKEN)}/more`)).toBe(false);
    expect(isApnsPhone(`x${apnsPhone(TOKEN)}`)).toBe(false);
  });

  test("the message is an alert for the app, kept a day, that carries the page to open", async () => {
    const request = apnsRequest(
      apnsPhone(TOKEN),
      { title: "Judul", body: "Isi", url: "/info?regency=32.01" },
      1_000_500,
    );
    expect(request.method).toBe("POST");
    expect(Object.fromEntries(request.headers)).toEqual({
      "apns-topic": "id.go.bnpb.respon",
      "apns-push-type": "alert",
      "apns-collapse-id": "/info?regency=32.01",
      "apns-priority": "10",
      "apns-expiration": String(1000 + 86_400),
      "content-type": "application/json",
    });
    expect(await request.json()).toEqual({
      aps: { alert: { title: "Judul", body: "Isi" }, sound: "default" },
      url: "/info?regency=32.01",
    });
  });

  test("the token is signed with the team's key, names the key and team, and is kept for 40 minutes", async () => {
    const keys = await teamKey();
    const sign = apnsSigner(keys);
    const token = await sign(1_700_000_000_000);
    const [header, claims, signature] = token.split(".") as [string, string, string];
    expect(decoded(header)).toEqual({ alg: "ES256", kid: "ABC123DEFG" });
    expect(decoded(claims)).toEqual({ iss: "TEAM12345Z", iat: 1_700_000_000 });
    const verified = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      keys.publicKey,
      fromBase64Url(signature),
      new TextEncoder().encode(`${header}.${claims}`),
    );
    expect(verified).toBe(true);
    expect(await sign(1_700_000_000_000 + 40 * 60_000 - 1)).toBe(token);
    // Many messages at once share the next one: Apple refuses tokens made too often.
    const [next, same] = await Promise.all([
      sign(1_700_000_000_000 + 40 * 60_000),
      sign(1_700_000_000_000 + 40 * 60_000),
    ]);
    expect(same).toBe(next);
    expect(next).not.toBe(token);
    expect(decoded(next.split(".")[1] as string).iat).toBe(1_700_000_000 + 2400);
    expect(toBase64Url(new Uint8Array([251, 255]))).toBe("-_8");
  });

  test("Apple's messages go signed over HTTP/2; the rest, and all with no key, through the plain fetch", async () => {
    const keys = await teamKey();
    const plain = vi.fn(async () => new Response("plain"));
    const overH2 = vi.fn(async (request: Request) => new Response(request.headers.get("authorization")));
    const send = pushSend(keys, { now: () => 1_700_000_000_000 }, plain, overH2);
    const apple = await send(apnsRequest(apnsPhone(TOKEN), { title: "t", body: "b", url: "/" }, 0));
    expect(await apple.text()).toMatch(/^bearer [\w-]+\.[\w-]+\.[\w-]+$/);
    expect(await (await send(new Request("https://fcm.googleapis.com/fcm/send/x"))).text()).toBe("plain");
    const keyless = pushSend(null, { now: () => 0 }, plain, overH2);
    expect(await (await keyless(new Request(apnsPhone(TOKEN)))).text()).toBe("plain");
    expect(overH2).toHaveBeenCalledTimes(1);
    expect(plain).toHaveBeenCalledTimes(2);
    expect(typeof pushSend(null, { now: () => 0 })).toBe("function");
  });

  test("the HTTP/2 send hands over the method, headers and body, and returns the answer", async () => {
    const heard: { method?: string; topic?: string; body: string } = { body: "" };
    const server = createServer((request, response) => {
      heard.method = request.method;
      heard.topic = request.headers["apns-topic"] as string;
      request.on("data", (chunk) => {
        heard.body += chunk;
      });
      request.on("end", () => response.writeHead(410).end('{"reason":"Unregistered"}'));
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as AddressInfo;
    try {
      const answer = await h2Send()(
        new Request(`http://127.0.0.1:${port}/3/device/${TOKEN}`, {
          method: "POST",
          headers: { "apns-topic": "id.go.bnpb.respon" },
          body: '{"aps":{}}',
        }),
      );
      expect(answer.status).toBe(410);
      expect(heard).toEqual({ method: "POST", topic: "id.go.bnpb.respon", body: '{"aps":{}}' });
    } finally {
      server.close();
    }
  });
});
