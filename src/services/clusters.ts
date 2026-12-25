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
// Reports older than that hardly change, and there are more of them every day: all are joined once in this long.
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
    tickets: new Set(reports.map((report) => report.ticket_number)),
    clusterOf: clusterOfTicket(clustersOf(reports.map(clusterInput), links)),
  };
}

const NATIONAL: StaffScope = { level: "national" };

const recent = (bindings: ServiceBindings, scope: StaffScope) =>
  bindings.edge.keep(clustersKept(scope), CLUSTER_SECONDS, () =>
    joinedSince(bindings, new Date(bindings.clock.now() - CLUSTER_DAYS * DAY_MS), scope),
  );

// Each ticket's cluster among the recent reports of a region, or of all.
export const clusterMap = async (
  bindings: ServiceBindings,
  scope: StaffScope = NATIONAL,
): Promise<ReadonlyMap<string, Cluster>> => (await recent(bindings, scope)).clusterOf;

// Each ticket's event for the public, which looks back to the first report there is: one disaster is one event at any
// age, with the card it had from the start. One with a report from before the recent ones is taken from the join of
// all.
export async function eventMap(bindings: ServiceBindings): Promise<ReadonlyMap<string, Cluster>> {
  const [all, { tickets, clusterOf }] = await Promise.all([
    bindings.edge.keep("clusters of any age", EARLIER_SECONDS, () => joinedSince(bindings, new Date(0), NATIONAL)),
    recent(bindings, NATIONAL),
  ]);
  const earlier = [...new Set(all.clusterOf.values())].filter((one) =>
    one.tickets.some((ticket) => !tickets.has(ticket)),
  );
  return new Map([...clusterOf, ...clusterOfTicket(earlier)]);
}
