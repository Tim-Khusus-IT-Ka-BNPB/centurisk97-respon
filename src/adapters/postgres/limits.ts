import { atomically, changedOne, type Database, holds, inTurn, row, run, sql } from "../../platform/database";

// Reads and raises one counter in one statement; the count returned includes this request.
export async function hitCounter(
  db: Database,
  limitId: string,
  subjectKey: string,
  windowStart: Date,
): Promise<number> {
  const found = await row<{ count: number }>(
    db,
    sql`insert into rate_counter (limit_id, subject_key, window_start, count)
      values (${limitId}, ${subjectKey}, ${windowStart}, 1)
      on conflict (limit_id, subject_key, window_start) do update set count = rate_counter.count + 1
      returning count`,
  );
  return (found as { count: number }).count;
}

// Takes one off a counter of that window, never below nothing.
export async function lowerCounter(db: Database, limitId: string, subjectKey: string, windowStart: Date) {
  await run(
    db,
    sql`update rate_counter set count = count - 1
      where limit_id = ${limitId} and subject_key = ${subjectKey} and window_start = ${windowStart} and count > 0`,
  );
}

// Counts one model call for the draft and for the number's WIB day, only while both are under
// their caps. The call is counted before it starts, so an aborted call counts too.
export async function claimModelCall(
  db: Database,
  draftId: string,
  numberKey: string,
  wibDate: string,
  caps: { readonly draft: number; readonly day: number },
): Promise<boolean> {
  const claimed = await atomically(db, [
    inTurn(numberKey),
    sql`update report_draft set model_calls = model_calls + 1 where id = ${draftId} and model_calls < ${caps.draft}`,
    changedOne,
    sql`insert into model_usage (number_key, wib_date, calls) values (${numberKey}, ${wibDate}, 1)
      on conflict (number_key, wib_date) do update set calls = model_usage.calls + 1`,
    holds(
      sql`(select calls from model_usage where number_key = ${numberKey} and wib_date = ${wibDate}) <= ${caps.day}`,
    ),
  ]);
  return claimed !== null;
}
