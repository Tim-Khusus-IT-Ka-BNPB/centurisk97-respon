import { describe, expect, test } from "vitest";
import { maskNumber, normaliseNumber, numberGroups, readBackNumber, typedWhole } from "./phoneNumber";

describe("typed phone number", () => {
  test("08, 62, +62 and the 8 alone after the form's +62 store the same number", () => {
    expect(normaliseNumber("080000000001")).toBe("+6280000000001");
    expect(normaliseNumber("6280000000001")).toBe("+6280000000001");
    expect(normaliseNumber("+6280000000001")).toBe("+6280000000001");
    expect(normaliseNumber("800 0000 0001")).toBe("+6280000000001");
    expect(normaliseNumber("80000000")).toBeNull();
  });

  test("spaces, dots, hyphens and brackets are ignored", () => {
    expect(normaliseNumber(" 0800 0000 0001 ")).toBe("+6280000000001");
    expect(normaliseNumber(" +6280000000001")).toBe("+6280000000001");
    expect(normaliseNumber("(0800) 0000-0001")).toBe("+6280000000001");
    expect(normaliseNumber("+62 800.0000.0001")).toBe("+6280000000001");
  });

  test("9 and 13 digits after +62 pass, 8 and 14 are refused", () => {
    expect(normaliseNumber("0812345678")).toBe("+62812345678");
    expect(normaliseNumber("08123456789012")).toBe("+628123456789012");
    expect(normaliseNumber("081234567")).toBeNull();
    expect(normaliseNumber("081234567890123")).toBeNull();
  });

  test("a number must start with 8 after the prefix", () => {
    expect(normaliseNumber("0212345678")).toBeNull();
    expect(normaliseNumber("62212345678")).toBeNull();
    expect(normaliseNumber("021800000000")).toBeNull();
    expect(normaliseNumber("+62180000000001")).toBeNull();
  });

  test("a wrong prefix or letters are refused", () => {
    expect(normaliseNumber("1280000000001")).toBeNull();
    expect(normaliseNumber(" +080000000001")).toBeNull();
    expect(normaliseNumber("+080000000001")).toBeNull();
    expect(normaliseNumber("08000000000l")).toBeNull();
    expect(normaliseNumber("0800+00000001")).toBeNull();
    expect(normaliseNumber("")).toBeNull();
    expect(normaliseNumber("   ")).toBeNull();
  });

  test("another country's number is typed whole, from + or 00, and stored as it is", () => {
    expect(normaliseNumber("+65 8000 0000")).toBe("+6580000000");
    expect(normaliseNumber("0065 8000 0000")).toBe("+6580000000");
    expect(normaliseNumber(" +1 (555) 010-0000 ")).toBe("+15550100000");
    expect(normaliseNumber("+44 (0)20 7946 0000")).toBe("+442079460000");
    // 8 to 15 digits with its country's code, which never starts with 0.
    expect(normaliseNumber("+29012345")).toBe("+29012345");
    expect(normaliseNumber("+2901234")).toBeNull();
    expect(normaliseNumber("+123456789012345")).toBe("+123456789012345");
    expect(normaliseNumber("+1234567890123456")).toBeNull();
    expect(normaliseNumber("+0065 8000 0000")).toBeNull();
    expect(normaliseNumber("+0081 2345 6789")).toBeNull();
    expect(normaliseNumber("+65 8000 0062")).toBe("+6580000062");
    // Without its code nothing says whose it is.
    expect(normaliseNumber("65 8000 0000")).toBeNull();
    expect(normaliseNumber("+65 8000 000a")).toBeNull();
  });

  test("an Indonesian number typed whole is held to the Indonesian rule", () => {
    expect(normaliseNumber("0062 800 0000 0001")).toBe("+6280000000001");
    expect(normaliseNumber("+62 (0)800 0000 0001")).toBe("+6280000000001");
    expect(normaliseNumber("+62 21 8000 0000")).toBeNull();
    expect(normaliseNumber("+6262800000001")).toBeNull();
  });

  test("a number typed from + or 00 on has a code of its own", () => {
    for (const typed of ["+65", " +62 8", "0065", " 00"]) expect(typedWhole(typed), typed).toBe(true);
    for (const typed of ["", "0812", "812+", "8 00", "0 0"]) expect(typedWhole(typed), typed).toBe(false);
  });

  test("masked for the list of known numbers", () => {
    expect(maskNumber("+6280000000001")).toBe("0800****0001");
    expect(maskNumber("+62812345678")).toBe("0812****5678");
    expect(maskNumber("+6580000001")).toBe("+65 ****0001");
    expect(maskNumber("0812345678")).toBe("****5678");
  });

  test("read back in groups before it is stored", () => {
    expect(readBackNumber("+6280000000001")).toBe("+62 800 0000 0001");
    expect(readBackNumber("+62812345678")).toBe("+62 812 3456 78");
    expect(readBackNumber("+6580000001")).toBe("+65 8000 0001");
    expect(readBackNumber("+15550100000")).toBe("+1 5550 1000 00");
  });

  test("the country's code is told from the rest of the number", () => {
    // One digit for America and Russia, two or three for any other country.
    const codes = [
      ...["1", "7"],
      ...["20", "27", "30", "31", "32", "33", "34", "36", "39", "40", "41", "43", "44", "45", "46", "47", "48", "49"],
      ...["51", "52", "53", "54", "55", "56", "57", "58", "60", "61", "62", "63", "64", "65", "66"],
      ...["81", "82", "84", "86", "90", "91", "92", "93", "94", "95", "98"],
      ...["211", "299", "350", "359", "370", "389", "420", "423", "500", "599", "670", "692", "800", "850", "856"],
      ...["880", "960", "971", "996"],
    ];
    for (const code of codes) expect(numberGroups(`+${code}8000000000`)[0], code).toBe(`+${code}`);
    expect(numberGroups("Dihapus")).toEqual(["Dihapus"]);
    for (const other of ["6580000001", "HP +6580000001", "+6580000001 a"]) expect(numberGroups(other)).toEqual([other]);
  });
});
