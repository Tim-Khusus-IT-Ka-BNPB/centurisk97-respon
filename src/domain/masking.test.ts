import { describe, expect, test } from "vitest";
import { msOfWork, timedTest } from "../testing/timed";
import { maskText, withoutTokens } from "./masking";

const reporter = { name: "Uji Satu", number: "+6280000000001" };
const nobody = { name: null, number: null };

describe("masking before the model and before storage", () => {
  test("the reporter's own name, own number and a NIK leave the message", () => {
    expect(maskText("saya Uji Satu, nomor 0800 0000 0001, NIK 3201010101010001", reporter)).toBe(
      "saya [nama pelapor], nomor [nomor HP], NIK [NIK]",
    );
  });

  test("a stored note keeps other names but loses numbers, ids and email", () => {
    expect(
      maskText(
        "Uji Satu melihat air di Desa Satu Jaya, Pak Contoh 0800 0000 0005 NIK 3201010101010002 uji@contoh.test",
        reporter,
      ),
    ).toBe("[nama pelapor] melihat air di Desa Satu Jaya, Pak Contoh [nomor HP] NIK [NIK] [email]");
  });

  test("the own name matches whole words in any case and spacing", () => {
    expect(maskText("UJI   satu datang", reporter)).toBe("[nama pelapor] datang");
    expect(maskText("Uji Satunya datang", reporter)).toBe("Uji Satunya datang");
    expect(maskText("PakUji Satu datang", reporter)).toBe("PakUji Satu datang");
    expect(maskText("Uji saja datang", reporter)).toBe("Uji saja datang");
  });

  test("a name with pattern characters is matched literally", () => {
    expect(maskText("A.B. hadir, AxBx tidak", { name: "A.B.", number: null })).toBe("[nama pelapor] hadir, AxBx tidak");
    expect(maskText("hanya , spasi", { name: "   ", number: null })).toBe("hanya , spasi");
    expect(maskText("hanya , spasi", { name: "", number: null })).toBe("hanya , spasi");
  });

  test("the own number in every written form", () => {
    for (const written of [
      "080000000001",
      "0800-0000-0001",
      "6280000000001",
      "+62 800 0000 0001",
      "+62.800.0000.0001",
      "0062 800 0000 0001",
      "800 0000 0001",
    ]) {
      expect(maskText(`hubungi ${written} ya`, reporter)).toBe("hubungi [nomor HP] ya");
    }
  });

  test("an own number of another country, in every written form", () => {
    const abroad = { name: null, number: "+6580000001" };
    for (const written of ["+65 8000 0001", "65-8000-0001", "0065 80000001", "08000 0001", "8000 0001"])
      expect(maskText(`hubungi ${written} ya`, abroad)).toBe("hubungi [nomor HP] ya");
    expect(maskText("+62 8000 0001 x", abroad)).toBe("+62 [nomor HP] x");
    expect(maskText("8000 0001 x", { name: null, number: "Dihapus" })).toBe("8000 0001 x");
  });

  test("an own number of another country with brackets, dots and dashes as people write them", () => {
    const american = { name: null, number: "+14155550100" };
    for (const written of [
      ...["+1 (415) 555-0100", "(415) 555-0100", "+1(415)555-0100", "1 (415) 555 0100", "001 (415) 555-0100"],
      ...["+1.415.555.0100", "415.555.0100", "+1 - 415 - 555 - 0100", "(+1) 415 555 0100", "(+1) (415) 555-0100"],
      ...["(+1 415) 555-0100", "+1 415\u2010555\u20130100", "415 - 555 - 0100", "(415)5550100"],
    ])
      expect(maskText(`hubungi ${written}.`, american), written).toBe("hubungi [nomor HP].");
    const british = { name: null, number: "+442079460958" };
    for (const written of ["+44 (0)20 7946 0958", "+44 (0) 20 7946 0958", "(020) 7946 0958", "0044 20 7946 0958"])
      expect(maskText(`hubungi ${written} ya`, british), written).toBe("hubungi [nomor HP] ya");
    // A whole number in brackets keeps them both.
    expect(maskText("saya (+1 415 555 0100) di sini", american)).toBe("saya ([nomor HP]) di sini");
    expect(maskText("saya (4155550100)", american)).toBe("saya ([nomor HP])");
    // Four marks between two digits, or a word, are no part of a number.
    expect(maskText("415 -- 555 0100", american)).toBe("415 -- 555 0100");
    expect(maskText("415 rumah, 555 orang, 0100", american)).toBe("415 rumah, 555 orang, 0100");
    expect(maskText("(415) 555-01001", american)).toBe("(415) 555-01001");
  });

  test("a short own number is masked with its code or a 0, and a count of the same digits stays", () => {
    const niue = { name: null, number: "+68340012" };
    expect(maskText("+683 40012 dan 00683-40012 dan 040012", niue)).toBe("[nomor HP] dan [nomor HP] dan [nomor HP]");
    expect(maskText("ada 40012 rumah, 40.012 orang", niue)).toBe("ada 40012 rumah, 40.012 orang");
    const seven = { name: null, number: "+2471234567" };
    expect(maskText("hubungi 123 4567", seven)).toBe("hubungi [nomor HP]");
  });

  test("a longer digit run that only starts like the own number stays a count list", () => {
    expect(maskText("80000000001234 x", { name: null, number: "+6280000000001" })).toBe("80000000001234 x");
    expect(maskText("980000000001 x", { name: null, number: "+6280000000001" })).toBe("980000000001 x");
    // Typed with a +, it is a number all the same, of whomever.
    expect(maskText("+80000000001 x", { name: null, number: "+6280000000001" })).toBe("[nomor HP] x");
  });

  test("the own number is masked every time it appears", () => {
    expect(maskText("080000000001 dan 080000000001", { name: null, number: "+6280000000001" })).toBe(
      "[nomor HP] dan [nomor HP]",
    );
    expect(maskText("800 0000 0001 dan 800 0000 0001", { name: null, number: "+6280000000001" })).toBe(
      "[nomor HP] dan [nomor HP]",
    );
  });

  test("with no name or number nothing of the reporter is looked for", () => {
    expect(maskText("null", nobody)).toBe("null");
  });

  test("a malformed stored number masks nothing of its own", () => {
    for (const number of ["6280000000001", "x+6280000000001", "+6280000000001x"]) {
      expect(maskText("kode 80000000001", { name: null, number })).toBe("kode 80000000001");
    }
  });

  test("ported pattern rules: phone numbers of anyone", () => {
    expect(maskText("telp 081234567890.", nobody)).toBe("telp [nomor HP].");
    expect(maskText("telp +62 812-3456-7890", nobody)).toBe("telp [nomor HP]");
    expect(maskText("telp 62812345678", nobody)).toBe("telp [nomor HP]");
    expect(maskText("telp (0812) 3456 7890", nobody)).toBe("telp [nomor HP]");
    expect(maskText("telp (+62 812) 345-67", nobody)).toBe("telp [nomor HP]");
    expect(maskText("telp (0812)3456 7890.", nobody)).toBe("telp [nomor HP].");
    expect(maskText("telp (0812) 3456 78 90", nobody)).toBe("telp [nomor HP]");
    expect(maskText("telp (0812) 345678", nobody)).toBe("telp [nomor HP]");
    expect(maskText("telp (0812) 1 2345 678", nobody)).toBe("telp (0812) 1 2345 678");
  });

  test("numbers of any country, of anyone, written with + or 00", () => {
    for (const written of [
      ...["+60 12-345 6789", "+1 (415) 555-0100", "006591234567", "+6591234567", "+65 9123 4567", "+ 65 9123 4567"],
      ...["(+65) 9123 4567", "+(65) 9123 4567", "+65.9123.4567", "+65-9123-4567", "+65 - 9123 - 4567"],
      ...["+1-415-555-0100", "+1.415.555.0100", "+1 415.555.0100", "001 (415) 555-0100", "+1 415\u2010555\u20130100"],
      ...["+44 (0)20 7946 0958", "+33 6 12 34 56 78", "+33 6.12.34.56.78", "+49 151 23456789", "+61 412 345 678"],
      ...["+81 90 1234 5678", "+81 3 1234 5678", "+82 10 1234 5678", "+84 912 345 678", "+86 131 2345 6789"],
      ...["+91 98765 43210", "+94 71 234 5678", "+95 9 123 456 789", "+673 712 3456", "+852 9123 4567"],
      ...["+855 12 345 678", "+880 1712-345678", "+886 912 345 678", "+966 50 123 4567", "+971 50 123 4567"],
      ...["+670 7723 4567", "+290 12345", "+675 7012 3456", "+62 21 2982 7793", "+812 3456 7890"],
      ...["0060123456789", "0060 12-345 6789", "+123456789012345", "00123456789012345"],
    ])
      expect(maskText(`teman ${written}, tolong`, nobody), written).toBe("teman [nomor HP], tolong");
    expect(maskText("WA+6591234567 telp.006591234567", nobody)).toBe("WA[nomor HP] telp.[nomor HP]");
    expect(maskText("(+65 9123 4567)", nobody)).toBe("([nomor HP])");
    expect(maskText("+65 9123 4567/+65 9876 5432 +60 12-345 6789", nobody)).toBe("[nomor HP]/[nomor HP] [nomor HP]");
  });

  test("the figure beside a number written with + or 00 stays, and so does a NIK's mark", () => {
    for (const rest of [
      ...[
        " 3 orang hilang",
        " 12 rumah rusak",
        " 1.250 jiwa mengungsi",
        " 150 KK",
        " 2 ribu warga",
        " 40cm",
        ". 3 orang",
      ],
      ...[", 3 orang", " 25-12-2026", " 25.12.2026", " 5/1/2027", " 25/12", " 25 Desember", " 10.30", " 10:30"],
      ...[" jam 10.30", " 1.5 meter", " 106.84561", "\n3 orang"],
    ])
      for (const number of ["+6591234567", "+65 9123 4567", "0065 9123 4567"])
        expect(maskText(`${number}${rest}`, nobody), number + rest).toBe(`[nomor HP]${rest}`);
    for (const id of ["3201010101010001", "3201 0101 0101 0001"])
      expect(maskText(`+6591234567 ${id}`, nobody), id).toBe("[nomor HP] [NIK]");
    expect(maskText("+65 9123 4567 3201010101010001", nobody)).toBe("[nomor HP] [NIK]");
    // A last group that only looks like a count's beginning belongs to the number.
    expect(maskText("+33 6 12 34 56 78 orangtua", nobody)).toBe("[nomor HP] orangtua");
  });

  test("points, amounts, counts, dates, hours and ticket numbers are no number of another country", () => {
    for (const text of [
      ...["+6.2088, +106.8456", "+6.208812 +106.845612", "+1.4925 124.8413", "+1.49251234", "+95.32123456"],
      ...["+106.84561234", "+141.00123456", "+1.5 124.841312", "-6.2088 106.8456", "-6.0012345678", "-6,0012345678"],
      ...["Rp15.000.000", "+15.000.000 rupiah", "Rp +150.000.000", "+1.500.000.000", "Rp 1.250.000.000"],
      ...["+10 orang, +20 rumah", "+100 200 300", "+11 22 33 44 55", "+5 +10 +15 +20", "+12 rumah 34 jiwa 56 desa"],
      ...["10 20 30 40 50 60", "100 200 300 400 jiwa", "12345678 orang", "+650 cm", "+12.50 dan +13.00"],
      ...["UTC+7 25-12-2026", "25-12-2026 10.00 (+7)", "2026-12-25T10:00:00+07:00", "jam 00.30 12-12-2026"],
      ...["23.00 12-12-2026", "3.0012345678", "00:15 25/12/2026", "12-12-2026 dan 13.12.2026"],
      ...["LA-251226-63", "LA-00125122663", "#00123456789", "TKT00123456789", "12/00123456789", "tiket 00123456789"],
      ...["LA-081226-1534", "la-081226-7"],
      ...[
        "Nomor laporan: 00123456789",
        "resi 00123456789",
        "+1234567",
        "001234567",
        "+12345678901234567",
        "+012345678",
      ],
    ])
      expect(maskText(text, nobody), text).toBe(text);
  });

  test("a mobile number after the letters of a report number is still one", () => {
    for (const number of ["081234567890", "0812-3456-7890", "0812 3456 7890", "081234-567890", "081234-5678-90"])
      expect(maskText(`hubungi LA-${number}`, nobody), number).not.toMatch(/\d/);
  });

  test("short or non mobile digit runs are not phone numbers", () => {
    expect(maskText("08123456 orang", nobody)).toBe("08123456 orang");
    expect(maskText("0212345678901", nobody)).toBe("0212345678901");
    expect(maskText("x+081234567890", nobody)).toBe("x+081234567890");
    expect(maskText("5081234567890", nobody)).toBe("5081234567890");
    expect(maskText("08123456789012345", nobody)).toBe("08123456789012345");
  });

  test("a point is no phone number and no NIK", () => {
    for (const point of [
      ...["-0.891712, 119.870712", "-0.891712 119.870712", "-0.8917 119.8707", "0.81234567", "0.812345678901 di sini"],
      ...["1.492512 124.841312", "-6.208812 106.845612", "106.845612 -6.208812", "124.841312 1.492512"],
    ])
      expect(maskText(`titik ${point}`, nobody), point).toBe(`titik ${point}`);
    // Written with dots or a dash, a phone number is one still.
    for (const written of ["0.812.3456.7890", "0812.3456.7890", "0.812 3456 7890", "0.812-3456-7890"])
      expect(maskText(`telp ${written}`, nobody), written).toBe("telp [nomor HP]");
  });

  test("ported pattern rules: a NIK in up to four groups", () => {
    expect(maskText("nik 3201010101010001", nobody)).toBe("nik [NIK]");
    expect(maskText("nik 3201 0101 0101 0001", nobody)).toBe("nik [NIK]");
    for (const after of [" warga", " 5 orang", ", alamat"])
      for (const id of ["3201 0101 0101 0001", "320101-01-01-010001"])
        expect(maskText(`nik ${id}${after}`, nobody)).toBe(`nik [NIK]${after}`);
    // The 16 digits of a phone number and a count are none.
    expect(maskText("62 81234567890 100 orang mengungsi", nobody)).toBe("[nomor HP] 100 orang mengungsi");
    expect(maskText("nik 320101-01-01-010001", nobody)).toBe("nik [NIK]");
    expect(maskText("nik 320101.010101.0001", nobody)).toBe("nik [NIK]");
  });

  test("count lists, decimals and other lengths are not a NIK", () => {
    expect(maskText("10 20 30 40 50 60 70 80", nobody)).toBe("10 20 30 40 50 60 70 80");
    expect(maskText("32010101 01010001 1 2", nobody)).toBe("32010101 01010001 1 2");
    expect(maskText("320101010101000", nobody)).toBe("320101010101000");
    expect(maskText("32010101010100012", nobody)).toBe("32010101010100012");
    expect(maskText("1.3201010101010001", nobody)).toBe("1.3201010101010001");
    expect(maskText("1,3201010101010001", nobody)).toBe("1,3201010101010001");
    expect(maskText("32.01.01.010101-0001", nobody)).toBe("32.01.01.010101-0001");
    expect(maskText("132.01.01.010101.0001", nobody)).toBe("132.01.01.010101.0001");
    expect(maskText("32.01.01.010101.00012", nobody)).toBe("32.01.01.010101.00012");
  });

  test("a NIK beside a point, a decimal or anything else is one still", () => {
    for (const [text, masked] of [
      ["1.492512 3201010101010001 NIK ibu saya", "1.492512 [NIK] NIK ibu saya"],
      ["3201010101010001 119.87", "[NIK] 119.87"],
      ["119.87 3201010101010001", "119.87 [NIK]"],
      ["3201010101010001 1.492512 124.841312", "[NIK] 1.492512 124.841312"],
      ["3201010101010001,5", "[NIK],5"],
      ["nik 32.01.01.010101.0001.", "nik [NIK]."],
      ["nik 32-01-01-010101-0001 di 1.4925 124.8413", "nik [NIK] di 1.4925 124.8413"],
      ["nik 32 01 01 010101 0001", "nik [NIK]"],
    ] as const)
      expect(maskText(text, nobody), text).toBe(masked);
  });

  test("a NIK in groups after another figure is one still, and years in a row are none", () => {
    for (const before of ["jam 5", "tgl 25", "04:12", "25-12-2026", "rt 3 rw 2", "rp 500.000", "1.492512 124.841312"])
      for (const id of ["3201 0101 0101 0001", "3201-0101-0101-0001", "320101 010101 0001", "1971 0101 0101 0001"])
        expect(maskText(`${before} ${id} nik saya`, nobody), before + id).toBe(`${before} [NIK] nik saya`);
    for (const text of ["tahun 2021 2022 2023 2024", "1998 1999 2000 2001 banjir", "2020 2021 2022 2023 2024 2025"])
      expect(maskText(text, nobody), text).toBe(text);
    expect(maskText("5 0201 0101 0101 0001", nobody)).toBe("5 0201 0101 0101 0001");
    expect(maskText("5 3201 0101-0101 0001 7", nobody)).toBe("5 3201 0101-0101 0001 7");
  });

  test("an Indonesian mobile number in every spelling", () => {
    for (const written of [
      ...[
        "0812 - 3456 - 7890",
        "0812\u20133456\u20137890",
        "0812 \u2014 3456 \u2014 7890",
        "0812\u201334\u201356\u201378\u201390",
      ],
      ...[
        "0812,3456,7890",
        "0812/3456/7890",
        "0812 / 3456 / 7890",
        "0812_3456_7890",
        "0812  3456  7890",
        "0812 \t3456   7890",
      ],
      ...["0812\n3456\n7890", "0812 \r\n 3456 \r\n 7890", "0812.3456 - 7890", "+62 - 812 - 3456 - 7890"],
      ...[
        "62 812 - 3456 - 7890",
        "62-812-3456-7890",
        "62\u2013812\u20133456\u20137890",
        "62 - 81234567890",
        "08 1234 5678",
      ],
      ...["(0812) - 3456 - 7890", "(0812)\u20133456\u20137890", "(0812) 3456 - 7890", "0 8 1 2 3 4 5 6 7 8 9 0"],
    ])
      expect(maskText(`telp ${written} ya`, nobody), written).toBe("telp [nomor HP] ya");
    expect(maskText("0812 3456 7890/0813 1111 2222, 081234567890,081311112222", nobody)).toBe(
      "[nomor HP]/[nomor HP], [nomor HP],[nomor HP]",
    );
    for (const text of ["RT 08,09,10,11,12", "RT 08/09/10/11/12", "08,12,15,20,30 orang", "RT 08, 120, 150, 200, 300"])
      expect(maskText(text, nobody), text).toBe(text);
  });

  test("the figure beside an Indonesian number stays", () => {
    expect(maskText("0812-3456-789, 300 orang, 0812-3456-789, 300 terjebak", nobody)).toBe(
      "[nomor HP], 300 orang, [nomor HP], 300 terjebak",
    );
    for (const number of ["081234567890", "0812 3456 7890", "0812-3456-789", "+62 812 3456 7890", "(0812) 3456 7890"])
      for (const rest of [
        ...[
          " 2 orang tertimbun",
          " 12 orang hanyut",
          " 5 rumah roboh",
          " 1.250 jiwa",
          " 150 KK",
          " 10.30",
          " 25-12-2026",
        ],
        ...[
          " 25/12",
          " 1.5 meter",
          " - 2 orang luka",
          " / 3 korban",
          "/12 orang",
          ",3 orang hilang",
          "\n3 orang hilang",
        ],
        ...[
          "\n2. rumah rusak",
          " - 5 ekor sapi",
          " 3 perahu",
          ", 3 orang",
          " \u2013 40 rumah",
          "-2 orang",
          "\u20132 orang",
          "  7 kk",
        ],
      ])
        expect(maskText(`${number}${rest}`, nobody), number + rest).toBe(`[nomor HP]${rest}`);
    expect(maskText("6281234567890 100 orang, 62 812 3456 7890 dan 123 orang", nobody)).toBe(
      "[nomor HP] 100 orang, [nomor HP] dan 123 orang",
    );
    // Where the number would be too short without it, it was its own.
    expect(maskText("0812 3456 78 orang", nobody)).toBe("[nomor HP] orang");
    expect(maskText("(0812) 3456 78 orang", nobody)).toBe("[nomor HP] orang");
    // An hour or a day that begins with 08 is no number, with its date or hour after it.
    for (const text of ["jam 08.30 25-12-2026", "tanggal 08-12-2026 10.30", "jam 08.30 12/12/2026", "08 orang 1234567"])
      expect(maskText(text, nobody), text).toBe(text);
  });

  test("a figure after a whole number stays, whatever its word", () => {
    for (const number of [
      ...["081234567890", "0812345678", "0812 3456 7890", "0812-3456-789", "0812,3456,7890", "08 1234567890"],
      ...["+62 812 3456 7890", "0062 812 3456 7890", "(+62) 812 3456 7890", "+(62) 812-3456-7890", "62 812 3456 7890"],
      ...["(0812) 3456 7890", "(0812) 3456-789", "+62 (0)812 3456 7890", "+62 0812 3456 7890"],
      ...["+65 9123 45678", "+1 (415) 555-0100", "+60 12-345 6789", "+971 50 123 4567"],
    ])
      for (const rest of [" 12 terjebak", " 1500 mengungsi", " 40pohon", "\n12 terjebak"])
        expect(maskText(`wa ${number}${rest}`, nobody), number + rest).toBe(`wa [nomor HP]${rest}`);
    // A last group before a word that is no figure's belongs to a number that is not whole without it.
    for (const written of [
      "0812 34 56 78 90",
      "0812 3456 78 90",
      "0812 345 678 90",
      "(0812) 3456 78 90",
      "+380 44 123 45 67",
    ])
      expect(maskText(`wa ${written} ya`, nobody), written).toBe("wa [nomor HP] ya");
    expect(maskText("0812 345 678 12 org dan 0813 345 678 3 siswa", nobody)).toBe(
      "[nomor HP] 12 org dan [nomor HP] 3 siswa",
    );
  });

  test("a mobile number with a slash, a comma, a new line or two marks between its groups", () => {
    for (const written of [
      ...["0812--3456--7890", "0812 . 3456 . 7890", "62_812_3456_7890", "+62/812/3456/7890", "+62_812_3456_7890"],
      ...["+62,812,3456,7890", "+62\n812\n3456\n7890", "0062/812/3456/7890"],
      ...["0812, 3456, 7890", "+62 812, 3456, 7890"],
    ])
      expect(maskText(`telp ${written} ya`, nobody), written).toBe("telp [nomor HP] ya");
  });

  test("a mobile number with no 0 in front", () => {
    for (const written of ["8123456789", "81234567890", "895345678901", "812 3456 7890", "812-3456-789", "8120000100"])
      expect(maskText(`wa ${written} ya`, nobody), written).toBe("wa [nomor HP] ya");
    for (const rest of ["jam 5", "rt 3", "km 12", "hari ini", "des"])
      expect(maskText(`81234567890 ${rest}`, nobody), rest).toBe(`[nomor HP] ${rest}`);
    // A sum of money.
    for (const text of ["rugi 85000000000", "kerugian 8500000000 dan 3 jembatan", "8512345678 rupiah"])
      expect(maskText(text, nobody), text).toBe(text);
    for (const text of [
      ...["rp 8500000000", "Rp. 8500000000", "Rp8500000000", "81234567890 jiwa", "850 1200 3400 kk", "812345678 ya"],
      ...[
        "8412345678 ya",
        "8612345678 ya",
        "8012345678",
        "812 3456-7890",
        "812 3456 78",
        "8123456789.5",
        "8123456789,5",
      ],
      ...["x8123456789", "#8123456789", "1,8123456789", "8123456789012"],
    ])
      expect(maskText(text, nobody), text).toBe(text);
  });

  test("a day, a month with its year and an hour that begin with 08 are no number, with the count after them", () => {
    for (const text of [
      ...["08-12-2026 1500 jiwa", "banjir 08.01.2027 12 org hanyut", "08/12/2026 1500 jiwa", "08-12-26 1500 jiwa"],
      ...["17-08-2026 1500 jiwa", "17.08.2026 1500 jiwa", "08-12 15000 jiwa", "jam 08.30 15000 jiwa"],
      ...["2026-08-12 15000 jiwa"],
      // An hour up to another, a day with its hour, and a report's own number.
      ...["08.00-12.00 1500 jiwa", "08:00 - 12:00 1500 jiwa", "08.00–12.00", "08.00-9.30", "tgl 08 12.30 1500 jiwa"],
      ...["tgl 08 7:30", "laporan LA-081226-15 2 orang luka", "la-081226-15 2 orang luka"],
    ])
      expect(maskText(text, nobody), text).toBe(text);
    for (const written of [
      "08-1234-5678",
      "08-12-3456-7890",
      "08.12.3456.7890",
      "08-12 3456 7890",
      "08-2026-15007",
      "08.12-14.56.78.90",
    ])
      expect(maskText(`${written} ya`, nobody), written).toBe("[nomor HP] ya");
  });

  test("a phone number told in words is masked, in Indonesian and in each language a page is in", () => {
    for (const told of [
      ...[
        "nol delapan satu dua tiga empat lima enam tujuh delapan sembilan",
        "enam dua delapan satu dua tiga empat lima enam tujuh delapan",
      ],
      ...[
        "Kosong Delapan Satu Dua, Tiga Empat Lima Enam, Tujuh Lapan Sembilan Nol",
        "delapan satu dua tiga empat lima enam tujuh delapan",
      ],
      ...[
        "nol-delapan-satu-dua-tiga-empat-lima-enam-tujuh",
        "nol delapan dua belas tiga empat lima enam tujuh delapan",
      ],
      ...[
        "nol wolu siji loro telu papat limo enem pitu wolu songo",
        "nol wolu setunggal kalih tiga sekawan gangsal nem pitu",
      ],
      ...[
        "nol dalapan hiji dua tilu opat lima genep tujuh dalapan salapan",
        "nol ballu’ sèttong dhuwa' tello' empa' lema' ennem petto' ballu' sanga'",
      ],
      ...[
        "nol kutus besik dua telu papat lima nenem pitu kutus sia",
        "nol baluq sekeq due telu empat lime enem pitu baluq siwaq",
      ],
      ...[
        "nol salapan ciek duo tigo ampek limo anam tujuah salapan sambilan",
        "nol ualu sada dua tolu opat lima onom pitu ualu sia",
      ],
      ...[
        "nol waluh sada dua telu empat lima enem pitu waluh siwah",
        "nol salapan sada dua tolu opat lima onom pitu salapan sambilan",
      ],
      ...[
        "nol ualuh sada dua tolu opat lima onom pitu ualuh siah",
        "nol walu sara dua tölu öfa lima önö fitu walu siwa",
      ],
      ...[
        "nol lapan sa dua lhèe peuet limong nam tujoh lapan sikureueng",
        "kosong lapan satu duo tigo empat limo enam tujuh lapan sembilan",
      ],
      ...["nol walu sai khua telu pa lima nom pitu walu siwa", "nol walu asa dua talu ampat lima anam pitu walu sanga"],
      ...[
        "nol hanya ije due telu epat lime jahawen uju hanya jalatien",
        "nol arua séddi dua tellu eppa' lima enneng pitu arua asera",
      ],
      ...[
        "nol sagantuju se're rua tallu appa' lima annang tuju sagantuju salapang",
        "nol karua mesa' dua tallu a'pa' lima annan pitu karua kasera",
      ],
      ...[
        "nol walu tuwewu duluwo totolu opato limo olomo pitu walu tio",
        "nol dalapang satu dua tiga ampa lima anam tuju dalapang sambilang",
      ],
      ...[
        "nol delapan satu dua tiga ampat lima enam tuju delapan sembilan",
        "zero eight one two three four five six seven eight nine",
      ],
    ])
      for (const [before, after] of [
        ["hubungi ", " ya"],
        ["(WA:", ")"],
        ["", ". Air naik"],
      ])
        expect(maskText(`${before}${told}${after}`, nobody), told).toBe(`${before}[nomor HP]${after}`);
  });

  test("the people and houses counted beside a number told in words stay", () => {
    const told = "nol wolu siji loro telu papat limo enem pitu wolu";
    for (const [before, after] of [
      ["wong loro ", ""],
      ["wong wolu ", " nggih"],
      ["", " loro wong ilang"],
      ["", ", telu omah ambruk"],
      ["", " dua puluh lima orang mengungsi"],
      ["", " dua belas warga terjebak"],
      ["", " tilu puluh jalma"],
      ["", " lima ratus rumah"],
      ["", " tigo ribu urang"],
      ["", " dua orang hilang"],
    ] as const)
      expect(maskText(`${before}${told}${after}`, nobody), before + after).toBe(`${before}[nomor HP]${after}`);
    // Whose child or house it is counts none, so the last digit was the number's.
    for (const after of ["omahku kebanjiran", "anak saya hilang", "rumah kami roboh"])
      expect(maskText(`${told} ${after}`, nobody), after).toBe(`[nomor HP] ${after}`);
    expect(maskText(`${told} lima orang sayap kiri`, nobody)).toBe("[nomor HP] lima orang sayap kiri");
    // Too short a number without it, so it was its own.
    expect(maskText("nol wolu siji loro telu papat limo enem pitu wong", nobody)).toBe("[nomor HP] wong");
  });

  test("figures told in words that are no phone number stay", () => {
    for (const text of [
      ...["wong loro tatu, siji ilang, telu omah ambruk", "dua tiga empat lima enam tujuh delapan sembilan rumah"],
      ...[
        "nol delapan satu dua tiga empat lima enam",
        "delapan nol satu dua tiga empat lima enam tujuh",
        "jam wolu, pitu wong ilang",
      ],
      ...["xnol delapan satu dua tiga empat lima enam tujuh", "nol delapan satu dua tiga empat lima enam tujuhan"],
      ...[
        "delapan satu dua tiga, empat lima enam",
        "nol korban, delapan luka, satu hilang, dua sakit, tiga rumah, lima motor",
      ],
    ])
      expect(maskText(text, nobody), text).toBe(text);
  });

  timedTest("a long line of number words is read at once", () => {
    for (const words of [
      "nol ",
      "nol wolu ",
      "enam dua ",
      "delapan ",
      "nol wolu siji loro telu papat limo enem x ",
      "nol'",
    ]) {
      const line = words.repeat(Math.ceil(20_000 / words.length));
      expect(
        msOfWork(() => maskText(line, nobody)),
        words,
      ).toBeLessThan(200);
    }
  });

  test("ported pattern rules: email addresses", () => {
    expect(maskText("surel a.b+c@sub.contoh.co.id ok", nobody)).toBe("surel [email] ok");
    expect(maskText("bukan surel a@b", nobody)).toBe("bukan surel a@b");
  });

  test("where words are read, a number, a NIK or an address gives way to commas, and a name stays", () => {
    const masked = maskText("Uji 081234567890 a@b.id 3201010101010001 ok", { name: "Uji", number: null });
    expect(withoutTokens(masked)).toBe("[nama pelapor] ,,,,,,,,,, ,,,,,,, ,,,,, ok");
    expect(withoutTokens(masked.toLowerCase())).toBe("[nama pelapor] ,,,,,,,,,, ,,,,,,, ,,,,, ok");
  });

  test("a text with nothing personal is unchanged", () => {
    expect(maskText("air setinggi lutut di 3 rumah", reporter)).toBe("air setinggi lutut di 3 rumah");
  });
});
