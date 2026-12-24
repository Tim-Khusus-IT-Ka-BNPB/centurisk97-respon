type Point = { readonly x: number; readonly y: number };
type Sized = Point & { readonly size: number };

// Enough for a crowd to settle; a pair alone parts in one.
const ROUNDS = 8;

// How far to move each mark of a map, in pixels, so that those lying on one another part: each of two by half of what
// they lack, away from the other, and two at one place to the left and the right. None moves further than half its own
// width, so that each still covers the place it stands for; a crowd with no room left goes on overlapping there.
export function movesApart(marks: readonly Sized[]): readonly Point[] {
  const moved = marks.map(({ x, y }) => ({ x, y }));
  for (let round = 0; round < ROUNDS; round++) {
    for (const [index, one] of moved.entries())
      for (const [before, other] of moved.slice(0, index).entries()) {
        const far = Math.hypot(one.x - other.x, one.y - other.y);
        const lack = ((marks[index] as Sized).size + (marks[before] as Sized).size) / 2 - far;
        if (lack <= 0) continue;
        const [toX, toY] = far === 0 ? [1, 0] : [(one.x - other.x) / far, (one.y - other.y) / far];
        one.x += (toX * lack) / 2;
        one.y += (toY * lack) / 2;
        other.x -= (toX * lack) / 2;
        other.y -= (toY * lack) / 2;
      }
    for (const [index, { x, y, size }] of marks.entries()) {
      const one = moved[index] as { x: number; y: number };
      const far = Math.hypot(one.x - x, one.y - y);
      const share = far > size / 2 ? size / 2 / far : 1;
      one.x = x + (one.x - x) * share;
      one.y = y + (one.y - y) * share;
    }
  }
  return marks.map(({ x, y }, index) => {
    const one = moved[index] as Point;
    return { x: one.x - x, y: one.y - y };
  });
}

type Box = { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };

const NAME_GAP = 2;
const NAME_HEIGHT = 22;
const around = ({ x, y, size }: Sized): Box => ({
  left: x - size / 2,
  right: x + size / 2,
  top: y - size / 2,
  bottom: y + size / 2,
});
const meet = (one: Box, other: Box) =>
  one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom;

// On which side of its mark each name has room, clear of every mark, of the names before it and of the map's edges:
// null where it has none, or where there is no name (a width of 0).
export function namesBeside(
  marks: readonly Sized[],
  names: readonly number[],
  room: number,
): readonly ("right" | "left" | null)[] {
  const taken = marks.map(around);
  return marks.map((mark, index) => {
    const width = names[index] as number;
    if (width === 0) return null;
    const { left, right } = around(mark);
    const [top, bottom] = [mark.y - NAME_HEIGHT / 2, mark.y + NAME_HEIGHT / 2];
    const sides = [
      ["right", { left: right + NAME_GAP, right: right + NAME_GAP + width, top, bottom }],
      ["left", { left: left - NAME_GAP - width, right: left - NAME_GAP, top, bottom }],
    ] as const;
    const free = sides.find(([, box]) => box.left >= 0 && box.right <= room && !taken.some((one) => meet(box, one)));
    if (free === undefined) return null;
    taken.push(free[1]);
    return free[0];
  });
}
