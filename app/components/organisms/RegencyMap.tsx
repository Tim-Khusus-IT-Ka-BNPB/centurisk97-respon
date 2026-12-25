import { cn } from "../../lib/cn";

const LEVEL = ["text-map-dot", "text-map-waspada", "text-map-siaga", "text-map-awas"] as const;

// Its picture's address (app/lib/maps.server.ts).
export const landOf = (code: string) => `/map/regency.svg?code=${code}`;

type RegencyMapProps = {
  // "32.01".
  readonly code: string;
  // Its width by its height, as the outlook tells it (mapRatio), so the page keeps its room.
  readonly ratio: number;
  readonly level: 0 | 1 | 2 | 3;
  readonly className?: string;
};

// A regency on the navy: its land with every village's border and a dot for each, its edge and dots in its level's
// colour. The page says the name and the level in words.
export function RegencyMap({ code, ratio, level, className }: RegencyMapProps) {
  const map = landOf(code);
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${Math.round(ratio * 1000)} 1000`}
      className={cn("block h-auto w-full overflow-visible fill-none", LEVEL[level], className)}
    >
      <use href={`${map}#land`} className="fill-map-land" />
      <use href={`${map}#lines`} className="stroke-1 stroke-map-edge" />
      <use href={`${map}#land`} className="stroke-[2.5px] stroke-current [stroke-linejoin:round]" />
      <use href={`${map}#dots`} className="stroke-[4px] stroke-current [stroke-linecap:round] sm:stroke-[6px]" />
    </svg>
  );
}
