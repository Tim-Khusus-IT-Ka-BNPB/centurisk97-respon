// Borders between regions laid out on a grid, one owner a cell: traced once each, made simpler, and joined again
// into the land of any of them. The nation's map and a regency's are both drawn from these.

export type Corner = readonly [x: number, y: number];
export type Border = {
  // The owners of the cells on its left and on its right, walking from its first corner to its last.
  readonly left: number;
  readonly right: number;
  readonly corners: readonly Corner[];
};

// A cell nobody owns, and every cell past the grid.
export const NOBODY = -1;

const STEPS: readonly Corner[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

// Each border runs from one corner where three or more regions meet to the next, or closes on itself round a region
// that lies inside another.
export function traceBorders(owners: Int32Array, width: number, height: number): Border[] {
  const owner = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? NOBODY : (owners[y * width + x] as number);
  // The owners left and right of the edge that leaves a corner this way: east, south, west, north (y grows south).
  const left = (x: number, y: number, way: number) => owner(way > 1 ? x - 1 : x, way % 3 === 0 ? y - 1 : y);
  const right = (x: number, y: number, way: number) => left(x, y, (way + 1) % 4);
  const isBorder = (x: number, y: number, way: number) => left(x, y, way) !== right(x, y, way);
  // An edge by the corner it goes east or south from, the same walked either way.
  const walked = new Uint8Array((width + 1) * (height + 1) * 2);
  const edge = (x: number, y: number, way: number) =>
    ((way === 3 ? y - 1 : y) * (width + 1) + (way === 2 ? x - 1 : x)) * 2 + (way % 2);

  const walk = (startX: number, startY: number, first: number): Border => {
    const corners: Corner[] = [[startX, startY]];
    let [x, y, way] = [startX, startY, first];
    for (;;) {
      walked[edge(x, y, way)] = 1;
      const [dx, dy] = STEPS[way] as Corner;
      [x, y] = [x + dx, y + dy];
      const back = (way + 2) % 4;
      const on = [0, 1, 2, 3].filter((one) => one !== back && isBorder(x, y, one));
      const ends = on.length !== 1 || (x === startX && y === startY);
      if (ends || on[0] !== way) corners.push([x, y]);
      if (ends) return { left: left(startX, startY, first), right: right(startX, startY, first), corners };
      way = on[0] as number;
    }
  };

  // Every corner and way a border leaves by, those where borders meet before those along one.
  type Start = readonly [x: number, y: number, way: number];
  const meets: Start[] = [];
  const passed: Start[] = [];
  for (let y = 0; y <= height; y += 1) {
    // The cells round a corner: a and b above it, c and d below.
    let a = NOBODY;
    let c = NOBODY;
    for (let x = 0; x <= width; x += 1) {
      const b = owner(x, y - 1);
      const d = owner(x, y);
      const starts = Number(b !== d) + Number(c !== d) + Number(a !== c) + Number(a !== b) > 2 ? meets : passed;
      if (b !== d) starts.push([x, y, 0]);
      if (c !== d) starts.push([x, y, 1]);
      if (a !== c) starts.push([x, y, 2]);
      if (a !== b) starts.push([x, y, 3]);
      a = b;
      c = d;
    }
  }
  const borders: Border[] = [];
  for (const [x, y, way] of [...meets, ...passed]) if (!walked[edge(x, y, way)]) borders.push(walk(x, y, way));
  return borders;
}

const same = ([ax, ay]: Corner, [bx, by]: Corner) => ax === bx && ay === by;

// Corners taken off a border one at a time, the smallest first, up to one that cuts off this many cells; its ends
// stay, so neighbours still meet. A corner that may not go is told by free.
export function simplified(
  border: Border,
  most: number,
  free: (a: Corner, b: Corner, c: Corner) => boolean = () => true,
): Border {
  const corners = [...border.corners];
  // A border that closes on itself keeps a triangle.
  const least = same(corners[0] as Corner, corners.at(-1) as Corner) ? 4 : 2;
  for (let cut = 1; cut <= most; cut *= 2)
    for (let index = 1; index < corners.length - 1; ) {
      const [a, b, c] = [corners[index - 1], corners[index], corners[index + 1]] as [Corner, Corner, Corner];
      const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
      if (area <= cut && corners.length > least && free(a, b, c)) corners.splice(index, 1);
      else index += 1;
    }
  return { ...border, corners };
}

// The borders where the land of these owners ends, joined into closed rings: neighbours inside leave no seam.
export function ringsOf(borders: readonly Border[], inside: (owner: number) => boolean): Corner[][] {
  const open = new Map<string, (readonly Corner[])[]>();
  for (const { left, right, corners } of borders) {
    if (inside(left) === inside(right)) continue;
    const piece = inside(right) ? corners : corners.toReversed();
    const start = String(piece[0]);
    open.set(start, [...(open.get(start) ?? []), piece]);
  }
  const rings: Corner[][] = [];
  for (const [start, pieces] of open)
    while (pieces.length > 0) {
      const ring: Corner[] = [];
      let at = start;
      do {
        // As many borders of the land leave a corner as come to it.
        const piece = open.get(at)?.pop() as readonly Corner[];
        ring.push(...piece.slice(1));
        at = String(piece.at(-1));
      } while (at !== start);
      rings.push(ring);
    }
  return rings;
}

// Lines as an SVG path, each told by its steps, which is the shortest way to write them.
export function pathOf(lines: readonly (readonly Corner[])[], closed: boolean): string {
  return lines
    .map((line) => {
      const steps = line
        .slice(1)
        .flatMap(([x, y], index) => [x - (line[index] as Corner)[0], y - (line[index] as Corner)[1]]);
      return `M${(line[0] as Corner).join(" ")}l${steps.join(" ")}${closed ? "z" : ""}`;
    })
    .join("")
    .replaceAll(" -", "-");
}
