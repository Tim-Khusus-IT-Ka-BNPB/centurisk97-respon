import { describe, expect, test } from "vitest";
import { authIdentity } from "../../adapters/identity/auth";
import type { SignInPort } from "../../ports/signIn";
import { fromBrowser, manualClock, query, testBindings } from "../../testing/api";
import { api } from "../app";
import type { ApiBindings } from "../context";

const clock = manualClock("2026-11-28T03:00:00.000Z");
const { bindings: seeded, lines } = testBindings({}, { clock });

const ID_TOKEN = "an-id-token-from-auth";
const tokens = { idToken: ID_TOKEN, accessToken: "an-access-token-from-auth" };
const END_SESSION = "http://127.0.0.1:3100/session/end";

const claims = (memberships: unknown[]) => ({
  sub: "5f0c2b1e-7d4a-4c1e-9a53-0d6f1e2a3b4c",
  name: "Petugas Uji",
  memberships,
  claims_version: 1,
});
const PUSDALOPS = claims([
  {
    organization: { id: "o1", kind: "bnpb", name: "BNPB", level: "national", region: null },
    role: "pusdalops",
    position: "Analis",
  },
]);

// Auth as respon's sign-in port sees it: start always sends to the same place, finish answers what
// the test set, and remembers what it was asked; its end-session page names the hint it was given.
function fakeSignIn(answer: () => Awaited<ReturnType<SignInPort["finish"]>>, ends = true) {
  const asked: Parameters<SignInPort["finish"]>[0][] = [];
  const started: Parameters<SignInPort["start"]>[1][] = [];
  const port: SignInPort = {
    start: async (_redirectUri, options) => {
      started.push(options);
      return { url: "http://127.0.0.1:3100/auth?client_id=respon", verifier: "v", state: "s", nonce: "n" };
    },
    finish: async (input) => {
      asked.push(input);
      return answer();
    },
    claimsNow: async () => null,
    endUrl: async (idToken, back) =>
      ends ? `${END_SESSION}?${new URLSearchParams({ hint: String(idToken), back })}` : null,
  };
  return { port, asked, started };
}

// One browser with its own cookies, reading redirects instead of following them.
function browserOn(bindings: ApiBindings) {
  const cookies = new Map<string, string>();
  return {
    cookies,
    async get(path: string, method = "GET") {
      const headers: Record<string, string> = {
        ...fromBrowser,
        origin: "http://localhost:5173",
        "x-respon-client": "1",
      };
      if (cookies.size > 0) headers.cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
      const response = await api.app.fetch(new Request(`http://localhost/api${path}`, { method, headers }), bindings);
      for (const line of response.headers.getSetCookie()) {
        const [name, value] = (line.split(";")[0] as string).split("=") as [string, string];
        if (value === "") cookies.delete(name);
        else cookies.set(name, value);
      }
      return response;
    },
  };
}

const withAuth = (answer: () => Awaited<ReturnType<SignInPort["finish"]>>, ends = true) => {
  const signIn = fakeSignIn(answer, ends);
  const bindings: ApiBindings = {
    ...seeded,
    identity: authIdentity(seeded.db, clock, false, signIn.port),
    signIn: signIn.port,
  };
  return { bindings, asked: signIn.asked, started: signIn.started, browser: browserOn(bindings) };
};

describe("signing staff in through auth", () => {
  test("sign-in sends the browser to auth, and the callback lets it into the desk page it asked for", async () => {
    const { browser, asked } = withAuth(() => ({ ok: true, tokens, claims: PUSDALOPS }));
    const leaving = await browser.get("/auth/sign-in?back=%2Fdesk%2Fresponse");
    expect(leaving.status).toBe(302);
    expect(leaving.headers.get("location")).toBe("http://127.0.0.1:3100/auth?client_id=respon");
    expect(browser.cookies.has("respon_sign_in")).toBe(true);
    expect(leaving.headers.get("set-cookie")).toContain("Max-Age=1800;");

    const back = await browser.get("/auth/callback?code=c&state=s");
    expect(back.headers.get("location")).toBe("/desk/response");
    expect(asked).toEqual([
      {
        currentUrl: new URL("http://localhost/api/auth/callback?code=c&state=s"),
        redirectUri: "http://localhost:5173/api/auth/callback",
        verifier: "v",
        state: "s",
        nonce: "n",
      },
    ]);
    expect(browser.cookies.has("respon_sign_in")).toBe(false);
    expect((await browser.get("/desk/summary")).status).toBe(200);
    expect(await query`select id_token, access_token from staff_session where staff_id = ${PUSDALOPS.sub}`).toEqual([
      { id_token: ID_TOKEN, access_token: tokens.accessToken },
    ]);

    const out = await browser.get("/desk/session", "DELETE");
    expect(out.status).toBe(200);
    expect(await out.json()).toEqual({
      next: `${END_SESSION}?${new URLSearchParams({ hint: ID_TOKEN, back: "http://localhost:5173/" })}`,
    });
    expect(browser.cookies.has("respon_staff")).toBe(false);
    expect((await browser.get("/desk/summary")).status).toBe(401);
  });

  test("signing out with no session left still ends auth's; with auth naming no end page, here alone", async () => {
    const { browser } = withAuth(() => ({ ok: true, tokens, claims: PUSDALOPS }));
    const out = await browser.get("/desk/session", "DELETE");
    expect(await out.json()).toEqual({
      next: `${END_SESSION}?${new URLSearchParams({ hint: "null", back: "http://localhost:5173/" })}`,
    });
    const local = withAuth(() => ({ ok: true, tokens, claims: PUSDALOPS }), false).browser;
    await local.get("/auth/sign-in");
    await local.get("/auth/callback?code=c&state=s");
    expect((await local.get("/desk/session", "DELETE")).status).toBe(204);
    expect((await local.get("/desk/summary")).status).toBe(401);
  });

  test("over HTTPS both cookies carry the __Host- prefix and are secure", async () => {
    const { bindings: https } = testBindings({ APP_ORIGIN: "https://localhost:5173" }, { clock });
    const signIn = fakeSignIn(() => ({ ok: true, tokens, claims: PUSDALOPS }));
    const browser = browserOn({
      ...https,
      identity: authIdentity(https.db, clock, true, signIn.port),
      signIn: signIn.port,
    });
    await browser.get("/auth/sign-in");
    expect(browser.cookies.has("__Host-respon_sign_in")).toBe(true);
    const back = await browser.get("/auth/callback?code=c&state=s");
    expect(back.headers.get("set-cookie")).toMatch(/__Host-respon_staff=[^;]+;.*Secure/);
    expect(signIn.asked[0]?.redirectUri).toBe("https://localhost:5173/api/auth/callback");
    expect((await browser.get("/desk/summary")).status).toBe(200);
  });

  test("a page of another host, or none, lands on the desk", async () => {
    for (const back of [
      "",
      "?back=%2F%2Fevil.example%2Fdesk",
      "?back=https%3A%2F%2Fevil.example",
      "?back=%2F%5Cevil.example",
      "?back=%2F%09%2Fevil.example%2Fdesk",
      "?back=%2F%0A%2Fevil.example%2Fdesk",
    ]) {
      const { browser } = withAuth(() => ({ ok: true, tokens, claims: PUSDALOPS }));
      await browser.get(`/auth/sign-in${back}`);
      expect((await browser.get("/auth/callback?code=c&state=s")).headers.get("location")).toBe("/desk");
    }
  });

  test("a callback without the browser's own pending sign-in, or with a forged one, fails", async () => {
    const { browser, asked } = withAuth(() => ({ ok: true, tokens, claims: PUSDALOPS }));
    expect((await browser.get("/auth/callback?code=c&state=s")).headers.get("location")).toBe("/desk?signIn=failed");
    await browser.get("/auth/sign-in");
    const [text] = (browser.cookies.get("respon_sign_in") as string).split(".");
    browser.cookies.set("respon_sign_in", `${text}.forged`);
    expect((await browser.get("/auth/callback?code=c&state=s")).headers.get("location")).toBe("/desk?signIn=failed");
    expect(asked).toEqual([]);
  });

  test("auth refusing the code fails the sign-in and logs it without the reason", async () => {
    const { browser } = withAuth(() => ({ ok: false, reason: "invalid_grant for code c" }));
    await browser.get("/auth/sign-in");
    expect((await browser.get("/auth/callback?code=c&state=s")).headers.get("location")).toBe("/desk?signIn=failed");
    expect(browser.cookies.has("respon_staff")).toBe(false);
    expect(
      lines.some((line) => line.event === "auth.signInFailed" && !JSON.stringify(line).includes("invalid_grant")),
    ).toBe(true);
  });

  test("a person whose memberships open no desk is told so", async () => {
    const { browser } = withAuth(() => ({ ok: true, tokens, claims: claims([]) }));
    await browser.get("/auth/sign-in");
    expect((await browser.get("/auth/callback?code=c&state=s")).headers.get("location")).toBe("/desk?signIn=noAccess");
    expect(browser.cookies.has("respon_staff")).toBe(false);
  });

  test("an officer who lost the desk in auth is forgotten at their next sign-in, sessions and all", async () => {
    const officer = {
      ...claims([
        {
          organization: { id: "o2", kind: "bpbd", name: "BPBD Uji", level: "regency", region: "11.08" },
          role: "officer",
          position: "Pusdalops",
        },
      ]),
      sub: "officer-who-left",
      phone_number: "+6281200000099",
    };
    let answer: unknown = officer;
    const { browser, bindings } = withAuth(() => ({ ok: true, tokens, claims: answer }));
    await browser.get("/auth/sign-in");
    await browser.get("/auth/callback?code=c&state=s");
    expect((await bindings.identity.officers("11.08.01.2001")).map((one) => one.id)).toContain("officer-who-left");
    answer = { ...officer, memberships: [] };
    await browser.get("/auth/sign-in");
    expect((await browser.get("/auth/callback?code=c&state=s")).headers.get("location")).toBe("/desk?signIn=noAccess");
    expect(await query`select 1 from staff_member where id = 'officer-who-left'`).toEqual([]);
    expect(await query`select 1 from staff_session where staff_id = 'officer-who-left'`).toEqual([]);
    expect((await bindings.identity.officers("11.08.01.2001")).map((one) => one.id)).not.toContain("officer-who-left");
    // Claims naming no one forget no one.
    answer = { name: "Tanpa sub" };
    await browser.get("/auth/sign-in");
    expect((await browser.get("/auth/callback?code=c&state=s")).headers.get("location")).toBe("/desk?signIn=noAccess");
  });

  test("signing in with another account asks auth for the password again; anything else is refused", async () => {
    const { browser, started } = withAuth(() => ({ ok: true, tokens, claims: PUSDALOPS }));
    expect((await browser.get("/auth/sign-in?account=another&back=%2Fdesk")).status).toBe(302);
    expect((await browser.get("/auth/sign-in")).status).toBe(302);
    expect(started).toEqual([{ anotherAccount: true }, { anotherAccount: false }]);
    expect((await browser.get("/auth/sign-in?account=mine")).status).toBe(400);
  });

  test("a staff route tells the page where to sign in, only where auth does it", async () => {
    const { browser } = withAuth(() => ({ ok: true, tokens, claims: PUSDALOPS }));
    expect((await browser.get("/desk/summary")).headers.get("x-sign-in")).toBe("/api/auth/sign-in");
    // A follow-up file tells staff the same, beside its members' links.
    const file = await browser.get("/cases/0000000000000000");
    expect([file.status, file.headers.get("x-sign-in")]).toEqual([401, "/api/auth/sign-in"]);
    const local = browserOn(seeded);
    const refused = await local.get("/desk/summary");
    expect(refused.status).toBe(401);
    expect(refused.headers.get("x-sign-in")).toBeNull();
  });

  test("with seeded codes there is no sign-in through auth", async () => {
    const local = browserOn(seeded);
    expect((await local.get("/auth/sign-in")).status).toBe(404);
    expect((await local.get("/auth/callback")).status).toBe(404);
  });
});
