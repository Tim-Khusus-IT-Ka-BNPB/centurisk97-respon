import type { StaffScope } from "../../domain/deskRights";
import type { EventTimeValue } from "../../domain/fieldState";
import type { Point } from "../../domain/geo";
import type { TicketStatus } from "../../domain/stages";
import { type Database, row, rows, run, sql } from "../../platform/database";
import type { StaffPrincipal } from "../../ports/identity";
import { NO_NEWER, regionCondition } from "./deskShared";

// What the public feed reads (K59, D84 to D86). Never a name, a number, a ticket, a text the
// reporter wrote, or the reporter's own point: the feed is built from the rows below alone.

// Only reports being handled or closed are public (HF5).
const SHOWN_SQL = sql`t.status in ('in_handling', 'closed')`;

const LATEST = sql`(select max(m.version) from report_version m where m.report_id = r.id)`;

export type ShownRow = {
  readonly report_id: string;
  readonly ticket_number: string;
  readonly hazard_type: string;
  readonly village_code: string;
  readonly status: TicketStatus;
  readonly sent_at: string;
  readonly fields: unknown;
  readonly centre_lat: number | null;
  readonly centre_lon: number | null;
};

// Handled reports by their tickets alone, newest first: all there are, or those of a filter. Read before they are
// joined into events, so many of them are light work, and only what is shown is read in full.
export const shownTickets = (
  db: Database,
  filter: {
    readonly hazardType?: string | null;
    readonly provinceCode?: string | null;
    readonly since?: Date;
    readonly before?: Date;
    readonly most?: number;
  } = {},
) =>
  rows<{ ticket_number: string; sent_at: string }>(
    db,
    sql`select r.ticket_number, r.sent_at from report r join ticket t on t.report_id = r.id
      where ${SHOWN_SQL}
        and (${filter.hazardType}::text is null or r.hazard_type = ${filter.hazardType})
        and (${filter.provinceCode}::text is null or r.province_code = ${filter.provinceCode})
        and (${filter.since}::timestamptz is null or r.sent_at >= ${filter.since})
        and (${filter.before}::timestamptz is null or r.sent_at < ${filter.before})
      order by r.sent_at desc, r.ticket_number limit ${filter.most}`,
  );

// Handled reports by their tickets, newest first, each with its village's centre: the only point the feed shows.
export const shownReports = (db: Database, tickets: readonly string[]) =>
  rows<ShownRow>(
    db,
    sql`select r.id as report_id, r.ticket_number, r.hazard_type, r.village_code, t.status, r.sent_at, v.fields,
        s.centre_lat, s.centre_lon
      from report r
      join ticket t on t.report_id = r.id
      join report_version v on v.report_id = r.id and v.version = ${LATEST}
      left join place_village_shape s on s.code = r.village_code
        and s.snapshot_id = (select id from place_snapshot where active)
      where ${SHOWN_SQL} and r.ticket_number in (select jsonb_array_elements_text(${tickets}))
      order by r.sent_at desc, r.ticket_number`,
  );

export type ClusterRow = {
  readonly ticket_number: string;
  readonly hazard_type: string;
  readonly village_code: string;
  readonly regency_code: string;
  readonly number_key: string;
  readonly status: TicketStatus;
  readonly sent_at: string;
  // The GPS point of a place picked by one, and the event time when it is known.
  readonly point: Point | null;
  readonly event_time: EventTimeValue | null;
  readonly placed_photo: boolean;
};

// Every report sent since a time, of a region or of all, to find the clusters among them; none in
// the folder. Of each only what the clusters read, as they may be many thousands. Two sent at one instant keep one
// order, as a cluster's first report names its card.
export const recentReports = (db: Database, since: Date, scope: StaffScope = { level: "national" }) =>
  rows<ClusterRow>(
    db,
    sql`select r.ticket_number, r.hazard_type, r.village_code, r.regency_code, r.number_key, t.status, r.sent_at,
        v.point, v.event_time,
        exists (select 1 from draft_photo p where p.draft_id = r.draft_id and p.badge in ('deviceGps', 'photoData'))
          as placed_photo
      from report r
      join ticket t on t.report_id = r.id
      join report_version v on v.report_id = r.id and ${NO_NEWER}
      where r.sent_at > ${since} and not t.doubted${regionCondition(scope)}
      order by r.sent_at desc, r.ticket_number`,
  );

// What reporters confirmed as the same event, among reports sent since a time.
export const recentLinks = async (db: Database, since: Date): Promise<(readonly [string, string])[]> =>
  (
    await rows<{ ticket_number: string; same_as: string }>(
      db,
      sql`select ticket_number, same_as from report_link where at > ${since}`,
    )
  ).map((one) => [one.ticket_number, one.same_as] as const);

// A photo's newest mark decides.
const NEWEST_MARK = sql`(select u.public from proof_publication u where u.proof_id = p.id order by u.id desc limit 1)`;

// The photos of the work an officer marked public, of these reports where they are shown.
export const publicProofs = (db: Database, tickets: readonly string[]) =>
  rows<{ id: string; ticket_number: string }>(
    db,
    sql`select p.id, p.ticket_number from handling_proof p join ticket t on t.ticket_number = p.ticket_number
      where ${SHOWN_SQL} and p.ticket_number in (select jsonb_array_elements_text(${tickets}))
        and coalesce(${NEWEST_MARK}, false)
      order by p.received_at desc`,
  );

export async function publicProofKey(db: Database, proofId: string): Promise<string | null> {
  const found = await row<{ store_key: string }>(
    db,
    sql`select p.store_key from handling_proof p join ticket t on t.ticket_number = p.ticket_number
      where p.id = ${proofId} and ${SHOWN_SQL} and coalesce(${NEWEST_MARK}, false)`,
  );
  return found?.store_key ?? null;
}

// Marks one photo of a report in the officer's region; false when there is no such photo, or it was
// forwarded to the officer, which the public never sees.
export const markProof = async (
  db: Database,
  staff: StaffPrincipal,
  ticketNumber: string,
  proofId: string,
  shown: boolean,
  at: Date,
): Promise<boolean> =>
  (await run(
    db,
    sql`insert into proof_publication (proof_id, public, staff_id, staff_label, at)
      select p.id, ${shown}, ${staff.staffId}, ${staff.label}, ${at}
      from handling_proof p join report r on r.ticket_number = p.ticket_number
      join ticket t on t.ticket_number = p.ticket_number
      where p.id = ${proofId} and p.ticket_number = ${ticketNumber} and not p.forwarded${regionCondition(staff.scope)}`,
  )) === 1;
