import type { Leveled, Reading } from "../../domain/level";
import { type Database, type Query, rows, sql } from "../../platform/database";

// The AI's answers about what a report's sender wrote, and the level a report comes to (decision 0021).

// One answer as it came, kept with its report; null when the AI gave none that can be used.
export const keepReading = (reportId: string, model: string | null, reading: Reading | null, at: Date): Query =>
  sql`insert into report_reading (report_id, asked_at, model, reading)
    values (${reportId}, ${at}, ${model}, ${reading})`;

// The first answer that can be used, and the one after it.
export async function readingsOf(db: Database, reportId: string): Promise<readonly [Reading | null, Reading | null]> {
  const found = await rows<{ reading: Reading }>(
    db,
    sql`select reading from report_reading where report_id = ${reportId} and reading is not null order by id limit 2`,
  );
  return [found[0]?.reading ?? null, found[1]?.reading ?? null];
}

export const keepLevel = (reportId: string, { level, reasons, order }: Leveled): Query =>
  sql`update ticket set level = ${level}, level_reasons = ${reasons}, level_order = ${order}
    where report_id = ${reportId}`;
