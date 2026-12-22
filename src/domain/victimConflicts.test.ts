import { describe, expect, test } from "vitest";
import type { FieldState, FieldStates } from "./fieldState";
import { victimConflicts } from "./victimConflicts";

const tapped = (value: unknown) => ({ state: "value", value, origin: "tappedOption" }) as FieldState;
const none: FieldState = { state: "none", origin: "tappedOption" };
const unknown: FieldState = { state: "confirmedUnknown", origin: "tappedOption" };
const buried = tapped({ steps: [[], [], [], ["peopleBuried", "houses"], []], otherText: [], note: null, text: "" });
const told = (states: FieldStates) =>
  victimConflicts({ hazardType: tapped("landslide"), victims: none, ...states }).map(({ fieldId }) => fieldId);

describe("answers that speak against Tidak ada korban", () => {
  test("someone trapped, badly hurt, dead, missing or hurt, or buried in the chronology", () => {
    expect(told({ trapped: tapped("seen") })).toEqual(["trapped"]);
    expect(told({ trapped: tapped("heardOf") })).toEqual(["trapped"]);
    expect(told({ medicalHelp: tapped("seriousInjuries") })).toEqual(["medicalHelp"]);
    expect(told({ medicalHelp: tapped("both") })).toEqual(["medicalHelp"]);
    expect(told({ dead: tapped(1), missing: tapped(2), injured: tapped(3) })).toEqual(["dead", "missing", "injured"]);
    expect(victimConflicts({ hazardType: tapped("landslide"), victims: none, chronology: buried })).toEqual([
      { fieldId: "chronology", step: 4, optionId: "peopleBuried" },
    ]);
  });

  test("illness alone, a none, a zero and a not known do not", () => {
    expect(told({ medicalHelp: tapped("suddenIllness"), trapped: none, dead: none, injured: tapped(0) })).toEqual([]);
    expect(told({ medicalHelp: unknown, trapped: unknown, missing: unknown })).toEqual([]);
    expect(told({ medicalHelp: none })).toEqual([]);
  });

  test("any other answer to Ada korban has nothing against it, nor has a field its hazard does not ask", () => {
    for (const victims of [tapped("yes"), unknown, undefined])
      expect(told({ victims, trapped: tapped("seen"), dead: tapped(1), chronology: buried })).toEqual([]);
    expect(told({ hazardType: tapped("drought"), trapped: tapped("seen") })).toEqual([]);
    expect(victimConflicts({ victims: none, chronology: buried })).toEqual([]);
  });
});
