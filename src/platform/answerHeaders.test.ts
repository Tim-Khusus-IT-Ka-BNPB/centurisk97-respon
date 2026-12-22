import { expect, test } from "vitest";
import { ANSWER_HEADERS } from "./answerHeaders";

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
