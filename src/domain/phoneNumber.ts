// An Indonesian phone number is typed starting with 08, 62 or +62, or with its 8 alone after a +62 the
// form shows, and stored as +62 followed by 8 and 8 to 12 more digits (9 to 13 digits after +62). Any other
// country's is typed whole, from its + or 00 on, and stored as + and its digits (E.164: 8 to 15, the
// country's code first). Spaces, dots, hyphens and brackets are ignored, and so is the 0 of "+44 (0)20".
const ALLOWED = /^\+?[\d\s().-]+$/;
const NATIONAL = /^8\d{8,12}$/;
const ABROAD = /^[1-9]\d{7,14}$/;

// Typed with a country's code of its own, so no +62 stands before it.
export const typedWhole = (typed: string): boolean => /^\s*(?:\+|00)/.test(typed);

export function normaliseNumber(typed: string): string | null {
  const text = typed.trim();
  if (!ALLOWED.test(text)) return null;
  const digits = text.replace(/^00|\(0\)|\D/g, "");
  if (typedWhole(text) && !digits.startsWith("62")) return ABROAD.test(digits) ? `+${digits}` : null;
  const national = digits.replace(/^(?:0|62)/, "");
  return NATIONAL.test(national) ? `+62${national}` : null;
}

// The country's code is one to three digits (ITU-T E.164).
const CODE = /^\+(1|7|2[07]|3[0-469]|4[013-9]|5[1-8]|6[0-6]|8[1246]|9[0-58]|\d{3})(\d+)$/;

// "+62", "800", "0000" and "0001": a stored number in the groups it is read in. Anything else stays as it is.
export function numberGroups(stored: string): readonly [string, ...string[]] {
  const found = CODE.exec(stored);
  if (found === null) return [stored];
  const [, code, rest] = found as unknown as [string, string, string];
  return code === "62"
    ? ["+62", rest.slice(0, 3), rest.slice(3, 7), rest.slice(7)]
    : [`+${code}`, ...(rest.match(/.{1,4}/g) as string[])];
}

// "0800****0001", or "+65 ****0001" for another country's: shown in the list of numbers known on a device.
export function maskNumber(stored: string): string {
  const [code, first] = numberGroups(stored);
  const start = first === undefined ? "" : code === "+62" ? `0${first}` : `${code} `;
  return `${start}****${stored.slice(-4)}`;
}

// "+62 800 0000 0001": the number read back before it is stored.
export const readBackNumber = (stored: string): string => numberGroups(stored).join(" ");
