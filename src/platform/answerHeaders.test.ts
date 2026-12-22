import { describe, expect, test } from "vitest";
import { ANSWER_HEADERS, pagePolicy } from "./answerHeaders";

test("only the site's own pages may frame an answer, which is read as the type it says", () => {
  expect(ANSWER_HEADERS).toMatchObject({
    "content-security-policy": "frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
    "x-frame-options": "SAMEORIGIN",
    "x-content-type-options": "nosniff",
  });
});

test("the site's own pages may ask for the phone's place, and no page for its camera or microphone", () => {
  const features = ANSWER_HEADERS["permissions-policy"]?.split(", ");
  expect(features).toContain("geolocation=(self)");
  expect(features).toContain("camera=()");
  expect(features).toContain("microphone=()");
});

describe("a page's own policy", () => {
  const rules = (policy: string) =>
    Object.fromEntries(policy.split("; ").map((rule) => [rule.split(" ")[0], rule.split(" ").slice(1).join(" ")]));

  test("runs only the site's own scripts and those with the page's nonce, and frames as every answer does", () => {
    const policy = pagePolicy("uji", null);
    expect(policy.startsWith(ANSWER_HEADERS["content-security-policy"] as string)).toBe(true);
    expect(rules(policy)).toMatchObject({
      "default-src": "'self'",
      "script-src": "'self' 'nonce-uji'",
      "connect-src": "'self' https://tiles.openfreemap.org",
      "form-action": "'self'",
    });
  });

  test("lets a form lead on to the auth the site's staff sign out at", () => {
    expect(rules(pagePolicy("uji", "https://auth.example.test/oidc"))["form-action"]).toBe(
      "'self' https://auth.example.test",
    );
  });
});
