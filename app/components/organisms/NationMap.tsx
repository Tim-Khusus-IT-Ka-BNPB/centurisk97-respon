import type { ReactNode } from "react";
import type { Nation } from "../../../src/contract/outlook";
import { NATION, OCEANS } from "../../../src/domain/nationProjection";
import { cn } from "../../lib/cn";
import { SiteLink } from "../../lib/siteLink";
import { useText } from "../../lib/text";

type Mark = Nation["marks"][number];

const percent = (part: number, whole: number) => `${((part / whole) * 100).toFixed(3)}%`;

type PlacedProps = {
  readonly at: { readonly x: number; readonly y: number };
  readonly className: string;
  readonly named?: boolean;
  readonly children?: ReactNode;
};

// A thing on the map, where it is on the nation's sheet.
export function Placed({ at, className, named, children }: PlacedProps) {
  return (
    <div
      data-named={named ? "" : undefined}
      className={cn("absolute", className)}
      // biome-ignore lint/style/noInlineStyles: where a mark stands on the map is worked out from the outlook
      style={{ left: percent(at.x, NATION.width), top: percent(at.y, NATION.height) }}
    >
      {children}
    </div>
  );
}

// What English adds to a level's name, "Awas (highest)": the counts beside the map say it, and on the map there is room
// for the name alone (wordsSize in src/domain/nationMap.ts).
const GLOSS = / \(.*\)$/;

// The regency, its level and its threats, in the page's own text size whatever the map's: the way to its three days.
// What is pressed is a little larger than the words, 44px tall, and they stand where they would without it.
function Words({ mark }: { readonly mark: Omit<Mark, "label"> }) {
  const t = useText();
  return (
    <p className="text-[0.84375rem] leading-[1.3]">
      <SiteLink
        href={`/info?regency=${mark.code}`}
        className="-m-1 inline-block p-1 text-map-text no-underline underline-offset-4 hover:underline"
      >
        <b className="block font-bold text-[0.9375rem] text-white tracking-[-0.01em]">{mark.name}</b>{" "}
        <b className={cn("font-bold", mark.level === 3 ? "text-map-awas-ink" : "text-map-siaga")}>
          {t(`info.level.${mark.level}`).replace(GLOSS, "")}
        </b>
        , {mark.threats.map((code) => t(`info.threat.${code}`)).join(", ")}
      </SiteLink>
    </p>
  );
}

const SPOT = "size-[13px] -translate-1/2 rounded-full border-[2.5px] border-white";

type NationMapProps = {
  // The outlook its dots are coloured by, and the regencies it names (app/lib/maps.server.ts); none leaves every dot
  // quiet, for a map that says something else or a forecast that cannot be read.
  readonly nation?: Nation | null;
  // The ground it lies on: the navy, or the page.
  readonly ground?: "sea" | "page";
  readonly className?: string;
  // Over the map, placed by its own classes, or below it.
  readonly children?: ReactNode;
};

// Indonesia as its villages, a dot each. Drawn by the server and complete with no script. Its dots are one
// picture used as a mask, and the colours lie under it: at 64rem wide it names up to three regencies on the map
// itself, below that one, at the foot of a line down from it (data-named, for a page that has no room for it). One with
// no room on the map stands so at any width. In a column it takes the height left to it, never more than its width asks.
export function NationMap({ nation = null, ground = "sea", className, children }: NationMapProps) {
  const t = useText();
  const marks = nation?.marks ?? [];
  const first = marks[0];
  const placed = marks.flatMap(({ label, ...mark }) => (label === null ? [] : [{ ...mark, label }]));
  const foot = first?.label === null ? "" : "@min-[64rem]:hidden";
  // Its words stand on the side of their line that has more room.
  const isLate = first !== undefined && first.x > NATION.width / 2;
  const aside = first && percent(isLate ? NATION.width - first.x : first.x, NATION.width);
  return (
    <div className={cn("@container relative", className)}>
      <div className="relative aspect-[47/18] max-h-[calc(100cqw*18/47)] min-h-12 flex-[1_1_0px] self-center">
        <div aria-hidden="true" className={cn("nation-dots", ground === "page" && "nation-dots-page")}>
          {nation === null ? null : (
            <img src={`/map/nation.svg?made=${encodeURIComponent(nation.version)}`} alt="" className="size-full" />
          )}
        </div>
        {nation === null ? null : (
          <svg
            aria-hidden="true"
            viewBox={`0 0 ${NATION.width} ${NATION.height}`}
            className="absolute inset-0 hidden size-full overflow-visible @min-[64rem]:block"
          >
            {OCEANS.map(({ id, line }) => (
              <g key={id}>
                <path id={`ocean-${id}`} d={`M${line[0]}C${line.slice(1).join(" ")}`} fill="none" />
                <text className="hidden fill-map-name text-[22px] tracking-[13px] @min-[76rem]:inline">
                  <textPath href={`#ocean-${id}`}>{t(`map.ocean.${id}`)}</textPath>
                </text>
              </g>
            ))}
            {placed.map(({ code, x, y, label }) => (
              <path
                key={code}
                d={`M${x} ${y}L${label.x} ${label.y}`}
                className="fill-none stroke-[1.25px] stroke-white [vector-effect:non-scaling-stroke]"
              />
            ))}
          </svg>
        )}
        {first === undefined ? null : (
          <div
            data-named
            className={cn("absolute bottom-0 border-white", isLate ? "border-r" : "border-l", foot)}
            // biome-ignore lint/style/noInlineStyles: from the same side as the words at its foot, or the two part by a pixel
            style={{ top: percent(first.y, NATION.height), [isLate ? "right" : "left"]: aside }}
          />
        )}
        {marks.map((mark) => (
          <Placed
            key={mark.code}
            at={mark}
            named={mark === first}
            className={cn(
              SPOT,
              mark.level === 3 ? "bg-map-awas" : "bg-map-siaga",
              mark !== first && "hidden @min-[64rem]:block",
            )}
          />
        ))}
        {placed.map((mark) => (
          <Placed
            key={mark.code}
            at={mark.label}
            className={cn(
              "hidden whitespace-nowrap @min-[64rem]:block",
              mark.label.up && "-translate-y-full",
              mark.label.side === "left" ? "-translate-x-full pr-1.5 text-right" : "pl-1.5",
            )}
          >
            <Words mark={mark} />
          </Placed>
        ))}
      </div>
      {first === undefined ? null : (
        <div
          data-named
          className={cn("border-white pt-3", foot, isLate ? "border-r pr-2.5 text-right" : "border-l pl-2.5")}
          // biome-ignore lint/style/noInlineStyles: the words stand at the foot of the line from their regency
          style={{ [isLate ? "marginRight" : "marginLeft"]: aside }}
        >
          <Words mark={first} />
        </div>
      )}
      {children}
    </div>
  );
}
