import { type ClusterRow, recentLinks, recentReports } from "../adapters/postgres/publicFeed";
import { type Cluster, type ClusterInput, clusterOfTicket, clustersOf } from "../domain/clusters";
import type { StaffScope } from "../domain/deskRights";
import { eventInstantMs } from "../domain/eventTime";
import { DAY_MS } from "../domain/time";
import type { ServiceBindings } from "./bindings";
import { clustersKept } from "./kept";

// Clusters are found among the reports of the last 30 days.
export const CLUSTER_DAYS = 30;
// A region's clusters are worked out once in this long, however many open the feed, a desk or a report then.
const CLUSTER_SECONDS = 10;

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

// Each ticket's cluster among the recent reports of a region, or of all.
export function clusterMap(
  bindings: ServiceBindings,
  scope: StaffScope = { level: "national" },
): Promise<ReadonlyMap<string, Cluster>> {
  return bindings.edge.keep(clustersKept(scope), CLUSTER_SECONDS, async () => {
    const since = new Date(bindings.clock.now() - CLUSTER_DAYS * DAY_MS);
    const [reports, links] = await Promise.all([
      recentReports(bindings.db, since, scope),
      recentLinks(bindings.db, since),
    ]);
    return clusterOfTicket(clustersOf(reports.map(clusterInput), links));
  });
}
