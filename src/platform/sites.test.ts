import { expect, test } from "vitest";
import { parseSettings } from "./settings";
import { siteIndex, sitesOf } from "./sites";

const MAIN = {
  APP_ENV: "production",
  APP_ORIGIN: "https://respon.bnpb.go.id",
  KEY_HMAC_SECRET: "a-test-only-secret-that-is-long-enough",
  IDENTITY_ADAPTER: "auth",
  AUTH_ISSUER: "https://auth-respon.bnpb.go.id",
  AUTH_CLIENT_ID: "respon",
  AUTH_CLIENT_SECRET: "a-test-only-client-secret-of-32-chars",
  MODEL_MODE: "off",
  DATABASE_URL: "postgres://localhost:5432/respon",
  S3_ENDPOINT: "http://garage:3900",
  S3_ACCESS_KEY_ID: "key",
  S3_SECRET_ACCESS_KEY: "secret",
};
const OLD = { origin: "https://respon.ksbnpb.io", issuer: "https://auth.ksbnpb.io" };
const both = sitesOf(parseSettings({ ...MAIN, OTHER_SITES: JSON.stringify([OLD]) }));

test("each address is a site with its own origin and its own auth", () => {
  expect(both.map((site) => [site.appOrigin, site.auth?.issuer])).toEqual([
    [MAIN.APP_ORIGIN, MAIN.AUTH_ISSUER],
    [OLD.origin, OLD.issuer],
  ]);
  expect(both[1]?.auth?.clientId).toBe("respon");
});

test("only a listed host is answered; the health check asks the main site", () => {
  expect(siteIndex(both, "respon.bnpb.go.id")).toBe(0);
  expect(siteIndex(both, "RESPON.KSBNPB.IO")).toBe(1);
  expect(siteIndex(both, "127.0.0.1:3000")).toBe(0);
  expect(siteIndex(both, "respon.ksbnpb.io.evil.test")).toBe(-1);
  expect(siteIndex(both, undefined)).toBe(-1);
  expect(siteIndex(sitesOf(parseSettings(MAIN)), "anything.test")).toBe(0);
});

test("the list is JSON of https addresses, none twice, and only where staff sign in through auth", () => {
  const list = (sites: unknown) => JSON.stringify(sites);
  for (const value of [
    "[",
    list([{ ...OLD, origin: "http://respon.ksbnpb.io" }]),
    list([{ origin: OLD.origin }]),
    list([{ ...OLD, origin: MAIN.APP_ORIGIN }]),
    list([OLD, OLD]),
  ])
    expect(() => parseSettings({ ...MAIN, OTHER_SITES: value })).toThrow("OTHER_SITES invalid");
  expect(() =>
    parseSettings({ ...MAIN, APP_ENV: "staging", IDENTITY_ADAPTER: "seeded", OTHER_SITES: list([OLD]) }),
  ).toThrow("OTHER_SITES notAllowedHere");
});
