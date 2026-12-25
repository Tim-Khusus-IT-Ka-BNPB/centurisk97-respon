// Upstream's three-day outlook (public/prediksi/data/prediksi.json): per regency and day, each
// hazard's figures, read with upstream's own level rules (besok_inti.js), never recomputed. A file
// that fails this contract is "cannot know", never an empty or calm answer. No imports, so the Node
// import scripts share this contract.

// The threats a regency is read for, in upstream's column order; rain stands apart.
const THREATS = ["BNJ", "LSR", "API", "ASP", "GEL", "ROB", "CEX"] as const;

type Row = readonly (number | null)[];

export type ForecastFile = {
  readonly dibuat: string;
  readonly kode: Readonly<
    Record<
      string,
      {
        readonly label: string;
        // The days its rows are of, and when they were made: each hazard's are its own.
        readonly hari: readonly string[];
        readonly dibuat?: string;
        readonly kol: readonly string[];
      }
    >
  >;
  readonly kab: readonly ({
    readonly id: string;
    readonly nama: string;
    readonly pn: string;
  } & Readonly<Record<string, unknown>>)[];
  readonly waspada: readonly { readonly kab: string; readonly tenggang: number; readonly maka: string }[];
};

const isCode = (value: unknown) => {
  const code = value as { label?: unknown; hari?: unknown; kol?: unknown } | null;
  return (
    typeof code?.label === "string" &&
    Array.isArray(code.hari) &&
    code.hari.every((day) => typeof day === "string") &&
    Array.isArray(code.kol) &&
    code.kol.every((column) => typeof column === "string")
  );
};

// The file as its contract says, or null. No regency and no rain column is a broken export.
export function checkForecastFile(json: unknown): ForecastFile | null {
  const file = json as Partial<ForecastFile> | null;
  if (typeof file?.dibuat !== "string" || Number.isNaN(Date.parse(file.dibuat))) return null;
  // JSON gives plain objects or arrays; an array has no HJN.
  const codes = (file.kode ?? {}) as Readonly<Record<string, unknown>>;
  if (!Object.values(codes).every(isCode) || !codes.HJN) return null;
  if (!Array.isArray(file.kab) || file.kab.length === 0) return null;
  const regencies = file.kab.every(
    (one) => /^\d{4}$/.test(String(one?.id)) && typeof one.nama === "string" && typeof one.pn === "string",
  );
  const advice =
    Array.isArray(file.waspada) &&
    file.waspada.every(
      (one) => typeof one?.kab === "string" && typeof one.maka === "string" && Number.isInteger(one.tenggang),
    );
  return regencies && advice ? (file as ForecastFile) : null;
}

// 0 Normal, 1 Waspada, 2 Siaga, 3 Awas: upstream's levels.
export type Level = 0 | 1 | 2 | 3;
const steps =
  (a: number, b: number, c: number) =>
  (value: number): Level =>
    value < a ? 0 : value < b ? 1 : value < c ? 2 : 3;
const rainLevel = steps(20, 50, 100);
const hotspotLevel = steps(0.2, 0.5, 0.8);
const clamp = (value: number): Level => Math.max(0, Math.min(3, Math.round(value))) as Level;

// One cell's level, or null when the file holds no figure for it (never 0).
export function cellLevel(code: string, columns: readonly string[] | undefined, row: Row | undefined): Level | null {
  if (!row || !columns) return null;
  const value = (name: string) => row[columns.indexOf(name)] ?? null;
  const read = (name: string, level: (value: number) => Level) => {
    const found = value(name);
    return found === null ? null : level(found);
  };
  switch (code) {
    case "HJN":
      return read("tot", rainLevel);
    case "API":
      return read("p", hotspotLevel);
    case "ASP":
      return read("kat", clamp);
    case "ROB":
      return read("lewat", (found) => (found ? 2 : 0));
    default:
      return read("lv", clamp);
  }
}

type OutlookDay = {
  readonly date: string;
  // Total rain of the day in whole mm, and its level; null when not known.
  readonly rainMm: number | null;
  readonly rainLevel: Level | null;
  // The threats above Normal that day.
  readonly threats: readonly { readonly code: string; readonly label: string; readonly level: Level }[];
};

// A day's highest level, of its rain and its threats: the one rule for a regency's page, the map and the list.
export const dayLevel = (day: {
  readonly rainLevel: Level | null;
  readonly threats: readonly { readonly level: Level }[];
}): Level => Math.max(day.rainLevel ?? 0, ...day.threats.map((threat) => threat.level)) as Level;

export type Outlook = {
  readonly regencyName: string;
  readonly provinceName: string;
  readonly madeAt: string;
  readonly days: readonly OutlookDay[];
  readonly advice: readonly { readonly date: string; readonly text: string }[];
};

// A regency's three days ("11.08"), or those from a date on; null when the file has none for it. The days are the
// rain's; another hazard may have been made for other days, so its figures are found by their date.
export function outlookOf(file: ForecastFile, regencyCode: string, from = ""): Outlook | null {
  const regency = file.kab.find((one) => one.id === regencyCode.replace(".", ""));
  if (regency === undefined) return null;
  const rain = file.kode.HJN as ForecastFile["kode"][string];
  const rows = (code: string) => regency[code] as readonly Row[] | undefined;
  const days = rain.hari.map((date, index) => {
    const rainRow = rows("HJN")?.[index];
    const total = rainRow?.[rain.kol.indexOf("tot")] ?? null;
    return {
      date,
      rainMm: total === null ? null : Math.round(total),
      rainLevel: cellLevel("HJN", rain.kol, rainRow),
      threats: THREATS.flatMap((code) => {
        const hazard = file.kode[code];
        if (hazard === undefined) return [];
        const level = cellLevel(code, hazard.kol, rows(code)?.[hazard.hari.indexOf(date)]) ?? 0;
        return level > 0 ? [{ code, label: hazard.label, level }] : [];
      }),
    };
  });
  return {
    regencyName: regency.nama,
    provinceName: regency.pn,
    madeAt: file.dibuat,
    days: days.filter((day) => day.date >= from),
    advice: file.waspada.flatMap((one) => {
      // A day the file does not hold is on or after no date.
      const date = rain.hari[one.tenggang - 1] as string;
      return one.kab === regency.id && date >= from ? [{ date, text: one.maka }] : [];
    }),
  };
}

export type RegencyWarning = {
  readonly regencyCode: string;
  readonly regencyName: string;
  readonly provinceName: string;
  // The highest level over the days, and the codes of the threats at that level, or the rain's when it stands above them.
  readonly level: Exclude<Level, 0>;
  readonly threats: readonly string[];
};

// Upstream's Peringatan view (DP-11), its rain counted as a regency's own page counts it: every regency at Waspada or
// above on any of the days, or of those from a date on, highest first, then by name.
export function warningsOf(file: ForecastFile, from = ""): readonly RegencyWarning[] {
  return file.kab
    .flatMap((regency) => {
      const code = `${regency.id.slice(0, 2)}.${regency.id.slice(2)}`;
      const { days } = outlookOf(file, code, from) as Outlook;
      const level = Math.max(0, ...days.map(dayLevel));
      if (level === 0) return [];
      const threats = days.flatMap((day) => day.threats).filter((one) => one.level === level);
      return [
        {
          regencyCode: code,
          regencyName: regency.nama,
          provinceName: regency.pn,
          level: level as Exclude<Level, 0>,
          threats: threats.length === 0 ? ["HJN"] : [...new Set(threats.map((one) => one.code))],
        },
      ];
    })
    .sort((a, b) => b.level - a.level || a.regencyName.localeCompare(b.regencyName, "id"));
}
