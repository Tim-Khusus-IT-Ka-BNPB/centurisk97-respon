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

  test("a code that is no country's, or costs more to call, is refused", () => {
    const given = [
      ...["1", "7", "20", "27", "30", "31", "32", "33", "34", "36", "39", "40", "41", "43", "44", "45", "46", "47"],
      ...["48", "49", "51", "52", "53", "54", "55", "56", "57", "58", "60", "61", "63", "64", "65", "66", "90", "91"],
      ...["92", "93", "94", "95", "98"],
      ...["211", "212", "213", "216", "218", "220", "221", "222", "223", "224", "225", "226", "227", "228", "229"],
      ...["230", "231", "232", "233", "234", "235", "236", "237", "238", "239", "240", "241", "242", "243", "244"],
      ...["245", "246", "247", "248", "249", "250", "251", "252", "253", "254", "255", "256", "257", "258", "260"],
      ...["261", "262", "263", "264", "265", "266", "267", "268", "269", "290", "291", "297", "298", "299"],
      ...["350", "351", "352", "353", "354", "355", "356", "357", "358", "359", "370", "371", "372", "373", "374"],
      ...["375", "376", "377", "378", "380", "381", "382", "383", "385", "386", "387", "389", "420", "421", "423"],
      ...["500", "501", "502", "503", "504", "505", "506", "507", "508", "509", "590", "591", "592", "593", "594"],
      ...["595", "596", "597", "598", "599", "670", "672", "673", "674", "675", "676", "677", "678", "679", "680"],
      ...["681", "682", "683", "685", "686", "687", "688", "689", "690", "691", "692", "960", "961", "962", "963"],
      ...["964", "965", "966", "967", "968", "970", "971", "972", "973", "974", "975", "976", "977", "992", "993"],
      ...["994", "995", "996", "998"],
    ];
    // Those of 62 and 8 have rules of their own.
    const codes = Array.from({ length: 900 }, (_, index) => String(index + 100)).filter(
      (code) => !/^(?:62|8)/.test(code),
    );
    for (const code of codes) {
      const known = given.some((one) => code.startsWith(one));
      expect(normaliseNumber(`+${code} 555 0100`), code).toBe(known ? `+${code}5550100` : null);
    }
    for (const code of ["800", "808", "878", "888", "851", "854", "857", "859", "871", "884", "889", "899"])
      for (const rest of ["12345678", "901234567", "1012345678"])
        expect(normaliseNumber(`+${code}${rest}`), code + rest).toBeNull();
  });

  test("a number that begins with 8 is a mobile number of its country, or an Indonesian one without its 62", () => {
    for (const typed of [
      ...["+81 70 1234 5678", "+81 80 1234 5678", "0081 90 1234 5678", "+82 10 1234 5678", "+84 312 345 678"],
      ...["+84 512 345 678", "+84 712 345 678", "+84 812 345 678", "+84 912 345 678", "+86 131 2345 6789"],
      ...["+86 199 2345 6789", "+850 191 234 5678", "+852 4123 4567", "+852 9123 4567", "+853 6123 4567"],
      ...["+855 12 345 678", "+855 97 123 4567", "+856 20 5512 3456", "+880 1712 345678", "+886 912 345 678"],
      // Satellite phones.
      ...["+870 773 123 456", "+881 612 345 678", "+881 912 345 678", "+882 16 5012 3456"],
      ...["+883 1 2345 6789 0", "+883 5 1000 1234 567"],
    ])
      expect(normaliseNumber(typed), typed).toBe(`+${typed.replace(/^00|\D/g, "")}`);
    for (const typed of [
      ...["+812-3456-7890", "00812 3456 7890", "+81 2345 6789 0", "+81 60 1234 5678", "+81 91 1234 5678"],
      ...["+81 90 1234 567", "+81 90 1234 56789", "+821 2345 6789", "+82 10 1234 567", "+82 10 1234 56789"],
      ...["+84 212 345 678", "+84 612 345 678", "+84 91 234 567", "+84 912 345 6789", "+86 121 2345 6789"],
      ...["+86 21 2345 6789", "+86 131 2345 678", "+86 131 2345 67890", "+850 181 234 5678", "+850 191 234 567"],
      ...["+850 191 234 56789", "+852 3123 4567", "+852 9123 456", "+852 9123 45678", "+853 5123 4567"],
      ...["+853 6123 456", "+853 6123 45678", "+855 12 345 67", "+855 97 123 45678", "+856 30 5512 3456"],
      ...["+856 20 5512 345", "+856 20 5512 34567", "+878 1234 5678", "+880 2712 345678", "+880 1712 34567"],
      ...["+880 1712 3456789", "+886 812 345 678", "+886 912 345 67", "+886 912 345 6789", "+870 773 123 45"],
      ...["+870 773 123 4567", "+881 512 345 678", "+881 612 345 67", "+881 612 345 6789", "+882 1234 5678"],
      ...["+882 15 5012 3456", "+882 16 5012 345", "+882 16 5012 34567", "+883 1234 56789", "+883 2 2345 6789 0"],
      ...["+883 1 2345 6789", "+895 1234 5678"],
    ])
      expect(normaliseNumber(typed), typed).toBeNull();
  });

  test("0809, which costs its caller more, is refused, and 0800 is not", () => {
    for (const typed of ["0809 1234 5678", "+62 809 1234 5678", "809 1234 5678"])
      expect(normaliseNumber(typed), typed).toBeNull();
    expect(normaliseNumber("0819 0912 3456")).toBe("+6281909123456");
  });

  test("an Indonesian number typed whole is held to the Indonesian rule", () => {
    expect(normaliseNumber("0062 800 0000 0001")).toBe("+6280000000001");
    expect(normaliseNumber("+62 (0)800 0000 0001")).toBe("+6280000000001");
    // The 0 it is dialled with inside the country, left before it.
    for (const typed of ["+62 0800 0000 0001", "62 0800 0000 0001", "0062 0800 0000 0001"])
      expect(normaliseNumber(typed), typed).toBe("+6280000000001");
    for (const typed of ["+62 00800 0000 0001", "00800 0000 0001", "+62 021 8000 0000"])
      expect(normaliseNumber(typed), typed).toBeNull();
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
