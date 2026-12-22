import { distanceKm, type Point, reachDegrees } from "./geo";
import type { HazardTypeId } from "./hazards";
import type { TicketStatus } from "./stages";
import { HOUR_MS } from "./time";

// Reports close in place and time (upstream A9, D27 to D30). A cluster is reports of one hazard
// from at least two different numbers; their figures are never added up (D28), and it is never
// called verified.

type ClusterRule =
  | { readonly reach: "local"; readonly km: number; readonly hours: number }
  | { readonly reach: "regency"; readonly hours: number };

// Two reports of a local hazard in the same village join within this, even outside the hazard's own
// window; a cluster longer than the chain limit is cut at its widest gap (upstream LK-01, Q1, Q2,
// hypotheses until data says otherwise).
const VILLAGE_HOURS = 24;
const CHAIN_HOURS = 72;

// Drought and abrasion last for days and are not clustered until upstream Q18 is answered.
export const CLUSTER_RULES: Partial<Record<HazardTypeId, ClusterRule>> = {
  flood: { reach: "local", km: 3, hours: 6 },
  landslide: { reach: "local", km: 3, hours: 6 },
  buildingFire: { reach: "local", km: 3, hours: 6 },
  extremeWeather: { reach: "local", km: 5, hours: 6 },
  forestFire: { reach: "local", km: 5, hours: 12 },
  earthquake: { reach: "regency", hours: 12 },
  volcanicEruption: { reach: "regency", hours: 12 },
  tsunami: { reach: "regency", hours: 12 },
};

export type ClusterInput = {
  readonly ticketNumber: string;
  readonly hazardType: string;
  // The GPS point, or null for a place picked by name.
  readonly point: Point | null;
  readonly villageCode: string;
  readonly regencyCode: string;
  // The event time, or the send time when the event time is not known.
  readonly atMs: number;
  readonly numberKey: string;
  // A photo placed by device GPS or by its own data.
  readonly placedPhoto: boolean;
  readonly status: TicketStatus;
};

export type Cluster = {
  // Oldest first.
  readonly tickets: readonly string[];
  readonly hazardType: string;
  readonly reporters: number;
  // Three reporters or more, or placed photos from two of them.
  readonly strong: boolean;
  // Joined only by the same-village rule: without it its reports fall apart (the desk's "satu desa").
  readonly sameVillage: boolean;
};

// Groups by union-find: each index points toward its group's root.
function groups(size: number) {
  const parent = Array.from({ length: size }, (_, index) => index);
  const root = (index: number): number => {
    let at = index;
    while (parent[at] !== at) {
      // Stryker disable next-line all: equivalent: halving the path only keeps the next walk short
      parent[at] = parent[parent[at] as number] as number;
      at = parent[at] as number;
    }
    return at;
  };
  return { root, join: (i: number, j: number) => (parent[root(j)] = root(i)) };
}

type Groups = ReturnType<typeof groups>;

// Cells a little wider than a hazard's reach, so two reports in reach lie in the same or touching cells
// whatever the rounding.
const CELL_MARGIN = 1.01;
// Squares two thirds of a cell high and as many degrees wide: a degree of longitude is never longer than
// one of latitude, so any two points in one square are in reach of each other.
const SQUARE = 2 / 3;

// The reports of a cell in one square, oldest first, and the box around their points. Those within the
// window of the newest are one group already: each joined the one before it.
type Square = { readonly members: number[]; south: number; north: number; west: number; east: number };

// Joins each report to the earlier ones its rule reaches, taken oldest first: in a regency or a village
// only the latest before it, as reports each within the window of the next are one group anyway; by
// distance, one report in reach in each square of the touching cells, passing over a square already of its
// group or too far for any in it to reach. Every rule but the village one joins old too.
function joinNeighbours(counted: readonly ClusterInput[], all: Groups, old: Groups): void {
  const both = (i: number, j: number) => {
    all.join(i, j);
    old.join(i, j);
  };
  const at = (index: number) => (counted[index] as ClusterInput).atMs;
  // Stryker disable next-line ArrowFunction: equivalent: with no latitude every point sits in one column of cells, which only costs more checks
  const maxLat = counted.reduce((most, one) => (one.point ? Math.max(most, Math.abs(one.point.lat)) : most), 0);
  const latest = new Map<string, number>();
  // Each hazard's grid: a cell's number holds its squares. Cells that share a number, only for
  // points far outside the country, cost a few more checks and nothing else; a square's name is its two
  // numbers in full, so no two squares share one.
  const grids = new Map<string, Map<number, Map<string, Square>>>();
  // Stryker disable next-line ArrowFunction,ArithmeticOperator: equivalent: any numbering finds the same reports, cells sharing one only cost more checks
  const cell = (x: number, y: number) => y * 65_536 + x;
  for (const j of [...counted.keys()].sort((i, k) => at(i) - at(k))) {
    const b = counted[j] as ClusterInput;
    const rule = CLUSTER_RULES[b.hazardType as HazardTypeId];
    if (rule === undefined) continue;
    const window = rule.hours * HOUR_MS;
    const area = `${b.hazardType} ${rule.reach === "regency" ? b.regencyCode : b.villageCode}`;
    const before = latest.get(area);
    latest.set(area, j);
    if (before !== undefined) {
      const gap = at(j) - at(before);
      if (gap <= window) both(before, j);
      else if (rule.reach === "local" && gap <= VILLAGE_HOURS * HOUR_MS) all.join(before, j);
    }
    // Stryker disable next-line StringLiteral,ConditionalExpression: equivalent: a regency rule has no reach in km, so its grid joins nothing
    if (rule.reach === "regency" || b.point === null) continue;
    const { lat, lon } = b.point;
    const size = reachDegrees(rule.km * CELL_MARGIN, maxLat);
    const x = Math.floor(lon / size.lon);
    // Stryker disable next-line ArithmeticOperator: equivalent: rows that wide still hold every pair in reach, only more besides
    const y = Math.floor(lat / size.lat);
    const grid = grids.get(b.hazardType) ?? new Map<number, Map<string, Square>>();
    grids.set(b.hazardType, grid);
    for (const dx of [-1, 0, 1])
      for (const dy of [-1, 0, 1]) {
        // Stryker disable next-line ArithmeticOperator: equivalent: the cells on both sides are looked at either way
        for (const square of grid.get(cell(x + dx, y + dy))?.values() ?? []) {
          const newest = square.members.at(-1) as number;
          if (old.root(newest) === old.root(j)) continue;
          const across = Math.max(square.south - lat, lat - square.north, 0);
          const along = Math.max(square.west - lon, lon - square.east, 0);
          // Stryker disable next-line EqualityOperator: equivalent: a cell is wider than the reach, so a box just that far is out of it too
          if (Math.hypot((along * size.lat) / size.lon, across) > size.lat) continue;
          for (let k = square.members.length - 1; k >= 0 && at(j) - at(square.members[k] as number) <= window; k--) {
            const i = square.members[k] as number;
            if (distanceKm((counted[i] as ClusterInput).point as Point, b.point) <= rule.km) {
              both(i, j);
              break;
            }
          }
        }
      }
    const squares = grid.get(cell(x, y)) ?? new Map<string, Square>();
    grid.set(cell(x, y), squares);
    const name = `${Math.floor(lon / (size.lat * SQUARE))} ${Math.floor(lat / (size.lat * SQUARE))}`;
    const own = squares.get(name);
    if (own === undefined) squares.set(name, { members: [j], south: lat, north: lat, west: lon, east: lon });
    else {
      own.members.push(j);
      own.south = Math.min(own.south, lat);
      own.north = Math.max(own.north, lat);
      own.west = Math.min(own.west, lon);
      own.east = Math.max(own.east, lon);
    }
  }
}

// A group longer than the chain limit is cut at its widest gap in time (the first of equal ones), again
// until each part is short. Said without cutting again and again, which a group of thousands would make
// slow: a gap is cut when the run it is the widest gap of is longer than the limit. That run reaches back
// to the nearest gap as wide and on to the nearest gap wider; every run around it is longer still, so
// was cut first.
function cutChain(members: readonly ClusterInput[]): ClusterInput[][] {
  const sorted = [...members].sort((a, b) => a.atMs - b.atMs);
  const at = (index: number) => (sorted[index] as ClusterInput).atMs;
  const gap = (index: number) => at(index) - at(index - 1);
  // The first and last report of the run each gap is the widest gap of; gap i lies before report i.
  // Stryker disable next-line ArrowFunction: equivalent: the first report has no gap before it, so its own entry is never read
  const first = sorted.map(() => 0);
  const last = sorted.map(() => sorted.length - 1);
  const narrower: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    while (narrower.length > 0 && gap(narrower.at(-1) as number) < gap(i)) last[narrower.pop() as number] = i - 1;
    first[i] = narrower.at(-1) ?? 0;
    narrower.push(i);
  }
  const parts: ClusterInput[][] = [];
  let from = 0;
  for (let i = 1; i < sorted.length; i++)
    if (at(last[i] as number) - at(first[i] as number) > CHAIN_HOURS * HOUR_MS) {
      parts.push(sorted.slice(from, i));
      from = i;
    }
  return [...parts, sorted.slice(from)];
}

// How long after a report of a hazard another one may still be of its event: its cluster window, or
// 72 hours for a hazard with no cluster rule (upstream JENDELA_JENIS_JAM).
export const sameEventHours = (hazardType: string): number => CLUSTER_RULES[hazardType as HazardTypeId]?.hours ?? 72;

// A reporter's own "the same event" joins two reports whatever the rules say; a cluster still needs
// two numbers.
export function clustersOf(
  reports: readonly ClusterInput[],
  links: readonly (readonly [string, string])[],
): readonly Cluster[] {
  const counted = reports.filter((report) => report.status !== "invalid");
  // Every rule, and the old rules alone, to tell a group the village rule alone holds together.
  const all = groups(counted.length);
  const old = groups(counted.length);
  joinNeighbours(counted, all, old);
  const indexOf = new Map(counted.map((report, index) => [report.ticketNumber, index]));
  for (const [a, b] of links) {
    const i = indexOf.get(a);
    const j = indexOf.get(b);
    if (i !== undefined && j !== undefined) {
      all.join(i, j);
      old.join(i, j);
    }
  }
  const byRoot = new Map<number, ClusterInput[]>();
  counted.forEach((report, index) => {
    const root = all.root(index);
    const members = byRoot.get(root);
    if (members) members.push(report);
    else byRoot.set(root, [report]);
  });
  return [...byRoot.values()]
    .flatMap(cutChain)
    .filter((members) => new Set(members.map((member) => member.numberKey)).size >= 2)
    .sort((a, b) => (a[0] as ClusterInput).atMs - (b[0] as ClusterInput).atMs)
    .map((members) => {
      const reporters = new Set(members.map((member) => member.numberKey)).size;
      const photographers = new Set(members.filter((member) => member.placedPhoto).map((member) => member.numberKey))
        .size;
      const oldRoots = new Set(members.map((member) => old.root(indexOf.get(member.ticketNumber) as number)));
      return {
        tickets: members.map((member) => member.ticketNumber),
        hazardType: (members[0] as ClusterInput).hazardType,
        reporters,
        strong: reporters >= 3 || photographers >= 2,
        sameVillage: oldRoots.size > 1,
      };
    });
}

// Each ticket's cluster, for a ticket in one.
export function clusterOfTicket(clusters: readonly Cluster[]): ReadonlyMap<string, Cluster> {
  return new Map(clusters.flatMap((cluster) => cluster.tickets.map((ticket) => [ticket, cluster] as const)));
}
