import type { Nation } from "../../../src/contract/outlook";
import { dateTimeText } from "../../../src/copy/time";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";

type NationCountsProps = { readonly nation: Nation; readonly className?: string };

// How many regencies stand at Awas and at Siaga in the nation's map, whose colours these are.
export function NationCounts({ nation, className }: NationCountsProps) {
  const t = useText();
  const levels = [
    { level: 3, count: nation.counts.awas, colour: "bg-map-awas" },
    { level: 2, count: nation.counts.siaga, colour: "bg-map-siaga" },
  ];
  return (
    <ul
      className={cn(
        "flex flex-wrap justify-between gap-x-2.5 gap-y-1 text-map-text sm:justify-start sm:gap-x-7",
        className,
      )}
    >
      {levels.map(({ level, count, colour }) => (
        <li key={level} className="flex items-baseline gap-2 text-meta sm:gap-2.5 sm:text-[0.9375rem]">
          <span aria-hidden="true" className={cn("size-[0.6875rem] shrink-0 rounded-full", colour)} />
          <b className="font-medium text-[2.125rem] text-white leading-[1.1] tracking-[-0.04em]">{count}</b>{" "}
          {t("map.regions", { level: `info.level.${level}` })}
        </li>
      ))}
    </ul>
  );
}

// The counts, and when the outlook was made.
export function NationLegend({ nation, className }: NationCountsProps) {
  const t = useText();
  return (
    <div className={cn("flex flex-col gap-1.5 text-map-text", className)}>
      <p className="text-balance text-meta">
        {t("info.outlook.madeAt", { time: dateTimeText(t, { utc: nation.madeAt, zone: "WIB" }) })}
      </p>
      <NationCounts nation={nation} />
    </div>
  );
}
