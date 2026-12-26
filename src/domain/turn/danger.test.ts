import { describe, expect, test } from "vitest";
import {
  answered,
  boat,
  chat,
  child,
  count,
  dead,
  FINDINGS,
  FOUND,
  GONE,
  gone,
  lost,
  newsOf,
  OF_A_DANGER,
  OF_THE_MISSING,
  option,
  plea,
  ROOF,
  rings,
  roof,
  start,
  summaryOf,
  type Told,
  told,
  yes,
  zero,
} from "../../testing/danger";
import { context, draft, next, placed, said, story, tapped, unknown } from "../../testing/turn";
import { type Extraction, validateExtraction } from "../extraction";
import { countOf, type FieldState, type FieldStates } from "../fieldState";
import type { FieldId } from "../fields/catalogue";
import { templateParse } from "../templateParse";
import { type DraftContent, questionFields } from "./content";
import {
  currentQuestion,
  type DraftSnapshot,
  runTurn,
  type TurnDraft,
  type TurnInput,
  type TurnOutcome,
} from "./engine";

// Once a typed message left a report ringing, no later one ends that: what is said after a danger, what it leaves of the
// answers, and that it still rings.

// What an SI makes of it at its most hopeful: nobody hurt or trapped, and that the line puts it right.
const hopeful = (words: string): Partial<Extraction> => ({
  correction: true,
  fields: { victims: option("noVictims", words), trapped: option("noneKnown", words) },
});

describe("a danger told, and what is said after it", () => {
  test.each(OF_A_DANGER)("%s: it rings on, and the Ya and who is trapped stand", (words) => {
    for (const danger of [roof, boat, plea])
      for (const read of [{}, { correction: true }, hopeful(words)])
        for (const after of [chat(danger, [words, read]), told(summaryOf(chat(danger)), [words, read])])
          expect(rings(after), `${danger[0]} / ${words}`).toBe(true);
    // Tapped, with nothing heard in words, it takes no less.
    const tappedSeen = summaryOf(draft({ victims: tapped("yes"), trapped: tapped("seen") }).content);
    expect(told(tappedSeen, [words, hopeful(words)]).states).toMatchObject({
      victims: tapped("yes"),
      trapped: tapped("seen"),
    });
    for (const from of [start, summaryOf(chat())])
      expect(told(from, roof, [words, hopeful(words)]).states).toMatchObject({
        victims: { value: "yes", quote: ROOF },
        trapped: { value: "seen", quote: ROOF },
      });
  });

  test("a Ya tapped with nobody known in danger is put right by a none, and one told in words is not", () => {
    const words = "salah, tidak ada korban";
    const victimsAfter = (states: FieldStates, extra: Partial<DraftContent> = {}) =>
      told(summaryOf(draft(states).content, extra), [words, hopeful(words)]).states.victims;
    const yes = { victims: tapped("yes") };
    expect(victimsAfter(yes)).toMatchObject({ state: "none" });
    expect(victimsAfter(yes, { lifeHeard: true })).toEqual(tapped("yes"));
    expect(victimsAfter({ ...yes, dead: { state: "value", value: 1, origin: "boxEntry" } })).toEqual(tapped("yes"));
    const ya: FieldState = { state: "value", value: "yes", origin: "quote", quote: "ada korban" };
    expect(victimsAfter({ victims: ya })).toEqual(ya);
    expect(victimsAfter({ victims: unknown })).toMatchObject({ state: "none" });
  });

  test("a tap takes back the answer that rang, and typed the same it rings on", () => {
    const states = { ...placed, hazardType: tapped("flood"), victims: tapped("yes"), trapped: tapped("seen") };
    const overlay = { kind: "edit", groupId: "rescue", done: [] } as const;
    const seen = draft(states, {}, { overlay });
    expect(currentQuestion(seen)).toEqual({ kind: "choice", fieldId: "trapped" });
    const press = { kind: "answer", answer: { optionIds: ["noneKnown"], values: {} }, village: null } as const;
    const pressed = (from: TurnDraft, typed: boolean) => {
      const outcome = runTurn(from, press, { ...context, typed });
      return (outcome as Extract<TurnOutcome, { kind: "next" }>).draft.content;
    };
    expect(pressed(seen, true).states.trapped).toMatchObject({ state: "none" });
    expect(rings(pressed(seen, true))).toBe(true);
    expect(rings(pressed(seen, false))).toBe(false);
    // What was heard in words no tap takes back.
    expect(rings(pressed({ ...seen, content: { ...seen.content, lifeHeard: true } }, false))).toBe(true);
    // Nor does a typed "kembali" take back the words that told of it, as the button does.
    const { draft: after } = next(start, story(...roof));
    for (const typed of [true, false]) {
      const back = runTurn(after, { kind: "back" }, { ...context, typed });
      expect(rings((back as Extract<TurnOutcome, { kind: "next" }>).draft.content)).toBe(typed);
    }
    // And with nothing told, neither rings.
    const calm = runTurn(next(start, story("banjir selutut")).draft, { kind: "back" }, { ...context, typed: true });
    expect(calm).toMatchObject({ kind: "next" });
    expect(rings((calm as Extract<TurnOutcome, { kind: "next" }>).draft.content)).toBe(false);
    // Refused, it is as it was.
    const heard = draft(placed, {}, { lifeHeard: true });
    expect(runTurn(heard, { kind: "back" }, { ...context, typed: true })).toMatchObject({ kind: "backRefused" });
  });

  test("a tap undone by a typed kembali takes back what it told, as the button does, and no more than that", () => {
    const { trapped: _, ...unasked } = answered;
    const asks = draft({ ...unasked, victims: tapped("yes") });
    expect(currentQuestion(asks)).toEqual({ kind: "choice", fieldId: "trapped" });
    const turn = (from: TurnDraft, input: TurnInput, typed: boolean) =>
      (runTurn(from, input, { ...context, typed }) as Extract<TurnOutcome, { kind: "next" }>).draft;
    const press = (id: string): TurnInput => ({
      kind: "answer",
      answer: { optionIds: [id], values: {} },
      village: null,
    });
    const back: TurnInput = { kind: "back" };
    const wrong = turn(asks, press("seen"), false);
    expect(rings(wrong.content)).toBe(true);
    for (const typed of [true, false]) {
      const undone = turn(wrong, back, typed);
      expect(undone.content).not.toHaveProperty("lifeHeard");
      const right = turn(undone, press("noneKnown"), false);
      expect(right.content.states.trapped).toMatchObject({ state: "none" });
      expect(rings(right.content)).toBe(false);
    }
    // After a line of nobody in danger, each "kembali" undoes its own step.
    const later = turn(wrong, story("banjir dari tadi pagi"), true);
    expect(rings(turn(later, back, true).content)).toBe(true);
    expect(rings(turn(turn(later, back, true), back, true).content)).toBe(false);
    // A figure typed in a box was typed, and an empty box was not.
    const known = { ...answered, victims: tapped("yes"), missing: unknown };
    const form = draft(known, {}, { overlay: { kind: "edit", groupId: "victims", done: ["victims"] } });
    expect(currentQuestion(form)).toMatchObject({ kind: "numberForm" });
    const boxed = (missing: string): TurnInput => ({
      kind: "answer",
      answer: { optionIds: [], values: { missing, dead: " " } },
      village: null,
    });
    expect(rings(turn(turn(form, boxed("2"), false), back, true).content)).toBe(true);
    expect(turn(form, boxed(""), false).backStack.at(-1)).toHaveProperty("tapped", true);
    // Words that end what was tapped do not end the alarm, and a line is no tap.
    const { medicalHelp: ______, ...unhelped } = answered;
    const needy = turn(draft({ ...unhelped, victims: tapped("yes") }), press("both"), false);
    expect(rings(needy.content)).toBe(true);
    const words = "yang luka sudah ditangani dokter";
    const ended = turn(needy, story(words, { fields: { medicalHelp: option("handled", words) } }), true);
    expect(ended.content).toMatchObject({ lifeHeard: true, states: { medicalHelp: { state: "none" } } });
    expect(ended.backStack.at(-1)).not.toHaveProperty("tapped");
    // Under the question whether to cancel, with nothing before it, "kembali" only closes that.
    const asked = turn({ ...asks, content: { ...asks.content, overlay: { kind: "cancelConfirm" } } }, back, true);
    expect(currentQuestion(asked)).toEqual({ kind: "choice", fieldId: "trapped" });
    // The same button typed is a typed word, and so is a step stored before it was told which it was.
    const { tapped: __, ...unmarked } = wrong.backStack.at(-1) as DraftSnapshot;
    for (const from of [turn(asks, press("seen"), true), { ...wrong, backStack: [unmarked] }])
      expect(rings(turn(from, back, true).content)).toBe(true);
    // And what was heard in words before the tap rings on.
    const heard = turn({ ...asks, content: { ...asks.content, lifeHeard: true } }, press("seen"), false);
    expect(rings(turn(heard, back, true).content)).toBe(true);
    const told = turn(turn(asks, story(...lost), true), press("seen"), false);
    expect(rings(turn(told, back, true).content)).toBe(true);
  });

  test("who needed a doctor is told to be treated as before, and it rings on", () => {
    const words = "yang luka sudah ditangani dokter";
    const hurt = summaryOf(draft({ victims: tapped("yes"), medicalHelp: tapped("both") }).content);
    const treated = told(hurt, [words, { fields: { medicalHelp: option("handled", words) } }]);
    expect(treated.states.medicalHelp).toMatchObject({ state: "none" });
    expect(rings(treated)).toBe(true);
    // The figure of the hurt keeps the rule it has: it rings no more once they are told to be treated, at the start.
    const counted = chat([
      "2 orang luka, sudah ditangani",
      { fields: { injured: count(2, "2 orang luka"), medicalHelp: option("handled", "sudah ditangani") } },
    ]);
    expect(counted.states.injured).toMatchObject({ value: 2 });
    expect(rings(counted)).toBe(false);
  });

  test("a draft stored with what is no longer kept still opens, and rings on", () => {
    const stored = { lifeHeard: true, heardMissing: true } as Partial<DraftContent>;
    const { missing: _, ...states } = chat(gone).states;
    const from = draft(states, {}, stored);
    const after = told(from, ["yang hilang sudah ketemu", none("yang hilang sudah ketemu")]);
    expect(rings(after)).toBe(true);
    expect(after.states.victims).toMatchObject({ value: "yes" });
  });
});

const none = (words: string): Partial<Extraction> => ({ fields: { missing: count(0, words) } });
const isMissing = ({ states }: DraftContent) => countOf(states.missing);

describe("someone missing, and what is said after it", () => {
  test.each(OF_THE_MISSING)("%s: still missing, and it rings on", (words) => {
    for (const read of [{}, { correction: true }, none(words), { ...none(words), correction: true }])
      for (const after of [chat(gone, [words, read]), told(summaryOf(chat(gone)), [words, read])]) {
        expect(isMissing(after), words).toBe(1);
        expect(rings(after), words).toBe(true);
      }
    expect(isMissing(told(newsOf(chat(gone)), [words, none(words)])), words).toBe(1);
    // Heard, with no figure of them kept, none is made up.
    const uncounted = chat(
      [GONE, { lifeAtRisk: true, fields: { victims: option("yes", GONE) } }],
      [words, none(words)],
    );
    expect(rings(uncounted), words).toBe(true);
    expect(uncounted.states, words).not.toHaveProperty("missing");
  });

  test.each(FOUND)("%s: none is missing any more, and it rings on", (words) => {
    for (const from of [start, summaryOf(chat())])
      for (const read of [{}, none(words), { ...none(words), correction: true }]) {
        const after = told(from, gone, [words, read]);
        expect(after.states, words).toMatchObject({ missing: { state: "none" }, victims: { value: "yes" } });
        expect(rings(after), words).toBe(true);
      }
    // Not where the SI reads anyone missing, dead, hurt or in danger in the message itself.
    for (const read of [
      { fields: { missing: count(1, words) } },
      { fields: { injured: count(2, words) } },
      { fields: { ...none(words).fields, victims: option("yes", words) } },
      { fields: { ...none(words).fields, trapped: option("seen", words) } },
      { ...none(words), lifeAtRisk: true },
    ])
      expect(isMissing(chat(gone, [words, read])), words).toBe(1);
  });
});

test("a child swept away after nobody was missing rings on through a corrected hour and a cow that is found", () => {
  const nobody = "banjir jam 6 tadi pagi, tidak ada yang hilang";
  const child = "anak tetangga hanyut di kali";
  const before: Told = [nobody, { fields: { missing: count(0, "tidak ada yang hilang") } }];
  for (const fields of [{ missing: count(1, child) }, {}])
    for (const [words, correction] of [
      ["eh salah, jam 7 bukan jam 6", true],
      ["sapi saya udah ketemu", false],
    ] as const) {
      const swept: Told = [child, { lifeAtRisk: true, fields: { victims: option("yes", child), ...fields } }];
      const later = chat(before, swept, [words, { correction }]);
      expect(rings(later), words).toBe(true);
      expect(later).toMatchObject({ lifeHeard: true, states: { victims: { value: "yes" } } });
    }
});

test("the helpers who went home leave the missing as told, wherever it is said", () => {
  const line = "orang orang sudah pulang semua, pencarian lanjut besok";
  for (const from of [draft(chat(lost).states, {}, chat(lost)), summaryOf(chat(lost)), newsOf(chat(lost))])
    for (const words of [line, "semua orang sudah pulang, pencarian lanjut besok"])
      for (const read of [{}, none("sudah pulang semua"), { ...none(words), correction: true }]) {
        const after = told(from, [words, read]);
        expect(isMissing(after), words).toBe(2);
        expect(rings(after)).toBe(rings(from.content));
      }
});

describe("one who is found, named, of some told missing with no figure", () => {
  const first =
    "pak kali di belakang rumah naik, tadi pagi si udin tetangga saya sama ponakannya yang umur 12 turun ke kali ngambil perahu tapi ampe sekarang belom balik balik juga, perahunya ketemu kosong nyangkut di bambu";
  const gone: Told = [first, yes("si udin tetangga saya sama ponakannya yang umur 12 turun ke kali")];
  const line = "alhamdulillah pak udin udah ketemu selamat";
  const read = { correction: true, fields: { missing: count(0, "udah ketemu selamat") } };

  test("nobody says that none is missing, and the words are told", () => {
    for (const from of [draft(chat(gone).states, {}, chat(gone)), summaryOf(chat(gone)), newsOf(chat(gone))]) {
      const after = told(from, [line, read]);
      expect(after.states).not.toHaveProperty("missing");
      expect(rings(after)).toBe(rings(from.content));
      if (from.state === "summary") expect(JSON.stringify(after.states.chronology)).toContain(line);
    }
    // That nobody died there is of the dead.
    const none = { fields: { dead: count(0, "udah ketemu ga ada yang meninggal") } };
    const died = told(summaryOf(chat(gone)), ["pak udin udah ketemu ga ada yang meninggal", none]);
    expect(died.states.dead).toMatchObject({ state: "none" });
    // And with only the danger heard, and no Ya.
    const heard = draft({ ...placed, hazardType: tapped("flood") }, {}, { lifeHeard: true });
    expect(told(heard, [line, read]).states).not.toHaveProperty("missing");
  });

  test.each([
    ["tidak ada yang hilang pak", "tidak ada yang hilang"],
    ["hilang 0", "hilang 0"],
    ["belum ada yang hilang", "belum ada yang hilang"],
    ["ga ada pak", "ga ada pak"],
    ["ga ada yang belum pulang", "ga ada yang belum pulang"],
    ["semuanya udah ketemu pak", "semuanya udah ketemu"],
  ])("%s: none is taken beside another danger, and not asked again", (words, quote) => {
    const trapped = chat(["kakek kejebak", { fields: { trapped: option("seen", "kakek kejebak") } }]);
    for (const from of [draft(trapped.states, {}, trapped), summaryOf(trapped)])
      expect(told(from, [words, { fields: { missing: count(0, quote) } }]).states.missing, words).toMatchObject({
        state: "none",
      });
  });
});

test("one of three found: a figure typed on the form goes, and the alarm stays", () => {
  const typed = { victims: tapped("yes"), missing: { state: "value", value: 3, origin: "boxEntry" } } as const;
  const later = told(draft({ ...placed, ...typed }), ["1 dari 3 yang hilang sudah ketemu"]);
  expect(later.states).not.toHaveProperty("missing");
  expect(later).toMatchObject({ lifeHeard: true });
});

const shown = (state: FieldState | undefined) => (state?.state === "value" ? state.value : state?.state);

describe("each thing that a sceptic found", () => {
  const rows = FINDINGS.flatMap(([first, lines, states]) =>
    lines.map((line) => [`${first[0]} / ${line[0]}`, first, line, states] as const),
  );
  test.each(rows)("%s", (_, first, line, states) => {
    // Answered on a card, on the summary and as news of a report sent with it.
    for (const from of [draft(chat(first).states, {}, chat(first)), summaryOf(chat(first))]) {
      const after = told(from, line);
      expect(rings(after)).toBe(true);
      for (const [id, value] of Object.entries(states)) expect(shown(after.states[id as FieldId]), id).toBe(value);
    }
    const base = chat(first).states;
    const news = told(newsOf(chat(first)), line).states;
    for (const [id, value] of Object.entries(states)) {
      // What the report told as none, and is not known any more, is told to be so.
      const isOpen = value === undefined && base[id as FieldId] !== undefined;
      expect(shown(news[id as FieldId]), id).toBe(isOpen ? "confirmedUnknown" : value);
    }
  });

  test.each([
    [
      "medicalHelp",
      ["ada yang luka pak udah ditangani", { fields: { medicalHelp: option("handled", "udah ditangani") } }],
      ["pak ibu saya kejang kejang", { fields: { medicalHelp: option("suddenIllness", "kejang kejang") } }],
      "suddenIllness",
    ],
    [
      "currentState",
      ["longsor pak tanahnya sudah berhenti", { fields: { currentState: option("over", "tanahnya sudah berhenti") } }],
      [
        "pak tanahnya masih bergerak terus retakan makin lebar",
        { fields: { currentState: option("growing", "tanahnya masih bergerak terus") } },
      ],
      "growing",
    ],
    [
      "trapped",
      ["banjir pak tapi ga ada yang kejebak", { fields: { trapped: option("noneKnown", "ga ada yang kejebak") } }],
      [
        "pak nenek saya kejebak di loteng",
        yes("nenek saya kejebak", { trapped: option("seen", "nenek saya kejebak") }),
      ],
      "seen",
    ],
  ] as readonly (readonly [FieldId, Told, Told, string])[])(
    "%s: a danger takes the place of a no, a not known and what was over, on any card",
    (id, no, danger, value) => {
      const from = draft({ ...placed, hazardType: tapped("landslide") });
      const calm = told(from, no);
      expect(rings(calm)).toBe(false);
      for (const states of [
        calm.states,
        { ...calm.states, [id]: unknown },
        { ...calm.states, [id]: { state: "none", origin: "tappedOption" } as const },
      ])
        for (const place of [draft(states, {}, { ...calm, states }), draft(states), newsOf({ ...calm, states })]) {
          const after = told(place, danger);
          expect(shown(after.states[id])).toBe(value);
          expect(rings(after)).toBe(true);
          // And no later no takes it back.
          expect(rings(told(place, danger, no))).toBe(true);
        }
      // One danger does not take the place of another.
      const held = draft({ ...placed, hazardType: tapped("landslide"), medicalHelp: tapped("seriousInjuries") });
      if (id === "medicalHelp") expect(told(held, danger).states.medicalHelp).toEqual(tapped("seriousInjuries"));
    },
  );

  test("and so for a flood", () => {
    const flood = { ...placed, hazardType: tapped("flood") };
    for (const [id, optionId] of [
      ["trapped", "heardOf"],
      ["medicalHelp", "seriousInjuries"],
    ] as const)
      for (const held of [unknown, { state: "none", origin: "tappedOption" } as const]) {
        const line: Told = ["ada yang terjebak dan luka berat", { fields: { [id]: option(optionId, "ada yang") } }];
        expect(shown(told(draft({ ...flood, [id]: held }), line).states[id]), id).toBe(optionId);
      }
  });

  test("a none of the dead or missing beside what was told of others", () => {
    const place = "di kampung kami ga ada yang meninggal";
    const quote = "ga ada yang meninggal";
    const line = (words: string): Told => [words, { correction: true, fields: { dead: count(0, quote) } }];
    // With nobody told in danger, it is of the reporter's own place.
    expect(chat(line(place)).states.dead).toMatchObject({ state: "none" });
    expect(told(draft({ ...placed, victims: tapped("yes") }), line(place)).states.dead).toMatchObject({
      state: "none",
    });
    // Beside someone in danger, or a death told with no figure, it may be of another, and says nothing.
    expect(chat(roof, line(place)).states).not.toHaveProperty("dead");
    const ya = (words: string, translation: string | null = null) =>
      ({
        state: "value",
        value: "yes",
        origin: "quote",
        quote: words,
        ...(translation ? { translation } : {}),
      }) as const;
    for (const victims of [ya("bapak saya meninggal"), ya("bapa abdi maot", "bapak saya meninggal")])
      for (const words of [`salah, ${place}`, quote])
        expect(told(draft({ ...placed, victims }), line(words)).states, words).not.toHaveProperty("dead");
    // Tapped, the figure needs putting right no less than one told.
    const boxed = { victims: tapped("yes"), dead: { state: "value", value: 2, origin: "boxEntry" } } as const;
    for (const [words, value] of [
      ["eh jam 5 bukan jam 6, ga ada yang meninggal", 2],
      ["salah, ga ada yang meninggal", "none"],
    ] as const)
      expect(shown(told(draft({ ...placed, ...boxed }), line(words)).states.dead), words).toBe(value);
  });

  test("someone missing told with no figure is found by the same words", () => {
    const found = "alhamdulillah udah ketemu pak";
    const after = chat(child, zero("missing", found));
    expect(after.states).toMatchObject({ missing: { state: "none", quote: found }, victims: { value: "yes" } });
    expect(rings(after)).toBe(true);
  });

  test("what is told beside those found is heard by itself", () => {
    const nobody: FieldStates = { dead: { state: "none", origin: "tappedOption" } };
    const from = draft({ ...chat(lost).states, ...nobody }, {}, {});
    const father = told(from, ["yang hilang udah ketemu, bapak saya meninggal"]);
    expect(father.states).toMatchObject({ missing: { state: "none" } });
    expect(father.states).not.toHaveProperty("dead");
    // One more swept away leaves how many open.
    expect(told(from, ["udah ketemu pak, anak tetangga hanyut"]).states).not.toHaveProperty("missing");
    // Someone ill is neither dead nor missing.
    const none = { state: "none", origin: "tappedOption" } as const;
    const ill = told(draft({ ...placed, dead: none, missing: none }), ["ibu saya sesak nafas", { lifeAtRisk: true }]);
    expect(ill.states).toMatchObject({ dead: none, missing: none });
  });

  test("a slope alone rings while it moves: water that still rises leaves the answer, until the kind is known", () => {
    const over: FieldStates = { ...placed, currentState: tapped("over") };
    const words: Told = ["airnya naik lagi", { fields: { currentState: option("growing", "airnya naik lagi") } }];
    expect(told(draft({ ...over, hazardType: tapped("flood") }), words).states.currentState).toEqual(tapped("over"));
    expect(told(draft(over), words).states.currentState).toMatchObject({ value: "growing" });
    // Anything else said of the slope leaves what was told, as before.
    const easing: Told = ["sudah mulai reda", { fields: { currentState: option("easing", "sudah mulai reda") } }];
    const slope = draft({ ...over, hazardType: tapped("landslide") });
    expect(told(slope, easing).states.currentState).toEqual(tapped("over"));
  });

  test("a figure put right beside one more of someone else", () => {
    const one = (id: "dead" | "missing" | "injured", quote: string) => ({ [id]: count(1, quote) });
    for (const [first, id, words, fields] of [
      [
        dead,
        "dead",
        "ralat yang meninggal 1 yang 1 lagi luka berat",
        { ...one("dead", "yang meninggal 1"), ...one("injured", "1 lagi luka berat") },
      ],
      [
        dead,
        "dead",
        "salah pak 1 meninggal 1 lagi pingsan",
        { ...one("dead", "1 meninggal"), ...one("injured", "1 lagi pingsan") },
      ],
      [lost, "missing", "ralat pak yang hilang 1, 1 lagi ada di rumah saudara", one("missing", "yang hilang 1")],
    ] as const)
      for (const from of [draft(chat(first).states, {}, chat(first)), summaryOf(chat(first))]) {
        const after = told(from, [words, { correction: true, fields }]);
        expect(after.states[id], words).toMatchObject({ value: 1 });
        expect(rings(after)).toBe(true);
        // One more is one more, whatever the SI makes of it.
        const more = `tambah 1 orang ${id === "dead" ? "meninggal" : "hilang"} lagi`;
        const read = { correction: true, fields: one(id, more.replace("tambah ", "").replace(" lagi", "")) };
        expect(told(from, [more, read]).states[id], more).toMatchObject({ value: 2 });
        expect(told(from, [more, read]).lifeHeard).toBe(true);
      }
  });

  test("a none that is not taken stays in the story", () => {
    const words = "ga ada yg meninggal";
    const story = (from: TurnDraft) => told(from, zero("dead", words)).states.chronology;
    expect(JSON.stringify(story(summaryOf(chat(dead))))).toContain(words);
    expect(JSON.stringify(story(newsOf(chat(dead))))).toContain(words);
  });

  test("a form answered with a typed no or not known keeps those told dead, missing or hurt", () => {
    const form = draft(
      { ...answered, ...placed, dead: { state: "value", value: 2, origin: "boxEntry" } },
      {},
      {
        overlay: { kind: "edit", groupId: "victims", done: ["victims"] },
      },
    );
    const question = currentQuestion(form);
    expect(question).toMatchObject({ kind: "numberForm" });
    for (const [words, state] of [
      ["tidak ada", "none"],
      ["tidak tahu", "confirmedUnknown"],
    ] as const) {
      const { states } = told(form, [words]);
      expect(states.dead).toMatchObject({ value: 2 });
      for (const id of questionFields(question).filter((one) => one !== "dead"))
        expect(states[id], id).toMatchObject({ state });
    }
  });
});

describe("the dead and the missing told after nobody was", () => {
  const nobodyDead: Told = [
    "longsor tadi pagi, tidak ada korban jiwa",
    { fields: { dead: count(0, "tidak ada korban jiwa") } },
  ];
  const dead = ({ states }: DraftContent) => states.dead;

  test.each([
    ["ada 2 orang meninggal pak"],
    ["ternyata 2 orang meninggal"],
    ["korban jiwa 2 orang"],
    ["longsor susulan menewaskan 2 orang"],
    ["barusan 2 warga ditemukan tewas"],
    ["2 orang ditemukan tidak bernyawa"],
    ["skrg yg mninggal 2 org"],
    ["yg meniggal 2 org"],
    ["2 orang nyawanya ga tertolong"],
    ["kini alah ado duo urang maningga", "sekarang sudah ada 2 orang meninggal"],
    ["two people have passed away", "Dua orang telah meninggal."],
    ["nu ngantunkeun dua urang", "yang meninggal dua orang"],
    ["dua urang", "yang meninggal dua orang"],
    ["yang hanyut kemarin 2 orang meninggal"],
  ])("%s: 2 dead, on any card, and it rings", (words, indonesian = null as unknown as string) => {
    const read = {
      indonesian,
      fields: { dead: { ...count(2, words), translation: indonesian }, victims: option("yes", words) },
    };
    const held = chat(nobodyDead);
    const base = { ...answered, ...held.states };
    const news = summaryOf(held, { followUp: { ticketNumber: "LA-1", base, photosLeft: 3 } });
    for (const from of [draft(held.states), summaryOf(held), news])
      for (const correction of [false, true]) {
        const later = told(from, [words, { ...read, correction }]);
        expect(dead(later), words).toMatchObject({ value: 2, quote: words });
        expect(rings(later), words).toBe(true);
      }
  });

  test("the words read them without the SI too, and those missing and hurt are taken as the dead are", () => {
    const nobody = {
      dead: "tidak ada yang meninggal",
      missing: "tidak ada yang hilang",
      injured: "tidak ada yang luka",
    };
    for (const [id, words] of [
      ["dead", "ada 2 orang meninggal pak"],
      ["missing", "2 orang hilang"],
      ["injured", "2 orang luka"],
    ] as const) {
      const from = chat([nobody[id], { fields: { [id]: count(0, nobody[id]) } }]);
      expect(from.states[id]).toMatchObject({ state: "none" });
      const later = told(draft(from.states), [
        words,
        validateExtraction(templateParse(said(words)), said(words), "flood"),
      ]);
      expect(later.states[id], words).toMatchObject({ value: 2 });
      expect(rings(later), words).toBe(true);
      // Nor is a not known, and a none told again leaves them.
      const unsure = draft({ ...placed, [id]: { state: "confirmedUnknown", origin: "tappedOption" } });
      expect(told(unsure, [words, { fields: { [id]: count(2, words) } }]).states[id], words).toMatchObject({
        value: 2,
      });
      expect(told(draft(later.states), [nobody[id], { fields: { [id]: count(0, nobody[id]) } }]).states[id]).toEqual(
        later.states[id],
      );
    }
  });

  test.each([
    ["ane anyud tuah dadua boya telu", "ane anyud tuah dadua boya telu"],
    ["ane anyud tuah dadua boya telu", "dadua"],
    ["yang hanyut 2 orang", "yang hanyut 2 orang"],
    ["nu leungit dua urang", "nu leungit dua urang"],
    ["dua urang kabawa cai", "dua urang kabawa cai"],
    ["2 org ilang", "2 org"],
    ["wong 2 kintir", "wong 2 kintir"],
    ["2 orang terseret arus", "2 orang terseret arus"],
  ])("%s, quoted as %s: swept away or missing is not dead, and it rings by the words", (words, quote) => {
    const later = told(draft(chat(nobodyDead).states), [
      words,
      { fields: { dead: count(2, quote) }, correction: true },
    ]);
    expect(dead(later)).toMatchObject({ state: "none" });
    expect(later).toMatchObject({ lifeHeard: true });
    expect(rings(later)).toBe(true);
  });
});

test("what may be of a thing takes back that nobody died only where someone is heard to be in danger", () => {
  const nobody: Told = ["ga ada korban jiwa pak", { fields: { dead: count(0, "ga ada korban jiwa pak") } }];
  const words = "obat nenek udah ga ada";
  expect(chat(nobody, [words, {}]).states.dead).toMatchObject({ state: "none" });
  expect(chat(nobody, [words, { lifeAtRisk: true }]).states).not.toHaveProperty("dead");
  // Told as someone, it is not taken back by a none.
  const gone: Told = [
    "obat habis bapak saya udah ga ada",
    { fields: { victims: option("yes", "obat habis bapak saya udah ga ada") } },
  ];
  expect(chat(gone, nobody).states).not.toHaveProperty("dead");
});

test("a death that only the SI hears, told with no figure after nobody died, leaves how many open", () => {
  const nobody: Told = ["ga ada korban jiwa pak", { fields: { dead: count(0, "ga ada korban jiwa pak") } }];
  const words = "amang nunga monding";
  expect(chat(nobody, [words, { uncounted: ["dead"] }]).states).not.toHaveProperty("dead");
  expect(chat(nobody, [words, { uncounted: ["missing"] }]).states.dead).toMatchObject({ state: "none" });
  const news = told(newsOf(chat(nobody)), [words, { uncounted: ["dead"] }]);
  expect(news.states.dead).toMatchObject({ state: "confirmedUnknown" });
});
