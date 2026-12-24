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
