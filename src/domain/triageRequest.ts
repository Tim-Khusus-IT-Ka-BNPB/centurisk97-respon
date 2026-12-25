import type { ChronologyValue, EventTimeValue, FieldStates, OptionsValue, PlaceValue } from "./fieldState";
import { applicableFields, chosenHazardType } from "./fields/applicable";
import type { FieldId } from "./fields/catalogue";

// The report as data-processor's AI reads it to judge it: what happened, where and when, the values, and the
// reporter's own words, masked and in Indonesian. Never a name, a number, a point or a photo.
export type TriageInput = {
  readonly hazard: string;
  readonly place: string;
  readonly eventTime: string;
  readonly values: Readonly<Record<string, number | string | readonly string[] | null>>;
  readonly words: readonly string[];
  readonly written: readonly string[];
};

// A reporter's lines in the chat: all of them, and of those the ones they wrote themselves. The labels of the
// buttons they tapped are lines too, and no words of theirs: the AI's reading takes the written ones alone.
export type Lines = { readonly words: readonly string[]; readonly written: readonly string[] };

const NOT_TOLD = "not told";
// As much of what was told as the AI is given to read: the first lines, up to this many characters in all.
const READ_MOST = 20_000;
const VALUE_KINDS = ["count", "choice", "multiChoice", "text"];

function eventTimeText(states: FieldStates): string {
  const state = states.eventTime;
  if (state?.state !== "value") return NOT_TOLD;
  const value = state.value as EventTimeValue;
  if (value.kind === "olderThan30Days") return "more than 30 days ago";
  return value.kind === "dateTime" ? `${value.localDate} ${value.localTime} ${value.zone}` : value.localDate;
}

// The report tells the event in its reporter's own words, not by taps alone.
export const tellsAStory = ({ chronology }: FieldStates): boolean =>
  chronology?.state === "value" && (chronology.value as ChronologyValue).note !== null;

function firstOf(lines: readonly string[]): readonly string[] {
  let read = 0;
  return lines.filter((line) => {
    read += line.length;
    return read <= READ_MOST;
  });
}

// What the model reads of a report being sent: the ids its fields hold, a none as null, and the
// place by name; never a name, a number or a point.
export function triageInput(states: FieldStates, { words, written }: Lines, sentAtMs: number): TriageInput {
  const place = states.place?.state === "value" ? (states.place.value as PlaceValue) : null;
  const subtype = states.hazardSubtype?.state === "value" ? `, ${String(states.hazardSubtype.value)}` : "";
  const values: Record<string, number | string | readonly string[] | null> = {};
  for (const field of applicableFields(states)) {
    const state = states[field.id as FieldId];
    if (!VALUE_KINDS.includes(field.kind) || state === undefined) continue;
    if (state.state === "none") values[field.id] = null;
    else if (state.state === "value")
      values[field.id] = typeof state.value === "object" ? (state.value as OptionsValue).optionIds : state.value;
  }
  return {
    hazard: `${chosenHazardType(states) ?? NOT_TOLD}${subtype}`,
    place:
      place === null
        ? NOT_TOLD
        : [place.villageName, place.districtName, place.regencyName, place.provinceName].join(", "),
    eventTime: `${eventTimeText(states)}; sent ${new Date(sentAtMs).toISOString()}`,
    values,
    words: firstOf(words),
    written: firstOf(written),
  };
}
