import { type Database, run, sql } from "../../src/platform/database.ts";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

type Days = { hari: string[]; dibuat?: string };
type Outlook = { dibuat: string; kode: Record<string, Days> };

const later = (date: string, days: number) => new Date(Date.parse(date) + days * DAY_MS);

// The made-up outlook of 0003, made this morning for the three days from today: one whose days are over is shown to
// no one.
export default async function seedForecast(db: Database): Promise<void> {
  const { default: made } = await import("../reference/forecast.json", { with: { type: "json" } });
  const file = structuredClone(made) as unknown as Outlook;
  // The date in Jakarta.
  const today = new Date(Date.now() + 7 * HOUR_MS).toISOString().slice(0, 10);
  const days = Math.round((Date.parse(today) - Date.parse(file.kode.HJN?.hari[0] as string)) / DAY_MS);
  // Never ahead of now: before six in the morning it is the evening's.
  file.dibuat = new Date(Math.min(later(file.dibuat, days).getTime(), Date.now() - HOUR_MS)).toISOString();
  for (const code of Object.values(file.kode)) {
    code.hari = code.hari.map((date) => later(date, days).toISOString().slice(0, 10));
    if (code.dibuat !== undefined) code.dibuat = file.dibuat;
  }
  await run(
    db,
    sql`update reference_file set body = ${JSON.stringify(file)}, data_date = ${today} where name = 'forecast'`,
  );
}
