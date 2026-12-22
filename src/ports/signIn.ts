import type { Settings } from "../platform/settings";

export type AuthSettings = NonNullable<Settings["auth"]>;

type SignInStart = {
  readonly url: string;
  readonly verifier: string;
  readonly state: string;
  readonly nonce: string;
};

// The tokens a sign-in came with: the ID token to sign out of auth with, the access token to ask auth about the person.
export type SignInTokens = { readonly idToken: string; readonly accessToken: string };

type SignInFinish =
  | { readonly ok: true; readonly claims: unknown; readonly tokens: SignInTokens }
  | { readonly ok: false; readonly reason: string };

// Signing in through auth (centurisk97-auth), an OpenID Connect provider: authorization code with PKCE.
// Signing out leaves through auth's end-session page, so auth's own session ends too.
export type SignInPort = {
  // anotherAccount: auth asks for the password even while its session lasts, so a person signed in
  // with an account that has no desk can sign in with another.
  start(redirectUri: string, options?: { readonly anotherAccount?: boolean }): Promise<SignInStart>;
  finish(input: {
    readonly currentUrl: URL;
    readonly redirectUri: string;
    readonly verifier: string;
    readonly state: string;
    readonly nonce: string;
  }): Promise<SignInFinish>;
  // What auth says about the person now: their claims, "over" when it no longer lets this sign-in in, or null when it
  // did not answer.
  claimsNow(staffId: string, accessToken: string): Promise<{ readonly claims: unknown } | "over" | null>;
  // Auth's end-session page for this sign-in, back to the address given; null when auth names none
  // or is out of reach, and the person is signed out of respon alone.
  endUrl(idToken: string | null, postLogoutRedirectUri: string): Promise<string | null>;
};
