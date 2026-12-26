import { describe, expect, test } from "vitest";
import { copy } from "../copy";
import type { EventTimeValue, FieldState } from "../domain/fieldState";
import { FIELDS } from "../domain/fields/catalogue";
import { EMPTY_CONTENT } from "../domain/turn/content";
import { type CardContext, cardFor } from "./cards";

const context: CardContext = {
  cardId: "c-1",
  nowMs: Date.parse("2026-11-24T03:00:00.000Z"),
  zone: "WIB",
  reporter: { name: "Uji Satu", role: "citizen" },
  completePercent: 0,
  asked: {},
  photos: [],
  videos: 0,
};

describe("the time card", () => {
  test("a drought told to have gone on for months marks that it began more than 30 days ago, and nothing else does", () => {
    const flagged = (value: string, told?: readonly string[]) => {
      const states = { hazardType: { state: "value", value, origin: "tappedOption" } } as const;
      const card = cardFor({ kind: "eventTime" }, { ...EMPTY_CONTENT, states, ...(told && { told }) }, context);
      return card.kind === "timeCard" && card.options.filter((option) => option.guess).map((option) => option.id);
    };
    const words = ["sumur kering", "udah 3 bulan lebih ga ujan"];
    expect(flagged("drought", words)).toEqual(["olderThan30Days"]);
    expect(flagged("drought", ["sumur kering"])).toEqual([]);
    expect(flagged("drought")).toEqual([]);
    expect(flagged("flood", words)).toEqual([]);
  });
});

describe("the same event as a report nearby", () => {
  test("says that its time is taken only where the reporter told none and it has one", () => {
    const told = { kind: "dateTime", localDate: "2026-11-24", localTime: "09:00", zone: "WIB" } as const;
    const noteOf = (eventTime?: FieldState, theirs: EventTimeValue | null = told) => {
      const offer = { ticketNumber: "LA-231126-01", hazardType: "flood", hazardSubtype: null } as const;
      const offers = [{ ...offer, eventTime: theirs, sinceMs: context.nowMs, reporters: 1 }];
      const sameEvent = { districtName: "Tebet", offers, answered: false, joined: null };
      const states = eventTime ? { eventTime } : {};
      const card = cardFor({ kind: "sameEvent" }, { ...EMPTY_CONTENT, states, sameEvent }, context);
      return card.kind === "choice" && card.options[0]?.noteKey;
    };
    const quote = "banjir masuk rumah tadi jam 9 pagi";
    expect(noteOf({ state: "value", value: told, origin: "quote", quote })).toBeNull();
    expect(noteOf()).toBe("card.sameEvent.yesNote");
    expect(noteOf({ state: "confirmedUnknown", origin: "tappedOption" })).toBe("card.sameEvent.yesNote");
    expect(noteOf(undefined, null)).toBeNull();
  });
});

describe("the RT and RW card", () => {
  const boxes = (...told: string[]) => {
    const card = cardFor({ kind: "neighbourhood" }, { ...EMPTY_CONTENT, told }, context);
    return card.kind === "neighbourhood" && card.fields.map(({ value, state }) => [value, state]);
  };
  const empty = [
    [null, "notAsked"],
    [null, "notAsked"],
  ];

  test.each([
    ["kebakaran di gang melati rt 04 rw 07, 9 rumah ludes", "04", "07"],
    ["banjir di RT.4/RW.7", "4", "7"],
    ["rw 7 rt 4 kebanjiran", "4", "7"],
    ["longsor di jl mawar no 12 rt004/rw007", "004", "007"],
    ["3 rt kena, rumah saya rt 04", "04", null],
    ["di rt 04 ada 5 rumah roboh", "04", null],
  ])("holds what the words told, to confirm: %s", (words, rt, rw) => {
    expect(boxes("tolong", words, `iya pak, ${words}`)).toEqual([
      [rt, "notAsked"],
      [rw, "notAsked"],
    ]);
  });

  test.each([
    "rumah warga ludes",
    "rw 07 kebanjiran",
    "rt 04 dan rt 05 kebanjiran",
    "rt 04 rw 07 sama rw 08",
    "rt 04 dan 05 rw 07",
    "rt 04, 05 rw 07",
    "rt 4-6",
    "rt 04/07",
    "rt/rw 04/07",
    "3 rt 9 rumah kebanjiran",
    "5 rt 2 rw terendam",
    "rt 0412",
    "alert 5, art 3",
  ])("stays empty where they name none, more than one, or can be read two ways: %s", (words) => {
    expect(boxes(words)).toEqual(empty);
  });

  test("each message is read by itself: an hour at the end of one counts nothing of the next", () => {
    expect(boxes("banjir jam 7", "rt 4 rw 7")).toEqual([
      ["4", "notAsked"],
      ["7", "notAsked"],
    ]);
  });

  test("stays empty with nothing told, and reads a long line at once", () => {
    const untold = cardFor({ kind: "neighbourhood" }, EMPTY_CONTENT, context);
    expect(untold.kind === "neighbourhood" && untold.fields.map(({ value }) => value)).toEqual([null, null]);
    const started = performance.now();
    for (const piece of ["1", " ", "1 ", "rt ", "rt.", "rt 1 ", "rt 1 dan "]) boxes(piece.repeat(20_000));
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("choice cards", () => {
  test("hazard types guessed from the reporter's words come first and are flagged as guesses", () => {
    const card = cardFor(
      { kind: "choice", fieldId: "hazardType" },
      { ...EMPTY_CONTENT, guesses: ["drought", "flood"] },
      context,
    );
    if (card.kind !== "choice") throw new Error("not a choice card");
    expect(card.options.slice(0, 3).map((option) => [option.id, option.guess])).toEqual([
      ["drought", true],
      ["flood", true],
      ["landslide", false],
    ]);
    expect(card.options.filter((option) => option.guess)).toHaveLength(2);
  });

  test("one type guessed is asked about first; two, none, an emergency or a change from the summary show the list", () => {
    const confirm = (content: Partial<typeof EMPTY_CONTENT>) => {
      const card = cardFor({ kind: "choice", fieldId: "hazardType" }, { ...EMPTY_CONTENT, ...content }, context);
      return card.kind === "choice" ? card.confirm : "not a choice card";
    };
    expect(confirm({ guesses: ["flood"] })).toBe(true);
    expect(confirm({ guesses: ["flood", "landslide"] })).toBe(false);
    expect(confirm({})).toBe(false);
    expect(confirm({ guesses: ["flood"], emergency: { victims: null } })).toBe(false);
    expect(confirm({ guesses: ["flood"], overlay: { kind: "edit", groupId: "event", done: [] } })).toBe(false);
    expect(confirm({ guesses: ["flood"], overlay: { kind: "cancelConfirm" } })).toBe(true);
  });

  test("with no guess no hazard type is flagged", () => {
    const card = cardFor({ kind: "choice", fieldId: "hazardType" }, EMPTY_CONTENT, context);
    expect(card.kind === "choice" && card.options.every((option) => option.guess === false)).toBe(true);
  });

  test("the kind within the disaster that the words named is flagged, for the disaster picked alone", () => {
    const flagged = (value: string) => {
      const states = { hazardType: { state: "value", value, origin: "tappedOption" } } as const;
      const content = { ...EMPTY_CONTENT, states, subtypes: { flood: "flashFlood" } };
      const card = cardFor({ kind: "choice", fieldId: "hazardSubtype" }, content, context);
      return card.kind === "choice" && card.options.filter((option) => option.guess).map((option) => option.id);
    };
    expect(flagged("flood")).toEqual(["flashFlood"]);
    expect(flagged("landslide")).toEqual([]);
  });

  test("every choice of every field has its own label; only Tidak tahu borrows the shared one", () => {
    const missing: string[] = [];
    for (const field of FIELDS) {
      if (field.kind !== "choice" && field.kind !== "multiChoice") continue;
      const card = cardFor({ kind: field.kind, fieldId: field.id }, EMPTY_CONTENT, context);
      if (card.kind !== "choice" && card.kind !== "multiChoice") continue;
      for (const option of card.options) {
        if (option.id === "unknown") expect(option.labelKey).toBe("common.unknown");
        else if (!copy.has(option.labelKey)) missing.push(option.labelKey);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe("the guided story told in the reporter's words", () => {
  const flood = { hazardType: { state: "value", value: "flood", origin: "tappedOption" } } as const;
  const picks = [
    { optionIds: ["heavyRain"], quote: "Hujan deras dari semalam" },
    null,
    { optionIds: ["homes", "roads"], quote: "rumah dan jalan terendam" },
    null,
    null,
    null,
    null,
    null,
  ];

  test("the check card shows the story, each told step with its question, answers and words, and what else it told", () => {
    const told = {
      ...flood,
      waterDepth: { state: "value", value: "waist", origin: "quote", quote: "sepinggang" },
      victims: { state: "none", origin: "tappedOption" },
    } as const;
    const content = {
      ...EMPTY_CONTENT,
      states: told,
      storySteps: { picks, checked: "offered" as const },
      told: ["Hujan deras dari semalam,", "rumah dan jalan terendam sepinggang"],
    };
    const card = cardFor({ kind: "chronologyCheck" }, content, context);
    if (card.kind !== "chronologyCheck") throw new Error("not a check card");
    expect(card).toMatchObject({
      titleKey: "card.chronologyCheck.title",
      promptKey: "card.chronologyCheck.prompt",
      hazardType: "flood",
      story: "Hujan deras dari semalam. rumah dan jalan terendam sepinggang.",
      told: [
        { fieldId: "waterDepth", state: "value", value: { kind: "options", optionIds: ["waist"] }, origin: "quote" },
      ],
      rows: [
        {
          step: 1,
          questionKey: "chronology.flood.step1.question",
          answerKeys: ["chronology.flood.step1.option.heavyRain.label"],
          quote: "Hujan deras dari semalam",
        },
        {
          step: 3,
          questionKey: "chronology.flood.step3.question",
          answerKeys: ["chronology.flood.step3.option.homes.label", "chronology.flood.step3.option.roads.label"],
          quote: "rumah dan jalan terendam",
        },
      ],
    });
    expect(card.options.map((option) => [option.id, option.labelKey])).toEqual([
      ["accept", "card.chronologyCheck.accept"],
      ["review", "card.chronologyCheck.review"],
    ]);
    const keys = [card.titleKey, ...card.rows.flatMap((row) => [row.questionKey, ...row.answerKeys])];
    expect(keys.filter((key) => !copy.has(key))).toEqual([]);
  });

  test("a step's answers told in the words are marked; other steps, and a draft with none, mark nothing", () => {
    const content = { ...EMPTY_CONTENT, states: flood, storySteps: { picks, checked: "review" as const } };
    const third = cardFor({ kind: "chronologyStep", step: 2 }, content, context);
    if (third.kind !== "chronologyStep") throw new Error("not a step card");
    expect(third.options.filter((option) => option.guess).map((option) => option.id)).toEqual(["homes", "roads"]);
    const second = cardFor({ kind: "chronologyStep", step: 1 }, content, context);
    expect(second.kind === "chronologyStep" && second.options.some((option) => option.guess)).toBe(false);
    const plain = cardFor({ kind: "chronologyStep", step: 2 }, { ...EMPTY_CONTENT, states: flood }, context);
    expect(plain.kind === "chronologyStep" && plain.options.some((option) => option.guess)).toBe(false);
  });

  test("a story that answers no step is offered to take, not to check step by step", () => {
    const content = {
      ...EMPTY_CONTENT,
      states: flood,
      storySteps: { picks: [], checked: "offered" as const },
      told: ["x"],
    };
    const card = cardFor({ kind: "chronologyCheck" }, content, context);
    expect(card.kind === "chronologyCheck" && card.options.map((option) => option.id)).toEqual(["accept"]);
  });

  test("a step counts among the core steps the reporter is asked", () => {
    const card = cardFor({ kind: "chronologyStep", step: 2 }, { ...EMPTY_CONTENT, states: flood }, context);
    expect(card).toMatchObject({ params: { step: 2, total: 3 }, step: 3, total: 3 });
  });
});

describe("a figure put right", () => {
  test("a none told in words shows as 0 in its box, a value as itself, an empty one as nothing", () => {
    const states = {
      dead: { state: "none", origin: "quote", quote: "tidak ada korban jiwa" },
      missing: { state: "value", value: 2, origin: "quote", quote: "dua hilang" },
    } as const;
    const question = { kind: "numberForm", groupId: "victims", fieldIds: ["dead", "missing", "injured"] } as const;
    const card = cardFor(question, { ...EMPTY_CONTENT, states }, context);
    expect(card.kind === "numberForm" && card.fields.map((box) => [box.id, box.value, box.state])).toEqual([
      ["dead", 0, "none"],
      ["missing", 2, "value"],
      ["injured", null, "notAsked"],
    ]);
  });
});
