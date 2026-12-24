// The nation's regencies as coarse shapes: every point of the map belongs to the regency of the village centre
// nearest to it, so a regency's fill covers its own dots and no other's. The shapes reach over the sea, unseen: they
// only ever show through the dots (app/components/organisms/NationMap.tsx).

import { type Border, type Corner, simplified, traceBorders } from "../../src/domain/borders.ts";

export type Dot = { readonly x: number; readonly y: number; readonly owner: number };

// How near a border may come to a dot, in cells, unless it was nearer before it was made simpler: a dot is drawn
// about three cells wide.
const CLEAR = 2;
// The largest corner cut off a border at once, in cells: past it nothing gets smaller.
const LARGEST_CUT = 200_000;

// For each cell of the grid the dot nearest to it (Felzenszwalb and Huttenlocher's distance transform: columns
// first, then rows).
function nearestDots(dots: readonly Dot[], width: number, height: number): Int32Array {
  const far = 1e9;
  const nearest = new Int32Array(width * height).fill(-1);
  const down = new Float32Array(width * height).fill(far);
  dots.forEach((dot, index) => {
    const cell = Math.floor(dot.y) * width + Math.floor(dot.x);
    nearest[cell] = index;
    down[cell] = 0;
  });
  for (let x = 0; x < width; x += 1) {
    for (const [first, step] of [
      [0, 1],
      [height - 1, -1],
    ] as const) {
      let from = -1;
      let at = -1;
      for (let y = first; y >= 0 && y < height; y += step) {
        const cell = y * width + x;
        if (down[cell] === 0) [from, at] = [y, nearest[cell] as number];
        else if (at >= 0 && Math.abs(y - from) < (down[cell] as number)) {
          down[cell] = Math.abs(y - from);
          nearest[cell] = at;
        }
      }
    }
  }
  const row = new Int32Array(width);
  const hull = new Int32Array(width);
  const starts = new Float64Array(width + 1);
  for (let y = 0; y < height; y += 1) {
    const base = y * width;
    const height2 = (x: number) => (down[base + x] as number) ** 2 + x * x;
    let last = -1;
    for (let x = 0; x < width; x += 1) {
      if (down[base + x] === far) continue;
      let start = Number.NEGATIVE_INFINITY;
      while (last >= 0) {
        const top = hull[last] as number;
        start = (height2(x) - height2(top)) / (2 * (x - top));
        if (start > (starts[last] as number)) break;
        last -= 1;
      }
      last += 1;
      hull[last] = x;
      starts[last] = last === 0 ? Number.NEGATIVE_INFINITY : start;
    }
    let part = 0;
    for (let x = 0; x < width; x += 1) {
      while (part < last && (starts[part + 1] as number) < x) part += 1;
      row[x] = nearest[base + (hull[part] as number)] as number;
    }
    nearest.set(row, base);
  }
  return nearest;
}

const cross = ([ax, ay]: Corner, [bx, by]: Corner, [cx, cy]: Corner) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

function distance([px, py]: Corner, [ax, ay]: Corner, [bx, by]: Corner): number {
  const [dx, dy] = [bx - ax, by - ay];
  const along = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + along * dx - px, ay + along * dy - py);
}

const BUCKET = 32;

// Every border between the regencies the dots belong to, as simple as it gets while no dot changes sides or is
// touched.
export function bordersOf(dots: readonly Dot[], width: number, height: number): Border[] {
  const buckets = new Map<number, Corner[]>();
  const bucket = (x: number, y: number) => Math.floor(y / BUCKET) * 10_000 + Math.floor(x / BUCKET);
  for (const { x, y } of dots) {
    const found = buckets.get(bucket(x, y));
    if (found) found.push([x, y]);
    else buckets.set(bucket(x, y), [[x, y]]);
  }
  const free = (a: Corner, b: Corner, c: Corner) => {
    const [left, right] = [Math.min(a[0], b[0], c[0]) - CLEAR, Math.max(a[0], b[0], c[0]) + CLEAR];
    const [top, bottom] = [Math.min(a[1], b[1], c[1]) - CLEAR, Math.max(a[1], b[1], c[1]) + CLEAR];
    for (let y = top; y < bottom + BUCKET; y += BUCKET)
      for (let x = left; x < right + BUCKET; x += BUCKET)
        for (const dot of buckets.get(bucket(x, y)) ?? []) {
          const [one, two, three] = [cross(a, b, dot), cross(b, c, dot), cross(c, a, dot)];
          if ((one >= 0 && two >= 0 && three >= 0) || (one <= 0 && two <= 0 && three <= 0)) return false;
          if (distance(dot, a, c) < Math.min(CLEAR, distance(dot, a, b), distance(dot, b, c))) return false;
        }
    return true;
  };
  const owners = nearestDots(dots, width, height).map((dot) => (dots[dot] as Dot).owner);
  return traceBorders(owners, width, height).map((border) => simplified(border, LARGEST_CUT, free));
}
