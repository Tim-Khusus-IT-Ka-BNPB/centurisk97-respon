import { describe, expect, test } from "vitest";
import {
  CLUSTER_RULES,
  type Cluster,
  type ClusterInput,
  clusterOfTicket,
  clustersOf as joined,
  sameEventHours,
} from "./clusters";
import { distanceKm } from "./geo";
import { HOUR_MS } from "./time";

// By the rules alone, with no reporter saying two are one.
const clustersOf = (reports: readonly ClusterInput[], links: readonly (readonly [string, string])[] = []) =>
  joined(reports, links);

const T0 = Date.UTC(2026, 10, 25, 3);
const A = { lat: -6.2, lon: 106.9 };
// About 2.2, 4.4 and 5.5 km east of A.
const NEAR = { lat: -6.2, lon: 106.92 };
const MID = { lat: -6.2, lon: 106.94 };
const FAR = { lat: -6.2, lon: 106.95 };

let n = 0;
const report = (extra: Partial<ClusterInput> = {}): ClusterInput => {
  n += 1;
  return {
    ticketNumber: `LA-251126-${String(n).padStart(2, "0")}`,
    hazardType: "flood",
    point: A,
    villageCode: "31.75.06.1001",
    regencyCode: "31.75",
    atMs: T0,
    numberKey: `k${n}`,
    placedPhoto: false,
    status: "new",
    ...extra,
  };
};

// A point this many km east of A.
const east = (km: number) => ({
  lat: A.lat,
  lon: A.lon + km / ((6371 * Math.PI * Math.cos((A.lat * Math.PI) / 180)) / 180),
});

// A point so many km east and north of another near A.
const KM_LAT = (6371 * Math.PI) / 180;
const KM_LON = KM_LAT * Math.cos((A.lat * Math.PI) / 180);
const shifted = (from: { lat: number; lon: number }, eastKm: number, northKm: number) => ({
  lat: from.lat + northKm / KM_LAT,
  lon: from.lon + eastKm / KM_LON,
});

describe("each hazard's reach", () => {
  test.each([
    ["flood", 3, 6],
    ["landslide", 3, 6],
    ["buildingFire", 3, 6],
    ["extremeWeather", 5, 6],
    ["forestFire", 5, 12],
  ])("%s joins within %d km and %d hours, and no further", (hazardType, km, hours) => {
    const pair = (point: { lat: number; lon: number }, atMs = T0) => [
      report({ hazardType }),
      report({ hazardType, point, villageCode: "elsewhere", atMs }),
    ];
    expect(clustersOf(pair(east(km - 0.1), T0 + hours * HOUR_MS))).toHaveLength(1);
    expect(clustersOf(pair(east(km + 0.1)))).toEqual([]);
    expect(clustersOf(pair(east(0), T0 + hours * HOUR_MS + 1))).toEqual([]);
    // In one village a day apart, however far apart the points.
    const village = [report({ hazardType }), report({ hazardType, point: east(km + 0.1), atMs: T0 + 24 * HOUR_MS })];
    expect(clustersOf(village)).toMatchObject([{ sameVillage: true }]);
  });

  test.each([
    ["earthquake", 12],
    ["volcanicEruption", 12],
    ["tsunami", 12],
  ])("%s joins across its regency within %d hours", (hazardType, hours) => {
    const far = { hazardType, point: east(50), villageCode: "elsewhere" };
    expect(clustersOf([report({ hazardType }), report({ ...far, atMs: T0 + hours * HOUR_MS })])).toHaveLength(1);
    expect(clustersOf([report({ hazardType }), report({ ...far, atMs: T0 + hours * HOUR_MS + 1 })])).toEqual([]);
  });
});

describe("the edge of the reach", () => {
  // On the equator these points are exactly 3 and 5 km from the origin, as distanceKm computes it.
  test.each([
    ["flood", 0.026979648177561915],
    ["extremeWeather", 0.04496608029593653],
  ])("%s joins at exactly its distance", (hazardType, lat) => {
    const origin = { lat: 0, lon: 0 };
    const pair = [
      report({ hazardType, point: origin }),
      report({ hazardType, point: { lat, lon: 0 }, villageCode: "elsewhere" }),
    ];
    expect(clustersOf(pair)).toHaveLength(1);
  });
});

describe("clusters of reports", () => {
  test("two numbers within 3 km and 6 hours make one cluster, oldest first, figures never added", () => {
    const later = report({ point: NEAR, atMs: T0 + 6 * HOUR_MS });
    const first = report();
    expect(clustersOf([later, first])).toEqual([
      {
        tickets: [first.ticketNumber, later.ticketNumber],
        hazardType: "flood",
        reporters: 2,
        strong: false,
        sameVillage: false,
      },
    ]);
  });

  test("one number alone never makes a cluster, however many reports it sends", () => {
    expect(clustersOf([report({ numberKey: "same" }), report({ numberKey: "same" })])).toEqual([]);
  });

  test("past the distance, past the hours, another hazard or set aside: apart", () => {
    expect(clustersOf([report(), report({ point: FAR, villageCode: "31.75.06.1002" })])).toEqual([]);
    const far = { point: FAR, villageCode: "31.75.06.1002" };
    expect(clustersOf([report(), report({ ...far, atMs: T0 + 6 * HOUR_MS + 1 })])).toEqual([]);
    expect(clustersOf([report(), report({ ...far, atMs: T0 - 6 * HOUR_MS - 1 })])).toEqual([]);
    expect(clustersOf([report(), report({ hazardType: "landslide" })])).toEqual([]);
    expect(clustersOf([report(), report({ status: "invalid" })])).toEqual([]);
  });

  test("a place picked by name joins by its village; a point far off still joins its own village", () => {
    expect(clustersOf([report({ point: null }), report()])).toHaveLength(1);
    expect(clustersOf([report(), report({ point: null })])).toHaveLength(1);
    expect(clustersOf([report({ point: null }), report({ point: null, villageCode: "31.75.06.1002" })])).toEqual([]);
    expect(clustersOf([report({ point: FAR }), report()])).toHaveLength(1);
  });

  test("weather and forest fires reach 5 km, and a forest fire 12 hours", () => {
    expect(clustersOf([report(), report({ point: MID, villageCode: "x" })])).toEqual([]);
    expect(
      clustersOf([
        report({ hazardType: "extremeWeather" }),
        report({ hazardType: "extremeWeather", point: MID, villageCode: "x" }),
      ]),
    ).toHaveLength(1);
    expect(
      clustersOf([
        report({ hazardType: "forestFire" }),
        report({ hazardType: "forestFire", point: FAR, villageCode: "x" }),
      ]),
    ).toEqual([]);
    expect(
      clustersOf([report({ hazardType: "forestFire" }), report({ hazardType: "forestFire", atMs: T0 + 12 * HOUR_MS })]),
    ).toHaveLength(1);
    expect(
      clustersOf([
        report({ hazardType: "forestFire" }),
        report({ hazardType: "forestFire", villageCode: "x", atMs: T0 + 12 * HOUR_MS + 1 }),
      ]),
    ).toEqual([]);
  });

  test("an earthquake, an eruption and a tsunami join across a regency within 12 hours", () => {
    for (const hazardType of ["earthquake", "volcanicEruption", "tsunami"]) {
      const apart = { hazardType, point: FAR, villageCode: "x", atMs: T0 + 12 * HOUR_MS };
      expect(clustersOf([report({ hazardType }), report(apart)])).toHaveLength(1);
      expect(clustersOf([report({ hazardType }), report({ ...apart, regencyCode: "31.74" })])).toEqual([]);
    }
  });

  test("drought, abrasion and other are not clustered", () => {
    for (const hazardType of ["drought", "tidalWaveAbrasion", "other"])
      expect(clustersOf([report({ hazardType }), report({ hazardType })])).toEqual([]);
  });

  test("a chain joins: each near the next, the ends apart", () => {
    const chain = [
      report(),
      report({ point: NEAR, villageCode: "b", atMs: T0 + HOUR_MS }),
      report({ point: MID, villageCode: "c", atMs: T0 + 2 * HOUR_MS }),
    ];
    expect(clustersOf(chain)[0]?.tickets).toHaveLength(3);
    const reversed = clustersOf([...chain].reverse());
    expect(reversed[0]?.tickets).toEqual(chain.map((one) => one.ticketNumber));
  });

  test("strong: three numbers, or placed photos from two of them", () => {
    expect(clustersOf([report(), report(), report()])[0]?.strong).toBe(true);
    expect(clustersOf([report({ placedPhoto: true }), report({ placedPhoto: true })])[0]?.strong).toBe(true);
    const onePhotographer = [
      report({ placedPhoto: true, numberKey: "p" }),
      report({ placedPhoto: true, numberKey: "p" }),
      report(),
    ];
    expect(clustersOf(onePhotographer)[0]).toMatchObject({ reporters: 2, strong: false });
  });

  test("clusters come oldest first, and each ticket finds its own", () => {
    const late = [report({ atMs: T0 + 48 * HOUR_MS }), report({ atMs: T0 + 48 * HOUR_MS })];
    const early = [report({ hazardType: "landslide" }), report({ hazardType: "landslide" })];
    const clusters = clustersOf([...late, ...early, report({ point: null, villageCode: "alone" })]);
    expect(clusters.map((cluster) => cluster.hazardType)).toEqual(["landslide", "flood"]);
    const byTicket = clusterOfTicket(clusters);
    expect(byTicket.get(late[1]?.ticketNumber as string)).toBe(clusters[1]);
    expect(byTicket.size).toBe(4);
  });
});

describe("one village and the chain limit (LK-01)", () => {
  test("a local hazard in the same village joins within 24 hours, marked as joined by the village alone", () => {
    const later = report({ point: FAR, atMs: T0 + 24 * HOUR_MS });
    const joined = clustersOf([report(), later]);
    expect(joined).toHaveLength(1);
    expect(joined[0]?.sameVillage).toBe(true);
    expect(clustersOf([report(), report({ point: FAR, atMs: T0 + 24 * HOUR_MS + 1 })])).toEqual([]);
    // Within the hazard's own window the old rule holds it, so it is no village-only group.
    expect(clustersOf([report(), report({ point: FAR })])[0]?.sameVillage).toBe(false);
    // Another village, a regional hazard, or another hazard: no village rule.
    expect(clustersOf([report(), report({ point: FAR, villageCode: "x", atMs: T0 + 7 * HOUR_MS })])).toEqual([]);
    const quake = { hazardType: "earthquake", regencyCode: "31.74" };
    expect(clustersOf([report({ hazardType: "earthquake" }), report({ ...quake, atMs: T0 + 13 * HOUR_MS })])).toEqual(
      [],
    );
    expect(clustersOf([report(), report({ hazardType: "landslide", atMs: T0 + 7 * HOUR_MS })])).toEqual([]);
  });

  test("a group longer than 72 hours is cut at its widest gap, again until each part is short", () => {
    // A chain of same-village reports 20 hours apart, with one wider gap of 23 hours.
    const at = [0, 20, 40, 63, 83, 103].map((hours) => T0 + hours * HOUR_MS);
    const chain = at.map((atMs) => report({ point: FAR, atMs }));
    const cut = clustersOf(chain).map((cluster) => cluster.tickets);
    expect(cut).toEqual([chain.slice(0, 3), chain.slice(3)].map((part) => part.map((one) => one.ticketNumber)));
    // Exactly 72 hours stays one.
    const span = [0, 24, 48, 72].map((hours) => report({ point: FAR, atMs: T0 + hours * HOUR_MS }));
    expect(clustersOf(span)[0]?.tickets).toHaveLength(4);
    // Gaps alike: the first one is cut, and a report left alone is no cluster.
    const even = [0, 24, 48, 72, 96].map((hours) => report({ point: FAR, atMs: T0 + hours * HOUR_MS }));
    expect(clustersOf(even).map((cluster) => cluster.tickets)).toEqual([even.slice(1).map((one) => one.ticketNumber)]);
  });
});

describe("a reporter's own same event", () => {
  test("joins two reports the rules keep apart, but still needs two numbers", () => {
    const a = report({ hazardType: "drought" });
    const b = report({ hazardType: "drought", villageCode: "elsewhere", point: null });
    expect(clustersOf([a, b])).toEqual([]);
    expect(clustersOf([a, b], [[b.ticketNumber, a.ticketNumber]])[0]?.sameVillage).toBe(false);
    expect(clustersOf([a, b], [[b.ticketNumber, a.ticketNumber]])[0]?.tickets).toEqual([
      a.ticketNumber,
      b.ticketNumber,
    ]);
    const same = report({ hazardType: "drought", numberKey: a.numberKey });
    expect(clustersOf([a, same], [[same.ticketNumber, a.ticketNumber]])).toEqual([]);
    // A link to a report not read joins nothing, even two reports linked to the same one.
    expect(clustersOf([a, b], [[b.ticketNumber, "LA-unknown"]])).toEqual([]);
    expect(clustersOf([a, b], [["LA-unknown", a.ticketNumber]])).toEqual([]);
    expect(
      clustersOf(
        [a, b],
        [
          ["X", a.ticketNumber],
          ["X", b.ticketNumber],
        ],
      ),
    ).toEqual([]);
    expect(
      clustersOf(
        [a, b],
        [
          [a.ticketNumber, "X"],
          [b.ticketNumber, "X"],
        ],
      ),
    ).toEqual([]);
  });

  test("a hazard's window is its cluster window, or 72 hours", () => {
    expect([sameEventHours("flood"), sameEventHours("forestFire"), sameEventHours("drought")]).toEqual([6, 12, 72]);
  });
});

// The grouping as first written, every pair compared and each group cut by recursion: what clustersOf
// must still give, cluster for cluster, now that it only looks at near neighbours.
function pairwise(reports: readonly ClusterInput[], links: readonly (readonly [string, string])[]): readonly Cluster[] {
  type Rule = NonNullable<(typeof CLUSTER_RULES)[keyof typeof CLUSTER_RULES]>;
  const near = (a: ClusterInput, b: ClusterInput, rule: Rule) => {
    if (a.hazardType !== b.hazardType || Math.abs(a.atMs - b.atMs) > rule.hours * HOUR_MS) return false;
    if (rule.reach === "regency") return a.regencyCode === b.regencyCode;
    if (a.point && b.point && distanceKm(a.point, b.point) <= rule.km) return true;
    return a.villageCode === b.villageCode;
  };
  const sameVillage = (a: ClusterInput, b: ClusterInput, rule: Rule) =>
    rule.reach === "local" &&
    a.hazardType === b.hazardType &&
    a.villageCode === b.villageCode &&
    Math.abs(a.atMs - b.atMs) <= 24 * HOUR_MS;
  const groups = (size: number) => {
    const parent = Array.from({ length: size }, (_, index) => index);
    const root = (index: number): number => (parent[index] === index ? index : root(parent[index] as number));
    return { root, join: (i: number, j: number) => (parent[root(j)] = root(i)) };
  };
  const cutChain = (members: readonly ClusterInput[]): ClusterInput[][] => {
    const sorted = [...members].sort((a, b) => a.atMs - b.atMs);
    if ((sorted.at(-1) as ClusterInput).atMs - (sorted[0] as ClusterInput).atMs <= 72 * HOUR_MS) return [sorted];
    const gap = (i: number) => (sorted[i] as ClusterInput).atMs - (sorted[i - 1] as ClusterInput).atMs;
    let widest = 1;
    for (let i = 2; i < sorted.length; i++) if (gap(i) > gap(widest)) widest = i;
    return [...cutChain(sorted.slice(0, widest)), ...cutChain(sorted.slice(widest))];
  };
  const counted = reports.filter((report) => report.status !== "invalid");
  const all = groups(counted.length);
  const old = groups(counted.length);
  counted.forEach((a, i) => {
    for (let j = i + 1; j < counted.length; j++) {
      const b = counted[j] as ClusterInput;
      const rule = CLUSTER_RULES[a.hazardType as keyof typeof CLUSTER_RULES];
      if (rule === undefined) continue;
      if (near(a, b, rule)) {
        all.join(i, j);
        old.join(i, j);
      } else if (sameVillage(a, b, rule)) all.join(i, j);
    }
  });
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
    byRoot.set(all.root(index), [...(byRoot.get(all.root(index)) ?? []), report]);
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

// The same made-up reports on every run.
function seeded(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)] as T };
}

const HAZARDS = ["flood", "landslide", "extremeWeather", "forestFire", "earthquake", "tsunami", "drought", "other"];

// Reports crowded into a small area and a few days, so that most of them have neighbours, on whole
// minutes now and then so that times and gaps tie; at times far from the equator.
function crowd(seed: number, size: number): { reports: ClusterInput[]; links: [string, string][] } {
  const { next, pick } = seeded(seed);
  const centre = pick([A, { lat: 60.3, lon: 5.3 }, { lat: -89.9, lon: 0 }, { lat: 0, lon: 179.95 }]);
  const spreadDeg = pick([0.02, 0.1, 0.5]);
  const days = pick([1, 4, 12]);
  const reports = Array.from({ length: size }, (_, index) => {
    const atMs = T0 + next() * days * 24 * HOUR_MS;
    return {
      ticketNumber: `LA-${seed}-${String(index).padStart(4, "0")}`,
      hazardType: pick(HAZARDS),
      point:
        next() < 0.2
          ? null
          : { lat: centre.lat + (next() - 0.5) * spreadDeg, lon: centre.lon + (next() - 0.5) * spreadDeg },
      villageCode: pick(["v1", "v2", "v3", "v4", "v5", "v6"]),
      regencyCode: pick(["r1", "r2"]),
      atMs: next() < 0.3 ? Math.round(atMs / (60 * 60_000)) * 60 * 60_000 : atMs,
      numberKey: `k${Math.floor(next() * size * 0.7)}`,
      placedPhoto: next() < 0.2,
      status: next() < 0.05 ? ("invalid" as const) : ("new" as const),
    };
  });
  const links = Array.from(
    { length: Math.floor(size / 20) },
    () => [pick(reports).ticketNumber, next() < 0.9 ? pick(reports).ticketNumber : "LA-unknown"] as [string, string],
  );
  return { reports, links };
}

describe("near neighbours only", () => {
  test("give exactly the clusters every pair compared gives, on 300 made-up crowds", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { reports, links } = crowd(seed, 20 + (seed % 7) * 40);
      expect(joined(reports, links), `seed ${seed}`).toEqual(pairwise(reports, links));
    }
  });

  test("a pair just in reach across a cell line still joins, east-west far from the equator too", () => {
    // 2.997 km apart north-south, the first just south of the equator.
    const south = { lat: -1e-9, lon: 0 };
    const north = { lat: -1e-9 + 2.997 / ((6371 * Math.PI) / 180), lon: 0 };
    expect(clustersOf([report({ point: south }), report({ point: north, villageCode: "x" })])).toHaveLength(1);
    // At 60 degrees a degree of longitude is half as long: 2.9 km east-west is about 0.052 degrees.
    const west = { lat: 60, lon: -1e-9 };
    const eastward = { lat: 60, lon: -1e-9 + 2.9 / ((6371 * Math.PI * 0.5) / 180) };
    expect(clustersOf([report({ point: west }), report({ point: eastward, villageCode: "x" })])).toHaveLength(1);
    const southern = { lat: -60, lon: eastward.lon };
    expect(
      clustersOf([report({ point: { ...west, lat: -60 } }), report({ point: southern, villageCode: "x" })]),
    ).toHaveLength(1);
  });

  test("two crowds of one flood just out of each other's reach cost each report a few looks, not one at every other", () => {
    // Each point counts how often it is read, which is what grouping costs; all within one window.
    let reads = 0;
    const { next } = seeded(11);
    // Each crowd fills 2.5 km by 2.5 km and they are 3.2 km apart: each one group, never the two together.
    const crowd = (eastKm: number) =>
      Array.from({ length: 2_000 }, () => {
        const { lat, lon } = shifted(A, eastKm + next() * 2.5, next() * 2.5);
        return report({
          point: {
            get lat() {
              reads += 1;
              return lat;
            },
            lon,
          },
          villageCode: `v${n}`,
          atMs: T0 + next() * 6 * HOUR_MS,
        });
      });
    const west = crowd(0);
    const eastward = crowd(5.7);
    const clusters = clustersOf([...west, ...eastward]);
    expect(clusters.map((cluster) => cluster.reporters)).toEqual([2_000, 2_000]);
    expect(reads / 4_000).toBeLessThan(10);
  });

  test("a third report joins what it reaches, wherever the lines of the grid fall between the three", () => {
    // In each shape the third report reaches both before it, which are out of each other's reach; or the
    // first only, which the second is near. Each shape is laid at 400 places, hours apart.
    const shapes = [
      [2.6, 1.6, 1.3, 0.8],
      [1.6, 2.6, 0.8, 1.3],
      [1.5, 0, -2.9, 0],
      [-1.5, 0, 2.9, 0],
      [0, 1.5, 0, -2.9],
      [0, -1.5, 0, 2.9],
    ] as const;
    const { next } = seeded(5);
    const reports: ClusterInput[] = [];
    for (const [eastKm, northKm, thirdEast, thirdNorth] of shapes)
      for (let place = 0; place < 400; place++) {
        const first = shifted(A, next() * 10, next() * 10);
        const atMs = T0 + reports.length * 10 * HOUR_MS;
        reports.push(
          report({ point: first, villageCode: `a${reports.length}`, atMs }),
          report({ point: shifted(first, eastKm, northKm), villageCode: `b${reports.length}`, atMs: atMs + 60_000 }),
          report({
            point: shifted(first, thirdEast, thirdNorth),
            villageCode: `c${reports.length}`,
            atMs: atMs + 120_000,
          }),
        );
      }
    expect(clustersOf(reports).map((cluster) => cluster.tickets.length)).toEqual(
      Array.from({ length: reports.length / 3 }, () => 3),
    );
  });

  test("a group of twenty thousand reports a minute apart is cut one by one, without running out of stack", () => {
    const chain = Array.from({ length: 20_000 }, (_, index) =>
      report({ point: null, atMs: T0 + index * 60_000, numberKey: `n${index}` }),
    );
    const clusters = clustersOf(chain);
    // Only the last 72 hours stay together; every report cut off before them is alone.
    expect(clusters.map((cluster) => cluster.tickets)).toEqual([
      chain.slice(20_000 - 72 * 60 - 1).map((one) => one.ticketNumber),
    ]);
  });
});
