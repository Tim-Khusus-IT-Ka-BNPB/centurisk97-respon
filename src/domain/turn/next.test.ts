import { describe, expect, test } from "vitest";
import type { FieldState, FieldStates } from "../fieldState";
import { SELECTABLE_HAZARD_TYPES } from "../hazards";
import {
  type DraftContent,
  EMERGENCY_CONTENT,
  EMPTY_CONTENT,
  followUpContent,
  photoMax,
  type Question,
  questionFields,
} from "./content";
import { nextQuestion, stateFor } from "./next";
import { choiceOptions, isExclusiveOption } from "./options";

const tapped = (value: string): FieldState => ({ state: "value", value, origin: "tappedOption" });
const count = (value: number): FieldState => ({ state: "value", value, origin: "boxEntry" });
const none: FieldState = { state: "none", origin: "boxEntry" };
const unknown: FieldState = { state: "confirmedUnknown", origin: "tappedOption" };
const empty: FieldState = { state: "notYetKnown" };

const placed: FieldStates = {
  place: {
    state: "value",
    value: {
      villageCode: "11.08.01.2001",
      precision: "villageLevel",
      snapshotId: 1,
      villageName: "A",
      districtName: "B",
      regencyName: "C",
      provinceName: "D",
    },
    origin: "tappedOption",
  },
  neighbourhood: unknown,
};
const event: FieldStates = {
  ...placed,
  hazardType: tapped("flood"),
  hazardSubtype: tapped("riverOverflow"),
  chronology: { state: "value", value: { steps: [], otherText: {}, note: null, text: "" }, origin: "tappedOption" },
  eventTime: { state: "value", value: { kind: "olderThan30Days" }, origin: "tappedOption" },
};
// The photo step is done unless a test says otherwise, so a full draft reaches the summary.
const content = (states: FieldStates, extra: Partial<DraftContent> = {}): DraftContent => ({
  ...EMPTY_CONTENT,
  states,
  photosDone: "cannotSend",
  ...extra,
});
const next = (states: FieldStates, extra: Partial<DraftContent> = {}) => nextQuestion(content(states, extra));

// Every field the reporter of a flood is asked, settled, except the ones given.
function floodAllBut(...open: string[]): FieldStates {
  const states: Record<string, FieldState> = { ...event, victims: none, urgentNeeds: unknown };
  for (const id of open) delete states[id];
  return states;
}

describe("the same event", () => {
  const sameEvent = { districtName: "B", offers: [], answered: false, joined: null };
  test("once the place and its neighbourhood are known, a report nearby is offered before anything else", () => {
    expect(next(placed, { sameEvent })).toEqual({ kind: "sameEvent" });
    expect(next({ place: placed.place }, { sameEvent })).toEqual({ kind: "neighbourhood" });
    expect(next(placed, { sameEvent: { ...sameEvent, answered: true } })).toEqual({
      kind: "choice",
      fieldId: "hazardType",
    });
    expect(next(placed, { sameEvent: null })).toEqual({ kind: "choice", fieldId: "hazardType" });
    expect(stateFor({ kind: "sameEvent" }, "neighbourhood")).toBe("asking");
  });
});

describe("which quake was felt", () => {
  const quakes = { offers: [], answer: null };
  const earthquake = {
    ...placed,
    hazardType: { state: "value", value: "earthquake", origin: "tappedOption" },
  } as const;

  test("is asked once an earthquake is told, after the same event, until it is answered", () => {
    expect(next(earthquake, { quakes })).toEqual({ kind: "quakePick" });
    expect(next(placed, { quakes })).toEqual({ kind: "choice", fieldId: "hazardType" });
    const sameEvent = { districtName: "B", offers: [], answered: false, joined: null };
    expect(next(earthquake, { quakes, sameEvent })).toEqual({ kind: "sameEvent" });
    for (const answer of ["other", "unsure", 0] as const)
      expect(next(earthquake, { quakes: { offers: [], answer } })).toEqual({
        kind: "choice",
        fieldId: "hazardSubtype",
      });
    expect(next(earthquake, { quakes: null })).toEqual({ kind: "choice", fieldId: "hazardSubtype" });
    expect(next(earthquake)).toEqual({ kind: "choice", fieldId: "hazardSubtype" });
    expect(stateFor({ kind: "quakePick" }, "neighbourhood")).toBe("asking");
    expect(questionFields({ kind: "quakePick" })).toEqual([]);
  });
});

describe("the next question, picked by code from the field table", () => {
  test("place first, then RT and RW, then the hazard type and its subtype", () => {
    expect(next({})).toEqual({ kind: "place" });
    expect(next({ place: placed.place as FieldState })).toEqual({ kind: "neighbourhood" });
    expect(next(placed)).toEqual({ kind: "choice", fieldId: "hazardType" });
    expect(next({ ...placed, hazardType: tapped("flood") })).toEqual({ kind: "choice", fieldId: "hazardSubtype" });
  });

  test("the guided chronology asks only the core steps, skipping the rest, and ends with its review", () => {
    const states = { ...placed, hazardType: tapped("flood"), hazardSubtype: tapped("riverOverflow") };
    const answered = (length: number) => ({
      chronology: { steps: Array.from({ length }, () => ["x"]), otherText: {} },
    });
    expect(next(states)).toEqual({ kind: "chronologyStep", step: 1 });
    expect(next(states, answered(2))).toEqual({ kind: "chronologyStep", step: 2 });
    expect(next(states, answered(3))).toEqual({ kind: "chronologyStep", step: 5 });
    expect(next(states, answered(6))).toEqual({ kind: "chronologyReview" });
    const fire = { ...placed, hazardType: tapped("forestFire"), hazardSubtype: tapped("unknown") };
    expect(next(fire)).toEqual({ kind: "chronologyStep", step: 0 });
  });

  test("a story told is offered on one card before the steps, once", () => {
    const states = { ...placed, hazardType: tapped("flood"), hazardSubtype: tapped("riverOverflow") };
    const told = (checked: "offered" | "accepted" | "review") => ({
      storySteps: { picks: [{ optionIds: ["heavyRain"], quote: "hujan" }], checked },
    });
    expect(next(states, told("offered"))).toEqual({ kind: "chronologyCheck" });
    expect(next(states, told("review"))).toEqual({ kind: "chronologyStep", step: 1 });
    const one = { chronology: { steps: [["heavyRain"], ["slowRise"]], otherText: {} } };
    expect(next(states, { ...told("offered"), ...one })).toEqual({ kind: "chronologyStep", step: 2 });
  });

  test("after what happened only Korban and Kebutuhan are asked; BPBD's fields never", () => {
    expect(next(event)).toEqual({ kind: "choice", fieldId: "victims" });
    expect(next({ ...event, victims: none })).toEqual({ kind: "multiChoice", fieldId: "urgentNeeds" });
    expect(next({ ...event, victims: unknown })).toEqual({ kind: "multiChoice", fieldId: "urgentNeeds" });
    expect(next(floodAllBut())).toEqual({ kind: "summary" });
    expect(next(floodAllBut("eventTime"))).toEqual({ kind: "eventTime" });
  });

  test("a Ya asks who is trapped and who needs medical help, a drought only the second", () => {
    const yes = { ...event, victims: tapped("yes") };
    expect(next(yes)).toEqual({ kind: "choice", fieldId: "trapped" });
    expect(next({ ...yes, trapped: unknown })).toEqual({ kind: "choice", fieldId: "medicalHelp" });
    expect(next({ ...yes, trapped: unknown, medicalHelp: none })).toEqual({
      kind: "multiChoice",
      fieldId: "urgentNeeds",
    });
    expect(next({ ...yes, hazardType: tapped("drought"), hazardSubtype: tapped("unknown") })).toEqual({
      kind: "choice",
      fieldId: "medicalHelp",
    });
  });

  test("for every hazard type, what the story told the reporter's questions is never asked", () => {
    const told = (value: unknown): FieldState =>
      ({ state: "value", value, origin: "quote", quote: "dari cerita" }) as FieldState;
    const toldNone: FieldState = { state: "none", origin: "quote", quote: "dari cerita" };
    for (const hazard of SELECTABLE_HAZARD_TYPES) {
      const base: FieldStates = { ...event, hazardType: tapped(hazard), hazardSubtype: tapped("unknown") };
      // Each one alone, and all at once: the walk to the summary never meets them.
      const stories: FieldStates[] = [
        { victims: told("yes"), trapped: told("seen"), medicalHelp: told("both") },
        { victims: toldNone },
        { urgentNeeds: told({ optionIds: ["drinkingWater"], otherText: null }) },
        {
          victims: told("yes"),
          trapped: told("noneKnown"),
          medicalHelp: told("handled"),
          urgentNeeds: told({ optionIds: ["medicalCare"], otherText: null }),
        },
      ];
      for (const story of stories) {
        let states: FieldStates = { ...base, ...story };
        const asked: string[] = [];
        for (let step = 0; step < 10; step += 1) {
          const question = next(states);
          if (question.kind === "summary") break;
          const ids = questionFields(question);
          asked.push(...ids);
          states = { ...states, ...Object.fromEntries(ids.map((id) => [id, unknown])) };
        }
        for (const id of Object.keys(story)) expect(asked, `${hazard} asked ${id}`).not.toContain(id);
        // What the story did not tell is still asked.
        if (!("victims" in story)) expect(asked, hazard).toContain("victims");
        if (!("urgentNeeds" in story)) expect(asked, hazard).toContain("urgentNeeds");
      }
    }
  });

  test("nothing is asked twice: a field left empty stays so", () => {
    expect(next({ ...floodAllBut(), urgentNeeds: empty })).toEqual({ kind: "summary" });
    expect(next({ ...floodAllBut(), dead: empty, shelters: empty })).toEqual({ kind: "summary" });
  });

  test("a reopened group asks the reporter's fields and those their words filled, then returns to the summary", () => {
    const told = { ...floodAllBut(), dead: count(2), missing: empty, injured: count(1), injuredInpatient: count(1) };
    const edit = (groupId: "victims" | "houses" | "event", done: string[]) =>
      next(told, { overlay: { kind: "edit", groupId, done: done as never } });
    expect(edit("victims", [])).toEqual({ kind: "choice", fieldId: "victims" });
    expect(edit("victims", ["victims"])).toEqual({
      kind: "numberForm",
      groupId: "victims",
      fieldIds: ["dead", "missing", "injured"],
    });
    expect(edit("victims", ["victims", "dead", "missing", "injured", "injuredInpatient"])).toEqual({ kind: "summary" });
    expect(edit("houses", [])).toEqual({ kind: "summary" });
    expect(edit("event", ["hazardType", "hazardSubtype"])).toEqual({ kind: "chronologyStep", step: 1 });
    const opened = next(floodAllBut("urgentNeeds"), {
      overlay: { kind: "edit", groupId: "event", done: ["hazardType", "hazardSubtype", "chronology", "eventTime"] },
    });
    expect(opened).toEqual({ kind: "multiChoice", fieldId: "urgentNeeds" });
  });

  test("a figure's follow-up the words filled is asked alone, a text one by its kind", () => {
    const told = {
      ...floodAllBut(),
      injured: count(2),
      injuredInpatient: count(1),
      displacedPeople: count(30),
      shelters: { state: "value", value: "balai desa", origin: "quote", quote: "ke balai desa" },
    } as FieldStates;
    const edit = (groupId: "victims" | "displacement", done: string[]) =>
      next(told, { overlay: { kind: "edit", groupId, done: done as never } });
    expect(edit("victims", ["victims", "injured"])).toEqual({
      kind: "numberForm",
      groupId: "victims",
      fieldIds: ["injuredInpatient"],
    });
    expect(edit("displacement", ["displacedPeople"])).toEqual({ kind: "textQuestion", fieldId: "shelters" });
  });

  test("the cancel confirm stands over every question", () => {
    expect(next(event, { overlay: { kind: "cancelConfirm" } })).toEqual({ kind: "cancelConfirm" });
  });

  test("the legacy type with no guided steps goes straight to the review", () => {
    expect(next({ ...placed, hazardType: tapped("other"), hazardSubtype: tapped("otherEvent") })).toEqual({
      kind: "chronologyReview",
    });
  });
});

describe("a new draft's content", () => {
  test("holds nothing", () => {
    expect(EMPTY_CONTENT).toEqual({ states: {}, chronology: null, guesses: [], overlay: null, danger: null });
  });
});

describe("the stored state of a question", () => {
  test.each<[Question, string]>([
    [{ kind: "place" }, "place"],
    [{ kind: "placeConfirm" }, "place_confirm"],
    [{ kind: "photos" }, "photos"],
    [{ kind: "neighbourhood" }, "neighbourhood"],
    [{ kind: "chronologyStep", step: 0 }, "guided_chronology"],
    [{ kind: "chronologyCheck" }, "guided_chronology"],
    [{ kind: "chronologyReview" }, "guided_chronology"],
    [{ kind: "summary" }, "summary"],
    [{ kind: "eventTime" }, "asking"],
    [{ kind: "cancelConfirm" }, "neighbourhood"],
  ])("%o is %s", (question, state) => {
    expect(stateFor(question, "neighbourhood")).toBe(state);
  });
});

describe("what a question settles", () => {
  test.each<[Question, string[]]>([
    [{ kind: "place" }, ["place"]],
    [{ kind: "placeConfirm" }, ["place"]],
    [{ kind: "photos" }, []],
    [{ kind: "neighbourhood" }, ["neighbourhood"]],
    [{ kind: "eventTime" }, ["eventTime"]],
    [{ kind: "choice", fieldId: "waterDepth" }, ["waterDepth"]],
    [{ kind: "multiChoice", fieldId: "urgentNeeds" }, ["urgentNeeds"]],
    [{ kind: "textQuestion", fieldId: "shelters" }, ["shelters"]],
    [{ kind: "chronologyStep", step: 1 }, ["chronology"]],
    [{ kind: "chronologyCheck" }, ["chronology"]],
    [{ kind: "chronologyReview" }, ["chronology"]],
    [{ kind: "numberForm", groupId: "victims", fieldIds: ["dead", "missing"] }, ["dead", "missing"]],
    [{ kind: "summary" }, []],
    [{ kind: "cancelConfirm" }, []],
  ])("%o", (question, fields) => {
    expect(questionFields(question)).toEqual(fields);
  });
});

describe("choice answers offered", () => {
  test("hazard types are the 10 selectable ones; subtypes follow the type and end with unknown", () => {
    expect(choiceOptions("hazardType", {}).map((option) => option.id)).toHaveLength(10);
    expect(choiceOptions("hazardType", {}).map((option) => option.id)).not.toContain("other");
    expect(choiceOptions("hazardSubtype", { hazardType: tapped("tsunami") }).map((option) => option.id)).toEqual([
      "seismic",
      "nonSeismic",
      "unknown",
    ]);
    expect(choiceOptions("hazardSubtype", {}).map((option) => option.id)).toEqual(["otherEvent", "unknown"]);
  });

  test("a list without a Tidak tahu gets one; a list with one keeps it once", () => {
    const depth = choiceOptions("waterDepth", { hazardType: tapped("flood") }).map((option) => option.id);
    expect(depth).toEqual(["ankle", "knee", "waist", "chest", "overHead", "unknown"]);
    const roads = choiceOptions("roadPassable", {}).map((option) => option.id);
    expect(roads.filter((id) => id === "unknown")).toHaveLength(1);
    const needs = choiceOptions("urgentNeeds", { hazardType: tapped("drought") }).map((option) => option.id);
    expect(needs.at(-1)).toBe("unknown");
    expect(needs).toContain("waterTanks");
    expect(needs).not.toContain("rubberBoats");
  });

  test("only a none or an unknown is exclusive", () => {
    expect(isExclusiveOption({ id: "none", meaning: "none" })).toBe(true);
    expect(isExclusiveOption({ id: "unknown", meaning: "unknown" })).toBe(true);
    expect(isExclusiveOption({ id: "elderly" })).toBe(false);
  });
});

describe("the GPS reading and the photo step", () => {
  const reading = { village: placed.place as never, nearby: [], showNearby: false };
  test("a waiting reading is confirmed before RT and RW; the photo step comes before the summary", () => {
    expect(nextQuestion(content({}, { placeReading: reading }))).toEqual({ kind: "placeConfirm" });
    expect(next(floodAllBut(), { photosDone: null })).toEqual({ kind: "photos" });
    expect(next(floodAllBut(), { photosDone: "continued" })).toEqual({ kind: "summary" });
  });
});

describe("an emergency", () => {
  const place = placed.place as FieldState;
  const emergency = (victims: "yes" | null) => ({ emergency: { victims } });

  test("asks for its place, what happened, whether anyone is hurt, then photos, and nothing else", () => {
    expect(next({}, emergency(null))).toEqual({ kind: "place" });
    expect(next({ place }, emergency(null))).toEqual({ kind: "choice", fieldId: "hazardType" });
    const told = { place, hazardType: tapped("flood") };
    expect(next(told, emergency(null))).toEqual({ kind: "emergencyVictims" });
    // "Ada korban? Ya" asks who is trapped and who needs medical help (K98); "Tidak" goes on.
    expect(next(told, emergency("yes"))).toEqual({ kind: "choice", fieldId: "trapped" });
    expect(next({ ...told, trapped: unknown }, emergency("yes"))).toEqual({
      kind: "choice",
      fieldId: "medicalHelp",
    });
    const rescued = { ...told, trapped: unknown, medicalHelp: unknown };
    expect(next(rescued, { ...emergency("yes"), photosDone: null })).toEqual({ kind: "photos" });
    expect(next(rescued, emergency("yes"))).toEqual({ kind: "summary" });
    expect(next(told, { emergency: { victims: "no" as const }, photosDone: null })).toEqual({ kind: "photos" });
    // A drought has no one trapped to ask about.
    const drought = { place, hazardType: tapped("drought") };
    expect(next(drought, emergency("yes"))).toEqual({ kind: "choice", fieldId: "medicalHelp" });
  });

  test("reopened from the summary asks what happened again, once", () => {
    const told = { place, hazardType: tapped("flood"), trapped: unknown, medicalHelp: unknown };
    const edit = (done: ("hazardType" | "chronology")[]) => ({
      ...emergency("yes"),
      overlay: { kind: "edit" as const, groupId: "event" as const, done },
    });
    expect(next(told, edit([]))).toEqual({ kind: "choice", fieldId: "hazardType" });
    expect(next(told, edit(["chronology"]))).toEqual({ kind: "choice", fieldId: "hazardType" });
    expect(next(told, edit(["hazardType"]))).toEqual({ kind: "summary" });
    expect(next(told, { ...emergency("yes"), overlay: { kind: "cancelConfirm" } })).toEqual({
      kind: "cancelConfirm",
    });
  });

  test("its question about victims is asked in the asking state and settles no field", () => {
    expect(stateFor({ kind: "emergencyVictims" }, "place")).toBe("asking");
    expect(questionFields({ kind: "emergencyVictims" })).toEqual([]);
  });

  test("starts with nothing told and nothing said of victims", () => {
    expect(EMERGENCY_CONTENT).toEqual({ ...EMPTY_CONTENT, emergency: { victims: null } });
  });

  test("a draft that is not one is asked as before", () => {
    expect(next({ place }, { emergency: null })).toEqual({ kind: "neighbourhood" });
  });
});

describe("news for a sent report", () => {
  const base: FieldStates = { ...event, dead: count(1), injured: none };
  const followUp = (states: FieldStates = base, extra: Partial<DraftContent> = {}): DraftContent => ({
    ...followUpContent({ ticketNumber: "LA-251126-01", base, photosLeft: 4 }),
    states,
    ...extra,
  });
  const asks = (content: DraftContent) => nextQuestion(content);
  const edit = (groupId: "event" | "victims", done: ("chronology" | "dead")[] = []) =>
    ({ overlay: { kind: "edit", groupId, done } }) as const;

  test("starts on its review, with what the report holds and the photos it may add", () => {
    const content = followUpContent({ ticketNumber: "LA-251126-01", base, photosLeft: 4 });
    expect(content).toEqual({
      ...EMPTY_CONTENT,
      states: base,
      photosDone: "continued",
      followUp: { ticketNumber: "LA-251126-01", base, photosLeft: 4 },
    });
    expect(asks(content)).toEqual({ kind: "summary" });
    expect(photoMax(content)).toBe(4);
    expect(photoMax(EMPTY_CONTENT)).toBe(10);
  });

  test("asks the group picked: the reporter's fields, and BPBD's only where the report holds them", () => {
    expect(asks(followUp(base, edit("victims")))).toEqual({ kind: "choice", fieldId: "victims" });
    expect(asks(followUp(base, edit("victims", ["victims"] as never)))).toEqual({
      kind: "numberForm",
      groupId: "victims",
      fieldIds: ["dead", "injured"],
    });
  });

  test("what the report is about is not asked again: its event group asks the chronology alone", () => {
    expect(asks(followUp(base, edit("event")))).toEqual({ kind: "chronologyStep", step: 1 });
    expect(asks(followUp(base, edit("event", ["chronology"])))).toEqual({ kind: "summary" });
  });

  test("a report whose hazard was not known may be told it", () => {
    const tap: FieldStates = { ...placed, hazardType: empty, eventTime: event.eventTime };
    const content = {
      ...followUpContent({ ticketNumber: "LA-251126-01", base: tap, photosLeft: 4 }),
      ...edit("event"),
    };
    expect(asks(content)).toEqual({ kind: "choice", fieldId: "hazardType" });
  });

  test("a field of the reporter's the news opens is asked before the review; one of BPBD's is not", () => {
    expect(asks(followUp({ ...base, victims: tapped("yes") }))).toEqual({ kind: "choice", fieldId: "trapped" });
    expect(asks(followUp({ ...base, injured: count(3) }))).toEqual({ kind: "summary" });
  });

  test("photos reopened come before the review; a cancel is confirmed first", () => {
    expect(asks(followUp(base, { photosDone: null }))).toEqual({ kind: "photos" });
    expect(asks(followUp(base, { overlay: { kind: "cancelConfirm" } }))).toEqual({ kind: "cancelConfirm" });
  });
});
