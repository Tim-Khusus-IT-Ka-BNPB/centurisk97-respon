import { describe, expect, test } from "vitest";
import {
  boat,
  byCode,
  chat,
  child,
  count,
  dead,
  FINDINGS,
  FOUND,
  family,
  father,
  gone,
  hurt,
  lost,
  newsOf,
  OF_A_DANGER,
  OF_THE_MISSING,
  option,
  plea,
  rings,
  roof,
  start,
  summaryOf,
  type Told,
  trapped,
  yes,
} from "../../testing/danger";
import { draft, next, placed, story, tapped } from "../../testing/turn";
import type { Extraction } from "../extraction";
import type { FieldState, FieldStates } from "../fieldState";
import type { DraftContent } from "./content";
import type { TurnDraft } from "./engine";

const LATER = [
  ...new Set([
    ...OF_A_DANGER,
    ...OF_THE_MISSING,
    ...FOUND,
    ...FINDINGS.flatMap(([, lines]) => lines.map(([one]) => one)),
  ]),
];
const right = new Map(FINDINGS.flatMap(([, lines]) => lines).map(([words, read = {}]) => [words, read]));
// The SI at its worst: it takes the line for a correction, and reads that nobody is dead, missing, hurt or in danger.
const wrong = (words: string): Partial<Extraction> => ({
  correction: true,
  fields: {
    victims: option("noVictims", words),
    trapped: option("noneKnown", words),
    medicalHelp: option("handled", words),
    currentState: option("over", words),
    dead: count(0, words),
    missing: count(0, words),
    injured: count(0, words),
    injuredInpatient: count(0, words),
  },
});

describe("every way a report rings, and all that may be said after it", () => {
  const steps = (step: string): FieldState => ({
    state: "value",
    value: { steps: [[step]], otherText: {}, note: null, text: "" },
    origin: "tappedOption",
  });
  const slope = { hazardType: tapped("landslide"), currentState: tapped("growing") };
  // Told: with a right SI, by the words alone, or by a figure.
  const FIRST: readonly Told[] = [
    ...[roof, boat, plea, gone, lost, child, trapped, family, father, dead, hurt],
    ["belasan warga hanyut", yes("belasan warga hanyut")],
    ["istri sama anak saya hanyut", yes("istri sama anak saya hanyut")],
    ["suami saya hanyut, saya sama bayi di atas genteng", yes("suami saya hanyut")],
    ["ibu saya kejang kejang", { fields: { medicalHelp: option("suddenIllness", "ibu saya kejang kejang") } }],
    ["ada yang patah tulang", { fields: { medicalHelp: option("seriousInjuries", "ada yang patah tulang") } }],
    ["katanya ada yang terjebak", { fields: { trapped: option("heardOf", "ada yang terjebak") } }],
    [
      "tulung pak kulo teng nduwur gendheng banyune munggah terus",
      { ...yes("kulo teng nduwur gendheng"), indonesian: "Tolong pak saya di atas genteng airnya naik terus" },
    ],
    [
      "pak tulungan abdi di luhureun suhunan",
      { ...yes("abdi di luhureun suhunan"), indonesian: "Pak tolong saya di atas atap" },
    ],
    ...[
      "tolong jemput kami pak air makin tinggi",
      "tolong evakuasi kami",
      "tolong pak selamatkan kami",
      "kami 12 org di perahu mesin mati ombak gede bgt tolong",
      "nenek saya kejebak di loteng",
      "anak tetangga hanyut di kali",
      "bapak saya meninggal barusan",
      "4 orang meninggal pak kena longsor",
      "3 orang hilang di sungai",
      "5 orang luka berat",
      "ayah saya sesak nafas",
    ].map((words): Told => [words, byCode(words)]),
  ];
  // And tapped, on a card or in the guided steps.
  const TAPPED: readonly FieldStates[] = [
    { victims: tapped("yes"), trapped: tapped("seen") },
    { victims: tapped("yes"), medicalHelp: tapped("both") },
    { victims: tapped("yes"), missing: { state: "value", value: 2, origin: "boxEntry" } },
    slope,
    { chronology: steps("residentsTrapped") },
    { chronology: steps("stillMoving") },
  ];
  const empty = chat();
  // Each as it was begun in every place of the chat.
  const begun: readonly (readonly [string, readonly TurnDraft[]])[] = [
    ...FIRST.map(
      (first) =>
        [
          first[0],
          [
            start,
            // Before the kind is known.
            draft(placed),
            summaryOf(empty),
            newsOf(empty),
            draft(placed, {}, { emergency: { victims: null } }),
          ].map((from) => next(from, story(...first)).draft),
        ] as const,
    ),
    ...TAPPED.map(
      (states) =>
        [
          String(Object.keys(states)),
          [
            draft({ ...placed, hazardType: tapped("flood"), ...states }),
            summaryOf({ ...empty, states: { ...empty.states, ...states } }),
          ],
        ] as const,
    ),
  ];
  // An emergency rings by itself: what was told in it is to ring too.
  const ringsByWords = ({ emergency: _, ...content }: DraftContent) => rings(content);

  test("there are at least thirty of them, and each rings, wherever it is told", () => {
    expect(begun.length).toBeGreaterThanOrEqual(30);
    for (const [name, places] of begun)
      for (const [at, { content }] of places.entries()) expect(ringsByWords(content), `${name}, ${at}`).toBe(true);
  });

  test.each([
    ["an empty answer", LATER, () => ({})],
    ["a wrong answer", LATER, wrong],
    ["the words alone", LATER, byCode],
    ["a right answer", [...right.keys()], (words: string) => right.get(words) ?? {}],
  ] as readonly (readonly [string, readonly string[], (words: string) => Partial<Extraction>])[])(
    "with %s it still rings after one such line, and after two",
    (_, lines, read) => {
      const silent: string[] = [];
      let after: readonly TurnDraft[] = [];
      // Every line is said after every one of them; the places take turns, so that each meets each line too.
      for (const [turn, words] of lines.entries()) {
        const line = story(words, read(words));
        const say = (from: TurnDraft) => next(from, line).draft;
        const once = begun.map(([, places], at) => say(places[(at + turn) % places.length] as TurnDraft));
        for (const [name, drafts] of [
          ["one", once],
          ["two", after.map(say)],
        ] as const)
          for (const [at, { content }] of drafts.entries())
            if (!ringsByWords(content)) silent.push(`${begun[at]?.[0]} / ${words}, after ${name}`);
        after = once;
      }
      expect([silent.length, silent.slice(0, 9)]).toEqual([0, []]);
    },
    60_000,
  );
});
