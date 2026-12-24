type Point = { readonly x: number; readonly y: number };

// How far to move each mark of a map, in pixels, so that none lies on one before it: just enough to stand `space`
// away from it, on the side it is on already. Two at one place part to the right.
export function movesApart(marks: readonly Point[], space: (one: number, other: number) => number): readonly Point[] {
  const placed: Point[] = [];
  return marks.map((mark, index) => {
    let { x, y } = mark;
    for (const [before, other] of placed.entries()) {
      const far = Math.hypot(x - other.x, y - other.y);
      const need = space(index, before);
      if (far >= need) continue;
      const [toX, toY] = far === 0 ? [1, 0] : [(x - other.x) / far, (y - other.y) / far];
      x = other.x + toX * need;
      y = other.y + toY * need;
    }
    placed.push({ x, y });
    return { x: x - mark.x, y: y - mark.y };
  });
}

type Mark = Point & { readonly size: number };
type Box = { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };

const NAME_GAP = 2;
const NAME_HEIGHT = 22;
const around = ({ x, y, size }: Mark): Box => ({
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
  marks: readonly Mark[],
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
