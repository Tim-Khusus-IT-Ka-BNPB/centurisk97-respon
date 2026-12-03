import { describe, expect, test } from "vitest";
import { type DeskCapability, inScope, mayUse } from "./deskRights";

// Who may do what on the desk: a regional officer works its region's reports, asks for identity,
// and neither forwards nor reopens.
const RIGHTS: readonly (readonly [DeskCapability, boolean, boolean])[] = [
  ["readQueue", true, true],
  ["readReport", true, true],
  ["markSeen", true, true],
  ["moveTicket", true, true],
  ["forwardTicket", true, false],
  ["reopenTicket", true, false],
  ["reply", true, true],
  ["checkField", true, true],
  ["addHandling", true, true],
  ["takeReport", false, true],
  ["readResponse", true, false],
  ["readIdentity", true, false],
  ["revealIdentity", false, true],
  ["giveTrackingLink", true, true],
  ["downloadDocument", true, true],
  ["downloadAggregates", true, false],
  ["pauseWarnings", true, false],
  ["releaseEvent", true, false],
  ["callOfficers", true, false],
  ["moderateComments", true, true],
  ["readCases", true, true],
  ["leadCase", false, true],
  ["revealCase", true, false],
  ["acceptCase", true, false],
  ["decideDoubt", true, true],
  ["tieQuake", true, true],
  ["editNumbers", true, false],
  ["manageBlocks", true, false],
  ["readSources", true, false],
];

describe("desk capabilities", () => {
  test.each(RIGHTS)("%s: desk officer %s, regional officer %s", (capability, deskOfficer, regionalOfficer) => {
    expect(mayUse("deskOfficer", capability)).toBe(deskOfficer);
    expect(mayUse("regionalOfficer", capability)).toBe(regionalOfficer);
  });
});

test("an area is in a region: all in the national one, a province's own and its regencies, a regency's own alone", () => {
  const seen = (...scope: Parameters<typeof inScope>[0][]) =>
    scope.map((one) => ["31", "31.75", "31.71", "32", "32.31"].filter((area) => inScope(one, area)));
  expect(seen({ level: "national" }, { level: "province", code: "31" }, { level: "regency", code: "31.75" })).toEqual([
    ["31", "31.75", "31.71", "32", "32.31"],
    ["31", "31.75", "31.71"],
    ["31.75"],
  ]);
});
