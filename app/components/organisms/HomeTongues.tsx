import { Icon } from "@centurisk97/platform/kit";
import { type CSSProperties, useRef, useState } from "react";
import { LANGUAGES, type LanguageId } from "../../../src/copy/languages";
import { NATION } from "../../../src/domain/nationProjection";
import type { NotedFact } from "../../../src/domain/turn/acknowledge";
import { cn } from "../../lib/cn";
import { hazardIcon } from "../../lib/hazardIcons";
import { factText } from "../../lib/noted";
import { useText } from "../../lib/text";
import { NationMap } from "./NationMap";

type Spot = readonly [x: number, y: number];

// "Bahasa Batak Toba" as the picker names it, "Batak Toba" where all are languages.
const NAMES = new Map<LanguageId, string>(LANGUAGES.map(([id, name]) => [id, name.replace(/^Bahasa /, "")]));

// The regional ones: English has its own example, and is none of them.
const ALL_NAMES = [...NAMES]
  .flatMap(([id, name]) => (id === "id" || id === "en" ? [] : [name]))
  .sort()
  .join(", ");

// Words in four of the languages Sigap reads, each with what it notes of them, as the chat notes them. Each stands
// on the nation's sheet (src/domain/nationProjection.ts) at the end of a line from where it is spoken, on the whole
// map and on the part of it a phone shows; English is spoken past the edge of it, and has no line.
const EXAMPLES: readonly {
  readonly lang: LanguageId;
  readonly hazard: string;
  readonly facts: readonly NotedFact[];
  readonly spoken: Spot | null;
  readonly name: Spot;
  readonly near: Spot;
  // Shown while its language is picked, with no script (the class is whole, so Tailwind finds it).
  readonly shown: string;
}[] = [
  {
    lang: "jv",
    hazard: "flood",
    facts: [
      { field: "waterDepth", value: "knee" },
      { field: "housesFlooded", value: 20 },
    ],
    spoken: [805, 705],
    name: [836, 802],
    near: [840, 796],
    shown: "group-has-[#tongue-jv:checked]/tongues:visible",
  },
  {
    lang: "su",
    hazard: "landslide",
    facts: [
      { field: "housesHeavy", value: 3 },
      { field: "injured", value: 2 },
    ],
    spoken: [642, 690],
    name: [618, 802],
    near: [592, 796],
    shown: "group-has-[#tongue-su:checked]/tongues:visible",
  },
  {
    lang: "min",
    hazard: "flood",
    facts: [
      { field: "displacedPeople", value: 40 },
      { field: "shelters", value: "musajik" },
    ],
    spoken: [295, 368],
    name: [208, 500],
    near: [226, 545],
    shown: "group-has-[#tongue-min:checked]/tongues:visible",
  },
  {
    lang: "en",
    hazard: "buildingFire",
    facts: [
      { field: "housesHeavy", value: 6 },
      { field: "missing", value: 2 },
    ],
    spoken: null,
    name: [1880, 802],
    near: [226, 796],
    shown: "group-has-[#tongue-en:checked]/tongues:visible",
  },
];

type Side = "start" | "middle" | "end";
// The other languages: where each is spoken, the end of its line, and its name there, from its start, its middle or
// its end.
const SPOKEN: readonly (readonly [lang: LanguageId, spoken: Spot, line: Spot, name: Spot, side: Side])[] = [
  ["ace", [132, 72], [166, 46], [172, 38], "start"],
  ["btx", [190, 168], [234, 92], [240, 84], "start"],
  ["bts", [222, 177], [272, 138], [278, 130], "start"],
  ["bbc", [230, 205], [312, 182], [318, 176], "start"],
  ["btm", [247, 280], [350, 228], [356, 222], "start"],
  ["nia", [150, 284], [134, 318], [126, 338], "middle"],
  ["msa", [512, 286], [566, 312], [572, 316], "start"],
  ["ljp", [545, 574], [598, 580], [604, 582], "start"],
  ["mad", [954, 668], [994, 642], [1002, 634], "start"],
  ["ban", [1030, 752], [1020, 786], [1040, 806], "end"],
  ["sas", [1092, 762], [1106, 786], [1082, 806], "start"],
  ["bjn", [1022, 506], [1038, 546], [1044, 566], "middle"],
  ["nij", [952, 440], [884, 502], [842, 522], "middle"],
  ["sda", [1262, 478], [1198, 454], [1192, 452], "end"],
  ["bug", [1272, 540], [1198, 516], [1192, 514], "end"],
  ["mak", [1246, 592], [1226, 634], [1212, 654], "middle"],
  ["gor", [1428, 288], [1421, 252], [1418, 232], "middle"],
  ["abs", [1686, 514], [1692, 546], [1694, 566], "middle"],
  ["pmy", [2182, 432], [2193, 386], [2196, 366], "middle"],
];
const SIDE: Readonly<Record<Side, string>> = { start: "", middle: "-translate-x-1/2", end: "-translate-x-full" };

const share = ([x, y]: Spot) => [(x / NATION.width).toFixed(4), (y / NATION.height).toFixed(4)] as const;
const line = ([x, y]: Spot, [toX, toY]: Spot) => `M${x} ${y}L${toX} ${toY}`;

// The map's width (--w) and its left edge (--o) on the screen: a phone sees its western part, large enough to pick
// from, a wide screen all of it. Told in rem, so at large text the names leave the map before they touch.
const FRAME = cn(
  "[--w:262cqw] [--o:-9cqw] @min-[37.5rem]:[--w:172cqw] @min-[37.5rem]:[--o:-7cqw]",
  "@min-[68rem]:[--w:min(97cqw,100rem)] @min-[68rem]:[--o:calc((100cqw-var(--w))/2)]",
);

// Everything on the map is placed by its share of the sheet, so it needs no script and never moves.
const PLACED =
  "@min-[18rem]:absolute @min-[18rem]:top-[calc(var(--y)*var(--w)*18/47)] @min-[18rem]:left-[calc(var(--o)+var(--x)*var(--w))]";

function Pick({
  example,
  first,
  onPick,
}: {
  readonly example: (typeof EXAMPLES)[number];
  readonly first: boolean;
  // The one picked already is pressed too: its example may be out of sight.
  readonly onPick: () => void;
}) {
  const [nearX, nearY] = share(example.near);
  const [x, y] = share(example.name);
  return (
    <label
      className={cn(
        PLACED,
        "flex min-h-target-min cursor-pointer items-center rounded-full border-[1.5px] border-control bg-surface px-3.5 text-[1.0625rem] font-bold tracking-[-0.01em] text-ink transition-colors duration-150 hover:bg-selected has-checked:border-primary has-checked:bg-primary has-checked:text-on-primary forced-colors:has-checked:underline has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--focus) motion-reduce:transition-none sm:px-4.5 @min-[18rem]:-translate-1/2",
        "[--x:var(--near-x)] [--y:var(--near-y)] @min-[68rem]:[--x:var(--far-x)] @min-[68rem]:[--y:var(--far-y)]",
      )}
      // biome-ignore lint/style/noInlineStyles: where a language stands on the map comes from its place on the sheet
      style={{ "--near-x": nearX, "--near-y": nearY, "--far-x": x, "--far-y": y } as CSSProperties}
    >
      <input
        id={`tongue-${example.lang}`}
        type="radio"
        name="tongue"
        value={example.lang}
        defaultChecked={first}
        onClick={onPick}
        className="sr-only"
      />
      {NAMES.get(example.lang)}
    </label>
  );
}

// The country as a quiet map, each language named where it is spoken. Four can be picked to read an example in them.
function TongueMap({ onPick, onReach }: { readonly onPick: () => void; readonly onReach: (at: boolean) => void }) {
  const t = useText();
  return (
    <div className="@container mx-[calc(50%-50vw)]">
      <div className={cn("relative @min-[18rem]:pb-1", FRAME)}>
        <div className="overflow-x-clip">
          <div className="relative ms-(--o) w-(--w)">
            <NationMap ground="page" />
            <svg
              aria-hidden="true"
              viewBox={`0 0 ${NATION.width} ${NATION.height}`}
              className="absolute inset-0 hidden size-full fill-none stroke-ink/55 @min-[18rem]:block"
            >
              <path
                d={EXAMPLES.map((one) => (one.spoken ? line(one.spoken, one.near) : "")).join("")}
                className="[vector-effect:non-scaling-stroke] @min-[68rem]:hidden"
              />
              <path
                d={[
                  ...EXAMPLES.map((one) => (one.spoken ? line(one.spoken, one.name) : "")),
                  ...SPOKEN.map(([, spoken, end]) => line(spoken, end)),
                ].join("")}
                className="hidden [vector-effect:non-scaling-stroke] @min-[68rem]:block"
              />
            </svg>
          </div>
        </div>
        <ul className="hidden @min-[68rem]:block">
          {SPOKEN.map(([lang, , , name, side]) => {
            const [x, y] = share(name);
            return (
              <li
                key={lang}
                className={cn(PLACED, "-translate-y-1/2 leading-none font-semibold whitespace-nowrap", SIDE[side])}
                // biome-ignore lint/style/noInlineStyles: where a language stands on the map comes from its place on the sheet
                style={{ "--x": x, "--y": y } as CSSProperties}
              >
                {NAMES.get(lang)}
              </li>
            );
          })}
        </ul>
        <fieldset
          aria-label={t("app.language.label")}
          onFocus={() => onReach(true)}
          onBlur={() => onReach(false)}
          className="flex flex-wrap gap-2 px-4 pt-4 @min-[18rem]:block @min-[18rem]:p-0"
        >
          {EXAMPLES.map((example, index) => (
            <Pick key={example.lang} example={example} first={index === 0} onPick={onPick} />
          ))}
        </fieldset>
      </div>
    </div>
  );
}

// The words as they were told, large, and what Sigap noted of them, as the report's chat notes it.
function Example({ example }: { readonly example: (typeof EXAMPLES)[number] }) {
  const t = useText();
  return (
    <figure
      className={cn(
        "invisible flex flex-col gap-x-16 gap-y-5 [grid-area:1/1] lg:grid lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-end",
        example.shown,
      )}
    >
      <div className="flex flex-col gap-2">
        <p className="text-meta text-muted">
          {t("home.demo.label")}: {NAMES.get(example.lang)}
        </p>
        <blockquote
          lang={example.lang}
          className="text-[min(8vw,clamp(1.5rem,0.9rem+2.4vw,2.75rem))] leading-[1.16] font-medium tracking-[-0.032em] text-balance"
        >
          {t(`home.demo.said.${example.lang}`)}
        </blockquote>
      </div>
      <figcaption className="flex flex-col gap-2.5 text-meta text-muted">
        {t("home.tongues.noted")}
        <ul className="flex flex-wrap gap-2 text-ink">
          {[
            [hazardIcon(example.hazard), t(`hazard.${example.hazard}.label`)] as const,
            ...example.facts.map((fact) => ["check", factText(t, fact)] as const),
          ].map(([icon, fact]) => (
            <li
              key={fact}
              className="inline-flex items-center gap-1.5 rounded-md bg-surface py-1.5 ps-2 pe-3 text-[0.9375rem] font-semibold"
            >
              <Icon name={icon} className="size-4.5 shrink-0 text-primary" />
              {fact}
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}

// The languages a report may be told in. Radios pick the example, so it works before any script and without one; the
// examples share one cell, so nothing under them moves as they change.
export function HomeTongues() {
  const t = useText();
  const examples = useRef<HTMLDivElement>(null);
  // Read out as one is picked on the map; in another language of the page its words change too, which nobody asked for.
  const [picking, setPicking] = useState(false);
  const pick = () => {
    setPicking(true);
    // It comes up from under the screen, where the map had left it.
    examples.current?.scrollIntoView({ block: "nearest" });
  };
  return (
    <section
      aria-labelledby="tongues"
      className="group/tongues bleed flex flex-col gap-6 bg-shoal pt-14 pb-14 lg:gap-8 lg:pt-24 lg:pb-16"
    >
      <h2 id="tongues" className="text-display text-balance">
        {t("home.tongues.title")}
      </h2>
      <TongueMap onPick={pick} onReach={setPicking} />
      <div
        ref={examples}
        aria-live={picking ? "polite" : undefined}
        className="grid scroll-mb-4 grid-cols-[minmax(0,1fr)]"
      >
        {EXAMPLES.map((example) => (
          <Example key={example.lang} example={example} />
        ))}
      </div>
      {/* All of them in words, for as long as the map has no room to name them: its 68rem less the page's two edges. */}
      <div className="@container">
        <p className="max-w-[52ch] pt-2 text-card font-medium text-pretty @min-[65rem]:hidden">{ALL_NAMES}.</p>
      </div>
    </section>
  );
}
