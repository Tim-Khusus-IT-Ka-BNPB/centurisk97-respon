import { distinctQuakes, type Facts, feltAt, type Signal, wasFelt } from "./backing";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "./time";

// Which quake a report tells of. The reporter's own pick says it best; the rule finds it otherwise, tested on
// 149 real places (research_notes, t6b): 78% to 82% right and sure, about 1% sure and wrong.

// A told time may be this much early; a quake much later than told, or after the send, is another.
const EARLY_MS = 30 * MINUTE_MS;
const LATE_MS = 2 * HOUR_MS;
// Of several, one counts as sure when it was felt this much more, or is this much nearer the told time.
const FELT_MORE = 0.7;
const NEARER_MS = 20 * MINUTE_MS;
// The card offers the newest few felt there in the last day.
const OFFERED_WITHIN_MS = DAY_MS;
const OFFERED = 4;

export type Tie = { readonly quake: Signal; readonly sure: boolean };

type Felt = { readonly signal: Signal; readonly felt: number };

// The quakes felt at the report's place, each once, as our own list has it.
const feltThere = (quakes: readonly Signal[], facts: Pick<Facts, "point">): Felt[] =>
  distinctQuakes(
    quakes
      .filter((signal) => wasFelt(signal, facts))
      .map((signal) => ({ signal, felt: feltAt(signal, facts) as number })),
  );

// The quake a report tells of by the rule, and whether it is sure: only a told moment can be.
export function tieOf(facts: Facts, quakes: readonly Signal[]): Tie | null {
  const until = Math.min(facts.sentMs, facts.toMs + LATE_MS);
  const near = feltThere(quakes, facts).filter(
    ({ signal }) => signal.startsAtMs >= facts.fromMs - EARLY_MS && signal.startsAtMs <= until,
  );
  const off = (one: Felt) => Math.abs(one.signal.startsAtMs - facts.toMs);
  const least = Math.min(...near.map(off));
  const best = near.find((one) => off(one) === least);
  if (best === undefined) return null;
  const clear = near.every(
    // Stryker disable next-line EqualityOperator: two quakes felt exactly 0.7 apart are not writable in floats
    (one) => one === best || best.felt >= one.felt + FELT_MORE || off(one) > least + NEARER_MS,
  );
  return { quake: best.signal, sure: facts.fromMs === facts.toMs && clear };
}

// The quakes to pick from in the chat: felt there in the last day, the newest first.
export const quakesToPick = (quakes: readonly Signal[], facts: Pick<Facts, "point">, nowMs: number): Signal[] =>
  feltThere(quakes, facts)
    .map(({ signal }) => signal)
    .filter((quake) => quake.startsAtMs <= nowMs && quake.startsAtMs >= nowMs - OFFERED_WITHIN_MS)
    .sort((a, b) => b.startsAtMs - a.startsAtMs)
    .slice(0, OFFERED);
