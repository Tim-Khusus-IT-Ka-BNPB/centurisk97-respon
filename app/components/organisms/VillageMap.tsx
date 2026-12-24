import { useState } from "react";

type VillageMapProps = {
  // The draft and its revision. Draw it with its village as the key: its picture is named by the revision the village
  // was first shown at, so another village is another picture and no turn but that asks for one.
  readonly draftId: string;
  readonly revision: number;
};

// The land around the village of a draft on the navy, filling whatever room it is given: the borders between the villages,
// its district a shade lighter, and in the middle the village itself in BNPB's orange. The page says its name in words.
export function VillageMap({ draftId, revision }: VillageMapProps) {
  const [at] = useState(revision);
  const map = `/report/${draftId}/land?at=${at}`;
  return (
    <svg aria-hidden="true" className="block size-full fill-none">
      <use href={`${map}#land`} className="fill-map-land" />
      <use href={`${map}#district`} className="fill-map-near" />
      <use href={`${map}#lines`} className="stroke-[1.5px] stroke-map-edge" />
      {/* Its edge keeps a village of small islands in sight. */}
      <use href={`${map}#village`} className="fill-map-here stroke-[3px] stroke-map-here" />
    </svg>
  );
}
