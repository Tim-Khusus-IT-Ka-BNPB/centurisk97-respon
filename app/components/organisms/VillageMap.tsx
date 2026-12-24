import { cn } from "../../lib/cn";

type VillageMapProps = {
  // "32.01.01.1001".
  readonly code: string;
  // Its size: the land fills whatever room it is given, the village in the middle.
  readonly className?: string;
};

// The land around one village on the navy: the borders between the villages, its district a shade lighter, and the
// village itself in BNPB's orange. The page says its name in words.
export function VillageMap({ code, className }: VillageMapProps) {
  const map = `/map/village.svg?code=${code}`;
  return (
    <svg aria-hidden="true" className={cn("block size-full fill-none", className)}>
      <use href={`${map}#land`} className="fill-map-land" />
      <use href={`${map}#district`} className="fill-map-near" />
      <use href={`${map}#lines`} className="stroke-[1.5px] stroke-map-edge" />
      {/* Its edge keeps a village of small islands in sight. */}
      <use href={`${map}#village`} className="fill-map-here stroke-[3px] stroke-map-here" />
    </svg>
  );
}
