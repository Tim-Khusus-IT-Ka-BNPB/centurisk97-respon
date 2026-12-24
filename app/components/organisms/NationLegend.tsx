import type { Nation } from "../../../src/contract/outlook";
import { dateTimeText } from "../../../src/copy/time";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";

type NationLegendProps = { readonly nation: Nation; readonly className?: string };

// On the narrowest map that has room for it, one count above the other and the time in two lines, or they would lie on
// Sangihe and Talaud.
const NARROW =
  "@min-[64rem]:@max-[80rem]:items-end @min-[64rem]:@max-[80rem]:[&_ul]:flex-col @min-[64rem]:@max-[80rem]:[&_ul]:items-end @min-[64rem]:@max-[80rem]:[&_p]:max-w-60 @min-[64rem]:@max-[80rem]:[&_p]:text-right";

// How many regencies stand at Awas and at Siaga in the nation's map, whose colours these are, and when the outlook
// was made.
export function NationLegend({ nation, className }: NationLegendProps) {
  const t = useText();
  const levels = [
    { level: 3, count: nation.counts.awas, colour: "bg-map-awas" },
    { level: 2, count: nation.counts.siaga, colour: "bg-map-siaga" },
  ];
  return (
    <div className={cn(NARROW, "flex flex-col gap-1.5 text-map-text", className)}>
      <p className="text-balance text-meta">
        {t("info.outlook.madeAt", { time: dateTimeText(t, { utc: nation.madeAt, zone: "WIB" }) })}
      </p>
      <ul className="flex flex-wrap justify-between gap-x-4 gap-y-1 sm:justify-start sm:gap-x-7">
        {levels.map(({ level, count, colour }) => (
          <li key={level} className="flex items-baseline gap-2 text-meta sm:gap-2.5 sm:text-[0.9375rem]">
            <span aria-hidden="true" className={cn("size-[0.6875rem] shrink-0 rounded-full", colour)} />
            <b className="font-medium text-[2.125rem] text-white leading-[1.1] tracking-[-0.04em]">{count}</b>{" "}
            {t("map.regions", { level: `info.level.${level}` })}
          </li>
        ))}
      </ul>
    </div>
  );
}
