import { expect, test } from "vitest";
import { saysHurt } from "./hurt";

const answer = (fieldId: string, ...optionIds: string[]) => ({ fieldId, value: { kind: "options", optionIds } });

test("someone dead, missing, hurt, ill or trapped is told by the answers, and by those alone", () => {
  expect(saysHurt([answer("victims", "yes")])).toBe(true);
  expect(saysHurt([answer("victims", "no"), answer("trapped", "heardOf")])).toBe(true);
  expect(saysHurt([answer("medicalHelp", "suddenIllness")])).toBe(true);
  expect(saysHurt([answer("victims", "no"), answer("medicalHelp", "none"), answer("needs", "yes")])).toBe(false);
  expect(
    saysHurt([
      { fieldId: "victims", value: null },
      { fieldId: "dead", value: { kind: "count" } },
    ]),
  ).toBe(false);
});
