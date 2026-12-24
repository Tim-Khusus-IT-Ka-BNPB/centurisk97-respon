import { ICONS, type IconName } from "@centurisk97/platform/kit";
import { createElement, type ReactNode } from "react";
import type { HazardTypeId } from "../../src/domain/hazards";

// The hazards as signs, for a plate: the site's own line icons drawn solid and in one weight, open lines cut
// square. What stands in front has a gap around it painted in the plate's colour (--plate), so a sign follows its
// plate through every state. Each is drawn in its own box, about 48 units wide.
export type SignedHazard = Exclude<HazardTypeId, "other">;
type Sign = { readonly box: string; readonly art: ReactNode };
type Place = readonly [x: number, y: number, size: number];

const SOLID = "fill-current stroke-current";
const LINE = "fill-none stroke-current";
const GAP = "fill-(--plate) stroke-(--plate)";
const GAP_LINE = "fill-none stroke-(--plate)";
const BOX = "0 0 48 48";

// Some of an icon's strokes at a place, their weight in the icon's own 24 units.
function draw(
  icon: IconName,
  [x, y, size]: Place,
  weight: number,
  look: string,
  { strokes, round = false }: { readonly strokes?: readonly number[]; readonly round?: boolean } = {},
) {
  return (
    <g
      transform={`translate(${x} ${y}) scale(${size / 24})`}
      strokeWidth={weight}
      strokeLinecap={round ? "round" : undefined}
      strokeLinejoin={round ? "round" : undefined}
      className={look}
    >
      {ICONS[icon].map(([tag, shape], at) =>
        strokes === undefined || strokes.includes(at) ? createElement(tag, { key: at, ...shape }) : null,
      )}
    </g>
  );
}

const DOOR = [0];
const WALLS = [1];
const house = (place: Place) => draw("house", place, 2, SOLID, { strokes: WALLS });
const door = (place: Place) => draw("house", place, 2, GAP, { strokes: DOOR });
const mountain = (place: Place) => draw("mountain", place, 1.6, SOLID);

// A flame in front of what burns.
const flame = (place: Place) => (
  <>
    {draw("flame", place, 6.6, GAP, { round: true })}
    {draw("flame", place, 1.6, SOLID, { round: true })}
  </>
);

// The icon's half of a pine and its mirror, about the trunk at 13 of 24.
const PINE = [2, 3];
const pine = ([x, y, size]: Place) => (
  <>
    {draw("trees", [x, y, size], 2, SOLID, { strokes: PINE, round: true })}
    <g transform={`translate(${2 * x + (size * 26) / 24} 0) scale(-1 1)`}>
      {draw("trees", [x, y, size], 2, SOLID, { strokes: PINE, round: true })}
    </g>
  </>
);

// The sea from edge to edge, in front of what stands in it: the waves icon's two lines, run on.
const SWELL = "q2.5 2 5 0t5 0 5 0 5 0 5 0 5 0 5 0 5 0";
const sea = (top: number) => (
  <g transform={`translate(-13 ${top}) scale(${44 / 24})`}>
    <path d={`M2 5${SWELL}M2 12${SWELL}`} strokeWidth={5.5} className={GAP_LINE} />
    <path d={`M2 5${SWELL}M2 12${SWELL}`} strokeWidth={2.9} className={LINE} />
  </g>
);

const HOUSE_IN_WATER: Place = [5.5, -1, 37];
const HOUSE_BELOW: Place = [23, 18.5, 25.5];
const WARNING: Place = [4, -5, 40];

export const HAZARD_SIGNS: Readonly<Record<SignedHazard, Sign>> = {
  flood: {
    box: BOX,
    art: (
      <>
        {house(HOUSE_IN_WATER)}
        {door(HOUSE_IN_WATER)}
        {sea(21)}
      </>
    ),
  },
  landslide: {
    box: BOX,
    art: (
      <>
        {mountain([-2, 3, 42])}
        {draw("house", HOUSE_BELOW, 6, GAP, { strokes: WALLS })}
        {house(HOUSE_BELOW)}
        {door(HOUSE_BELOW)}
        {draw("circle", [29.5, 2, 8], 2, SOLID)}
        {draw("circle", [37.5, 9.5, 7], 2, SOLID)}
      </>
    ),
  },
  tidalWaveAbrasion: {
    box: BOX,
    art: (
      <>
        <g transform="rotate(90 24 14.5)">{draw("arrowLeft", [7.5, -2, 33], 4, LINE)}</g>
        {sea(21)}
      </>
    ),
  },
  extremeWeather: { box: BOX, art: draw("tornado", [-1, -1, 50], 3, LINE) },
  drought: { box: BOX, art: draw("sun", [-3, -3, 54], 2.8, SOLID) },
  forestFire: {
    box: BOX,
    art: (
      <>
        {pine([-5, 1, 44])}
        {flame([17, 12.5, 36])}
      </>
    ),
  },
  earthquake: {
    box: "4.8 1.5 44 44",
    art: (
      <>
        {house([1, 0, 46])}
        {/* The crack, its ends squared off so it runs out through the roof and the ground. */}
        <g transform="translate(24 23) scale(.62 1) rotate(90) translate(-24 -24)" strokeLinecap="square">
          {draw("activity", [0, 0, 48], 2.6, GAP_LINE)}
        </g>
      </>
    ),
  },
  tsunami: {
    box: "-1.5 -1.8 51 53",
    art: (
      <>
        {draw("triangleAlert", WARNING, 2, SOLID, { strokes: [0], round: true })}
        {draw("triangleAlert", WARNING, 2.5, GAP_LINE, { strokes: [1, 2], round: true })}
        {sea(24.4)}
      </>
    ),
  },
  volcanicEruption: {
    box: BOX,
    art: (
      <>
        {mountain([-1, 7, 45])}
        {flame([0, -2, 28])}
      </>
    ),
  },
  buildingFire: {
    box: "-.5 0 48 48",
    art: (
      <>
        {house([-4, 1, 44])}
        {flame([16.5, 12.5, 36])}
      </>
    ),
  },
};

// Whether a type has a sign: the legacy "other" of old reports has none.
export const hasSign = (id: string): id is SignedHazard => Object.hasOwn(HAZARD_SIGNS, id);
