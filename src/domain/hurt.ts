// The answers that say someone is dead, missing, hurt, ill or trapped.
const HURT: Readonly<Record<string, readonly string[]>> = {
  victims: ["yes"],
  trapped: ["seen", "heardOf"],
  medicalHelp: ["seriousInjuries", "suddenIllness", "both"],
};

type Answer = {
  readonly fieldId: string;
  readonly value: { readonly kind: string; readonly optionIds?: readonly string[] } | null;
};

// Whether a report's answers say so.
export const saysHurt = (answers: readonly Answer[]): boolean =>
  answers.some(({ fieldId, value }) => value?.optionIds?.some((id) => HURT[fieldId]?.includes(id)));
