import type { Card } from "../contract/card";
import { copy } from "../copy";
import { type ChronologyAnswers, chronologyText } from "../domain/chronology/sentence";
import type {
  ChronologyValue,
  EventTimeValue,
  FieldState,
  FieldStates,
  NeighbourhoodValue,
  OptionsValue,
  PlaceValue,
} from "../domain/fieldState";
import { applicableFields, chosenHazardType, reporterFields } from "../domain/fields/applicable";
import { type FieldDefinition, type FieldId, fieldById, GROUP_IDS } from "../domain/fields/catalogue";
import type { HazardTypeId } from "../domain/hazards";
import type { DraftContent } from "../domain/turn/content";
import { chronologyFromStory } from "../domain/turn/forms";
import { versionChanges } from "../domain/versions";
import { type VictimConflict, victimConflicts } from "../domain/victimConflicts";

type SummaryGroup = Extract<Card, { kind: "summary" }>["groups"][number];
type RowValue = NonNullable<SummaryGroup["rows"][number]["value"]>;

export const phraseOf = (key: string) => copy.text(key);

type ChronologyRow = Extract<RowValue, { kind: "chronology" }>;

export function chronologyRow(
  hazardType: HazardTypeId,
  answers: ChronologyAnswers,
  note: string | null,
): ChronologyRow {
  return {
    kind: "chronology",
    hazardType,
    steps: answers.steps.map((optionIds, index) => ({
      step: index + 1,
      optionIds: [...optionIds],
      otherText: answers.otherText[index] ?? null,
    })),
    note,
    text: chronologyText(hazardType, answers, note, phraseOf),
  };
}

function rowValue(
  field: FieldDefinition,
  state: Extract<FieldState, { state: "value" }>,
  hazardType: HazardTypeId | null,
): RowValue {
  const value = state.value;
  switch (field.kind) {
    case "place": {
      const place = value as PlaceValue;
      return {
        kind: "place",
        villageName: place.villageName,
        districtName: place.districtName,
        regencyName: place.regencyName,
        provinceName: place.provinceName,
        precision: place.precision,
        point: place.point ?? null,
      };
    }
    case "neighbourhood":
      return { kind: "neighbourhood", ...(value as NeighbourhoodValue) };
    case "hazardType":
      return { kind: "hazardType", hazardType: value as HazardTypeId };
    case "hazardSubtype":
      return { kind: "hazardSubtype", hazardType: hazardType as HazardTypeId, subtype: value as string };
    case "chronology": {
      const chronology = value as ChronologyValue;
      return { ...chronologyRow(hazardType as HazardTypeId, chronology, chronology.note), text: chronology.text };
    }
    case "eventTime":
      return { kind: "eventTime", time: value as EventTimeValue };
    case "count":
      return { kind: "count", count: value as number };
    case "text":
      return { kind: "text", text: value as string };
    case "choice":
      return { kind: "options", optionIds: [value as string], otherText: null };
    default: {
      const options = value as OptionsValue;
      return { kind: "options", optionIds: [...options.optionIds], otherText: options.otherText };
    }
  }
}

export type SummaryRow = SummaryGroup["rows"][number];

// An emergency is never asked for its chronology: the steps tapped before it became one, and the words told in its
// chat, are it, on its summary and in its report.
export function withToldStory(content: DraftContent): DraftContent {
  if (!content.emergency || content.states.chronology !== undefined) return content;
  const told = chronologyFromStory(content, phraseOf);
  const { text } = (told.states.chronology as { readonly value: ChronologyValue }).value;
  return text === "" ? content : told;
}

// One field as the summary tells it, or null when it was never reached.
export function summaryRow(states: FieldStates, field: FieldDefinition): SummaryRow | null {
  const state = states[field.id as FieldId];
  if (state === undefined) return null;
  return {
    fieldId: field.id,
    state: state.state,
    value: state.state === "value" ? rowValue(field, state, chosenHazardType(states)) : null,
    origin: "origin" in state ? state.origin : null,
  };
}

// The values that say something else in the later states, each as the summary tells it.
export const changeRows = (before: FieldStates, after: FieldStates) =>
  versionChanges(before, after).map(({ fieldId }) => ({
    fieldId,
    from: summaryRow(before, fieldById(fieldId)),
    to: summaryRow(after, fieldById(fieldId)),
  }));

// Every group with a field the reporter is asked, answered or not, and those the news itself told: what news for a sent
// report may change.
export function allGroups(states: FieldStates, news: FieldStates): SummaryGroup[] {
  const told = summaryGroups(states);
  const own = Object.keys(news).map((fieldId) => fieldById(fieldId as FieldId));
  const ids = new Set([...reporterFields(states), ...own].map((field) => field.group));
  return GROUP_IDS.flatMap((groupId) =>
    ids.has(groupId) ? (told.find((group) => group.groupId === groupId) ?? { groupId, rows: [] }) : [],
  );
}

// Every applicable field in table order, by group. A field never reached does not show.
export function summaryGroups(states: FieldStates): SummaryGroup[] {
  const groups: SummaryGroup[] = [];
  for (const field of applicableFields(states)) {
    const row = summaryRow(states, field);
    if (row === null) continue;
    let group = groups.at(-1);
    if (group?.groupId !== field.group) {
      group = { groupId: field.group, rows: [] };
      groups.push(group);
    }
    group.rows.push(row);
  }
  return groups;
}

// What speaks against "Tidak ada korban", each with the part of the report to put right. Badly hurt and ill
// together is told as badly hurt, the half that speaks against it.
export const conflictRows = (states: FieldStates, conflicts: readonly VictimConflict[] = victimConflicts(states)) =>
  conflicts.map((one) => {
    const field = fieldById(one.fieldId);
    if (one.fieldId === "chronology")
      return {
        groupId: field.group,
        copyKey: `chronology.${chosenHazardType(states)}.step${one.step}.option.${one.optionId}.label`,
        row: null,
      };
    const hurt: FieldState = { state: "value", value: "seriousInjuries", origin: "system" };
    const told = one.fieldId === "medicalHelp" ? { ...states, medicalHelp: hurt } : states;
    return { groupId: field.group, copyKey: null, row: summaryRow(told, field) };
  });
