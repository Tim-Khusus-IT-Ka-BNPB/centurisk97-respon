import { type Database, row, rows, run, sql } from "../../platform/database";
import type { EstimateAnswer } from "../../ports/signals";
import { BACKED, type BackedReport, type BackedRow, backedOf } from "./backing";

// The SI's answers about how likely a report is real (decision 0025), and which reports it is asked about.

// The reports the SI is asked about now, the newest first, of those sent after `sentAfter`. One it was never asked
// about, or asked fewer than `tries` times without an estimate. And one sent after `renewedAfter` and still in work,
// once as much time went by since it was last asked about as had between its sending and that asking, an hour at
// least; or once what its level rests on changed, or its reporter sent news. None that was asked about since
// `askedBefore`, none that lost its words, and none an officer made a report again. An asking counts whatever its
// answer was.
export async function reportsToEstimate(
  db: Database,
  {
    now,
    sentAfter,
    renewedAfter,
    askedBefore,
    tries,
    limit,
  }: { now: Date; sentAfter: Date; renewedAfter: Date; askedBefore: Date; tries: number; limit: number },
): Promise<BackedReport[]> {
  const asked = sql`from report_estimate a where a.report_id = r.id`;
  const found = await rows<BackedRow>(
    db,
    sql`${BACKED}
      left join lateral (select g.asked_at, g.basis from report_estimate g where g.report_id = r.id
        order by g.id desc limit 1) e on true
      where r.sent_at > ${sentAfter} and (e.asked_at is null or e.asked_at <= ${askedBefore})
        and not exists (select 1 from report_doubt d where d.ticket_number = r.ticket_number
          and (d.erased_at is not null or d.state = 'released'))
        and (e.asked_at is null
          or ((select count(*) ${asked}) < ${tries} and not exists (select 1 ${asked} and a.percent is not null))
          or (r.sent_at > ${renewedAfter} and t.status not in ('closed', 'invalid') and (
            ${now} - e.asked_at >= greatest(interval '1 hour', e.asked_at - r.sent_at)
            or t.level_reasons <> e.basis
            or exists (select 1 from ticket_history n where n.ticket_number = r.ticket_number and n.event = 'followUp'
              and n.at > e.asked_at))))
      order by r.sent_at desc limit ${limit}`,
  );
  return found.map(backedOf);
}

// One answer, with what the report's level rested on when it was asked for.
export async function keepEstimate(
  db: Database,
  { reportId, levelReasons }: BackedReport,
  { estimate, shown }: EstimateAnswer,
  askedAt: Date,
): Promise<void> {
  await run(
    db,
    sql`insert into report_estimate (report_id, asked_at, model, guideline, percent, reason, shown, basis)
      values (${reportId}, ${askedAt}, ${estimate?.model}, ${estimate?.guideline}, ${estimate?.percent},
        ${estimate?.reason}, ${shown}, ${levelReasons})`,
  );
}

export type KeptEstimate = {
  readonly askedAt: Date;
  readonly percent: number;
  readonly reason: string | null;
  readonly shown: EstimateAnswer["shown"];
};

// The newest estimate of a report; null until the SI first gave one.
export async function estimateOf(db: Database, reportId: string): Promise<KeptEstimate | null> {
  const found = await row<{ asked_at: string } & Omit<KeptEstimate, "askedAt">>(
    db,
    sql`select asked_at, percent, reason, shown from report_estimate
      where report_id = ${reportId} and percent is not null order by id desc limit 1`,
  );
  return (
    found && { askedAt: new Date(found.asked_at), percent: found.percent, reason: found.reason, shown: found.shown }
  );
}
