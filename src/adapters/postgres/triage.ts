import { SESSION_SLOT } from "../../domain/ownership";
import type { StrikeSubject } from "../../domain/strikes";
import type { Lines } from "../../domain/triageRequest";
import { type Database, empty, type Query, row, rows, sql } from "../../platform/database";
import { CHATTER, NOT_REFUSED } from "./drafts";

// Who sent a report: a signed-in account by its proved number, anyone else by the device. A typed number
// names no one, as anybody can type it.
export const SENDER = sql`case when r.owner_slot = ${SESSION_SLOT} then r.number_key else r.owner_slot end`;
export const sentBy = (sender: StrikeSubject): Query =>
  sender.subject === "number"
    ? sql`(r.number_key = ${sender.key} and r.owner_slot = ${SESSION_SLOT})`
    : sql`r.owner_slot = ${sender.key}`;

// One with no network kept stands for itself.
const NETWORK = sql`coalesce(r.network, r.id)`;

// Other people who reported the same hazard in the same district in that time, none found not to be true and none in
// the folder. One person can type many numbers on a phone, and one number on many phones: as many as there are of
// both, and none under this report's own number. Nor do phones on one network count for more than one, though another
// phone there still counts as one.
export async function otherReporters(
  db: Database,
  report: {
    readonly hazardType: string;
    readonly districtCode: string;
    readonly sender: StrikeSubject;
    readonly numberKey: string;
    readonly network: string | null;
    readonly since: Date;
    readonly until: Date;
  },
): Promise<number> {
  const found = await row<{ count: number }>(
    db,
    sql`select least(count(distinct ${SENDER}), count(distinct r.number_key), greatest(1,
        count(distinct ${NETWORK}) filter (where ${NETWORK} <> ${report.network ?? ""})))::int as count
      from report r join ticket t on t.report_id = r.id
      where r.hazard_type = ${report.hazardType} and r.district_code = ${report.districtCode}
        and not ${sentBy(report.sender)} and r.number_key <> ${report.numberKey} and t.status <> 'invalid' and not t.doubted
        and r.sent_at > ${report.since} and r.sent_at <= ${report.until}`,
  );
  return (found as { count: number }).count;
}

// What a sender's reports came to: one found not to be true outweighs one handled.
export async function senderHistory(db: Database, sender: StrikeSubject): Promise<"handled" | "none" | "invalid"> {
  const found = (await row<{ invalid: boolean | null; handled: boolean | null }>(
    db,
    sql`select bool_or(t.status = 'invalid') as invalid, bool_or(t.status = 'closed') as handled
      from report r join ticket t on t.report_id = r.id where ${sentBy(sender)}`,
  )) as { invalid: boolean | null; handled: boolean | null };
  if (found.invalid) return "invalid";
  return found.handled ? "handled" : "none";
}

// The reporter's own lines of a draft, in Indonesian where they were in another language; with what Sigap
// turned down when the report tells no story. A line the reporter wrote has its language kept, since the chat's
// AI read it; the label of a tapped button has none. With `newsOf`, also the lines of the news sent on that report.
export async function reporterLines(
  db: Database,
  draftId: string,
  told: boolean,
  newsOf: string | null = null,
): Promise<Lines> {
  const found = await rows<{ text: string; written: boolean }>(
    db,
    sql`select coalesce(text_indonesian, text_masked) as text, text_language is not null as written
      from draft_message m
      where speaker = 'reporter' and (${NOT_REFUSED}${told ? empty : sql` or (m.draft_id = ${draftId} and ${CHATTER})`})
        and draft_id in (select ${draftId}
          union all select d.id from report_draft d where d.follow_up_of = ${newsOf} and d.state = 'sent')
      order by draft_id <> ${draftId}, created_at, draft_id, seq`,
  );
  return {
    words: found.map((one) => one.text),
    written: found.filter((one) => one.written).map((one) => one.text),
  };
}
