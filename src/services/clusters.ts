import { type ClusterRow, recentLinks, recentReports } from "../adapters/postgres/publicFeed";
import { type Cluster, type ClusterInput, clusterOfTicket, clustersOf } from "../domain/clusters";
import type { StaffScope } from "../domain/deskRights";
import { eventInstantMs } from "../domain/eventTime";
import { DAY_MS } from "../domain/time";
import type { ServiceBindings } from "./bindings";
import { clustersKept } from "./kept";

// The desk's clusters are found among the reports of the last 30 days.
const CLUSTER_DAYS = 30;
// A region's clusters are worked out once in this long, however many open the feed, a desk or a report then.
const CLUSTER_SECONDS = 10;
// Among the reports this far back every event with one of those 30 days is whole: its reports tell of times at most 72
// hours apart, and each was sent within 30 days of its time, a few more for a draft left open.
const EVENT_DAYS = 70;
// The events before those hardly change, and there are more of them every day: all are joined once in this long.
const EARLIER_SECONDS = 3600;

export function clusterInput(row: ClusterRow): ClusterInput {
  return {
    ticketNumber: row.ticket_number,
    hazardType: row.hazard_type,
    // A place picked by name, or a row written by hand with none, is placed by its village alone.
    point: row.point,
    villageCode: row.village_code,
    regencyCode: row.regency_code,
    atMs: (row.event_time && eventInstantMs(row.event_time)) ?? Date.parse(row.sent_at),
    numberKey: row.number_key,
    placedPhoto: row.placed_photo === true,
    status: row.status,
  };
}

async function joinedSince({ db }: ServiceBindings, since: Date, scope: StaffScope) {
  const [reports, links] = await Promise.all([recentReports(db, since, scope), recentLinks(db, since)]);
  return {
    clusters: clustersOf(reports.map(clusterInput), links),
    sentMs: new Map(reports.map((report) => [report.ticket_number, Date.parse(report.sent_at)])),
  };
}

const daysAgo = ({ clock }: ServiceBindings, days: number) => new Date(clock.now() - days * DAY_MS);

const NATIONAL: StaffScope = { level: "national" };

// Each ticket's cluster among the recent reports of a region, or of all.
export const clusterMap = (
  bindings: ServiceBindings,
  scope: StaffScope = NATIONAL,
): Promise<ReadonlyMap<string, Cluster>> =>
  bindings.edge.keep(clustersKept(scope), CLUSTER_SECONDS, async () =>
    clusterOfTicket((await joinedSince(bindings, daysAgo(bindings, CLUSTER_DAYS), scope)).clusters),
  );

// Each ticket's event for the public, which looks back to the first report there is: one disaster is one event at any
// age, with the card it had from the start. One with a report of the last 30 days is as it is now, one before them as
// the join of all had it.
export async function eventMap(bindings: ServiceBindings): Promise<ReadonlyMap<string, Cluster>> {
  const lineMs = daysAgo(bindings, CLUSTER_DAYS).getTime();
  const [all, late] = await Promise.all([
    bindings.edge.keep("clusters of any age", EARLIER_SECONDS, () => joinedSince(bindings, new Date(0), NATIONAL)),
    bindings.edge.keep(`${clustersKept(NATIONAL)} whole`, CLUSTER_SECONDS, () =>
      joinedSince(bindings, daysAgo(bindings, EVENT_DAYS), NATIONAL),
    ),
  ]);
  const isLate = (one: Cluster, sentMs: ReadonlyMap<string, number>) =>
    one.tickets.some((ticket) => (sentMs.get(ticket) as number) >= lineMs);
  const earlier = all.clusters.filter((one) => !isLate(one, all.sentMs));
  // One whose reports of the last 30 days were put aside since the join of all is not left out by both.
  const placed = new Set(earlier.flatMap((one) => one.tickets));
  return clusterOfTicket([
    ...earlier,
    ...late.clusters.filter((one) => isLate(one, late.sentMs) || !one.tickets.some((ticket) => placed.has(ticket))),
  ]);
}
