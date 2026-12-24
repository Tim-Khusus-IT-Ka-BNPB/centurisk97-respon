import type { OutlookView } from "../../src/contract/outlook";

// 0 Normal, 1 Waspada, 2 Siaga, 3 Awas: the outlook's own.
export type Level = OutlookView["days"][number]["threats"][number]["level"];

// MAGMA counts the same four from 1.
export const volcanoLevel = (level: 1 | 2 | 3 | 4) => (level - 1) as Level;

// The one place a level gets its colour, everywhere on the public pages. The word always shows; the colour
// only repeats it. The emergency red is never one of them.
export const LEVEL_FILL: Readonly<Record<Level, string>> = {
  0: "bg-sunken text-ink",
  1: "bg-waspada text-on-waspada",
  2: "bg-siaga text-on-siaga",
  3: "bg-awas text-on-awas",
};

export const LEVEL_EDGE: Readonly<Record<Level, string>> = {
  0: "border-t-line",
  1: "border-t-waspada",
  2: "border-t-siaga",
  3: "border-t-awas",
};
