import type { ResponseRow } from "../../domain/response";
import { atomically, type Database, holds, rows, sql } from "../../platform/database";
import type { StaffPrincipal } from "../../ports/identity";
import { actionRow } from "./deskShared";

// The report taken in hand by one officer of the BPBD that has it, with its history row and log, or
// nothing: false when another profile took it first, or it closed meanwhile.
export async function takeReport(
  db: Database,
  staff: StaffPrincipal,
  taker: {
    readonly ticketNumber: string;
    // The BPBD the officer read the report under: given on meanwhile, the take is no longer theirs.
    readonly area: string;
    readonly profileId: string;
    readonly label: string;
  },
  at: Date,
): Promise<boolean> {
  const { ticketNumber, area, profileId, label } = taker;
  const done = await atomically(db, [
    holds(
      sql`exists (select 1 from ticket where ticket_number = ${ticketNumber} and assigned_area = ${area}
        and status not in ('closed', 'invalid'))`,
    ),
    sql`insert into report_taker (ticket_number, area, profile_id, staff_id, label, at)
      values (${ticketNumber}, ${area}, ${profileId}, ${staff.staffId}, ${label}, ${at})`,
    sql`insert into ticket_history (ticket_number, from_status, to_status, actor, actor_id, actor_label, at, event, detail)
      select ticket_number, status, status, 'staff', ${staff.staffId}, ${staff.label}, ${at}, 'take', ${{ taker: label }}
      from ticket where ticket_number = ${ticketNumber}`,
    actionRow(staff, ticketNumber, "take", at),
  ]);
  return done !== null;
}

// A month's reports as the response figures read them, each for the regency BPBD that has it: from
// when that BPBD last got it (sent, given to it by Pusdalops, or out of the folder), to its first open by that BPBD since
// (an open by BNPB or by the province is not that BPBD's answer) and to it being taken in hand there, by
// that BPBD or by its province, as the page says, and how easy its reporter found reporting. A report a
// province has is no regency's to answer, and one in the folder is nobody's yet.
export async function responseRows(
  db: Database,
  from: Date,
  to: Date,
): Promise<(ResponseRow & { regencyName: string })[]> {
  const found = await rows<{
    regency_code: string;
    regency_name: string;
    sent_at: string;
    seen_at: string | null;
    taken_at: string | null;
    rating: number | null;
  }>(
    db,
    sql`select g.regency_code, g.regency_name, g.got_at as sent_at,
        (select min(a.at) from staff_action a where a.ticket_number = g.ticket_number and a.action = 'view'
          and a.staff_kind = 'regionalOfficer' and a.staff_scope_level = 'regency'
          and a.staff_scope_code = g.regency_code and a.at >= g.got_at) as seen_at,
        (select k.at from report_taker k where k.ticket_number = g.ticket_number and k.area = g.regency_code
          and k.at >= g.got_at) as taken_at,
        g.rating
      from (
        select r.ticket_number, t.assigned_area as regency_code, a.name as regency_name,
          coalesce((select max(h.at) from ticket_history h where h.ticket_number = r.ticket_number
            and h.event in ('assigned', 'undoubted')), r.sent_at) as got_at,
          (select g.rating from report_rating g where g.report_id = r.id) as rating
        from report r join ticket t on t.ticket_number = r.ticket_number
          join place_regency a on a.code = t.assigned_area
          join place_snapshot s on s.id = a.snapshot_id and s.active
        where r.sent_at >= ${from} and r.sent_at < ${to} and not t.doubted
      ) g`,
  );
  const ms = (text: string | null) => (text === null ? null : Date.parse(text));
  return found.map((one) => ({
    regencyCode: one.regency_code,
    regencyName: one.regency_name,
    sentMs: Date.parse(one.sent_at),
    seenMs: ms(one.seen_at),
    takenMs: ms(one.taken_at),
    rating: one.rating,
  }));
}
