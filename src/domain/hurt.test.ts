import { expect, test } from "vitest";
import { saysHurt } from "./hurt";

const answer = (fieldId: string, ...optionIds: string[]) => ({ fieldId, value: { kind: "options", optionIds } });

test("someone dead, missing, hurt, ill or trapped is told by the answers, and by those alone", () => {
  for (const [fieldId, optionId] of [
    ["victims", "yes"],
    ["trapped", "seen"],
    ["trapped", "heardOf"],
    ["medicalHelp", "seriousInjuries"],
    ["medicalHelp", "suddenIllness"],
    ["medicalHelp", "both"],
  ] as const)
    expect(saysHurt([answer("needs", "yes"), answer(fieldId, optionId)]), optionId).toBe(true);
  // One such answer among others is enough.
  expect(saysHurt([answer("trapped", "no", "seen")])).toBe(true);
  expect(saysHurt([answer("victims", "no"), answer("medicalHelp", "none"), answer("needs", "yes")])).toBe(false);
  expect(
    saysHurt([
      { fieldId: "victims", value: null },
      { fieldId: "dead", value: { kind: "count" } },
    ]),
  ).toBe(false);
});
