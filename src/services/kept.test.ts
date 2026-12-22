import { expect, test } from "vitest";
import type { StaffScope } from "../domain/deskRights";
import { clustersKept, forgottenIn } from "./kept";

test("each region's clusters are kept under a key of their own", () => {
  const scopes: StaffScope[] = [
    { level: "national" },
    { level: "province", code: "11" },
    { level: "regency", code: "11.08" },
  ];
  expect(scopes.map(clustersKept)).toEqual(["clusters national", "clusters province 11", "clusters regency 11.08"]);
});

test("what another process forgot is read from its word, and a desk's change or anything else is not", () => {
  expect(forgottenIn('{"forget":["feed","clusters regency 11.08"]}')).toEqual(["feed", "clusters regency 11.08"]);
  expect(forgottenIn('{"ticket":"LA-241126-01","revision":4,"areas":["11.08"]}')).toBeNull();
  expect(forgottenIn('{"forget":["feed"],"ticket":null}')).toBeNull();
  expect(forgottenIn("again")).toBeNull();
});
