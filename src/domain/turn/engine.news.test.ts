import { describe, expect, test } from "vitest";
import { draft, floodSummary, next, placed, run, story, tapped, unknown } from "../../testing/turn";
import type { FieldState, FieldStates } from "../fieldState";
import { EMPTY_CONTENT, followUpContent } from "./content";
import type { TurnDraft } from "./engine";
import { answeredFor } from "./freeText";

describe("a GPS reading", () => {
  const read = {
    villageCode: "11.08.01.2001",
    precision: "gpsPoint" as const,
    point: { lat: 5.1, lon: 97.1, accuracyM: 12 },
    snapshotId: 1,
    villageName: "A",
    districtName: "B",
    regencyName: "C",
    provinceName: "D",
  };
  const found = {
    kind: "located" as const,
    result: { kind: "found" as const, reading: { village: read, nearby: [] } },
  };
  test("is taken on the place card and again on the confirm card, and refused anywhere else", () => {
    const start = draft({}, { state: "place" });
    const reading = next(start, found);
    expect(reading.question).toEqual({ kind: "placeConfirm" });
    expect(reading.draft.state).toBe("place_confirm");
    expect(reading.draft.backStack).toHaveLength(1);
    expect(reading.draft.content.placeReading).toEqual({ village: read, nearby: [], showNearby: false });
    expect(reading.notices).toEqual([]);
    expect(next(reading.draft, found).question).toEqual({ kind: "placeConfirm" });
    expect(run(draft(placed), found)).toEqual({ kind: "stale" });
  });

  test("a point outside, not found or unreadable leaves the draft at the place card with the reason", () => {
    for (const kind of ["outside", "notFound", "unavailable"] as const) {
      const refused = next(draft({}, { state: "place" }), { kind: "located", result: { kind } });
      expect(refused.question).toEqual({ kind: "place" });
      expect(refused.notices).toEqual([{ kind: "refusal", copyKey: `refusal.place.${kind}` }]);
      expect(refused.draft.backStack).toEqual([]);
    }
  });
});

describe("news for a sent report", () => {
  const base: FieldStates = { ...placed, hazardType: tapped("flood"), hazardSubtype: tapped("riverOverflow") };
  const followUp: TurnDraft = {
    ...draft(base, { state: "summary" }),
    content: followUpContent({ ticketNumber: "LA-251126-01", base, photosLeft: 4 }),
  };

  test("a step back with nothing told in it undoes nothing, and says so; the limit is told only once steps are lost", () => {
    const nothing = { kind: "backRefused", code: "draft.nothingToUndo" };
    expect(run(followUp, { kind: "back" })).toEqual(nothing);
    const told = next(followUp, story("air makin tinggi sampai atap"));
    const undone = next(told.draft, { kind: "back" });
    expect(undone.draft.content).toEqual(followUp.content);
    expect(run(undone.draft, { kind: "back" })).toEqual(nothing);
    // The first of thirteen is no step any more.
    let many = followUp;
    for (let line = 0; line < 13; line += 1) many = next(many, story(`air makin tinggi ${line}`)).draft;
    for (let step = 0; step < 12; step += 1) many = next(many, { kind: "back" }).draft;
    expect(run(many, { kind: "back" })).toEqual({ kind: "backRefused", code: "draft.backLimit" });
  });

  test("its photos are opened from the review and can be gone back from, for news and a report of its own", () => {
    const opened = next(followUp, { kind: "editGroup", groupId: "photos" });
    expect(opened.question).toEqual({ kind: "photos" });
    expect(opened.draft.state).toBe("photos");
    expect(next(opened.draft, { kind: "back" }).question).toEqual({ kind: "summary" });
    expect(opened.notices).toEqual([]);
    // A report of its own whose photos were skipped opens them again too.
    const review: TurnDraft = {
      ...followUp,
      content: { ...followUp.content, followUp: null, emergency: { victims: "no" }, photosDone: "cannotSend" },
    };
    expect(next(review, { kind: "editGroup", groupId: "photos" }).question).toEqual({ kind: "photos" });
  });

  test("a refusal at the review is not counted toward templates only", () => {
    const refused = next(followUp, { kind: "refused", topic: "offTopic" });
    expect(refused.notices).toContainEqual({ kind: "refusal", copyKey: "refusal.offTopic" });
    expect(refused.draft).toMatchObject({ offTopicCount: 0, templatesOnly: false });
  });

  test("a chronology told again goes from the review through its steps and back", () => {
    const opened = next(followUp, { kind: "editGroup", groupId: "event" });
    expect(opened.question).toEqual({ kind: "chronologyStep", step: 1 });
    expect(opened.draft.state).toBe("guided_chronology");
  });

  test("words on the review change a value the report already held", () => {
    const told = next(
      {
        ...followUp,
        content: { ...followUp.content, states: { ...base, dead: { state: "none", origin: "boxEntry" } } },
      },
      story("dua orang meninggal", {
        fields: { dead: { kind: "count", count: 2, quote: "dua orang meninggal", translation: null } },
      }),
    );
    // News of someone dead asks whether anyone is still trapped.
    expect(told.question).toEqual({ kind: "choice", fieldId: "trapped" });
    expect(told.draft.content.states.dead).toMatchObject({ state: "value", value: 2, quote: "dua orang meninggal" });
    // The value says it: the words are no part of the story.
    expect(told.draft.content.states.chronology).toBeUndefined();
    // Words that say more than the value are, also where the report told no story yet.
    const words = "dua orang meninggal, jembatan utama terputus";
    const more = next(
      followUp,
      story(words, {
        fields: { dead: { kind: "count", count: 2, quote: "dua orang meninggal", translation: null } },
      }),
    );
    expect(more.draft.content.states.chronology).toMatchObject({ state: "value", value: { note: `${words}.` } });
  });

  test("the AI is asked again for what was answered, where words correct it; else for what is empty", () => {
    const hazardType = tapped("flood");
    const more = "air naik lagi";
    const held: FieldStates = { ...base, victims: { state: "none", origin: "tappedOption" } };
    const news = followUpContent({ ticketNumber: "LA-251126-01", base: held, photosLeft: 4 });
    expect(answeredFor(news, more)).toEqual({ hazardType });
    // In a group of it reopened too, and in the review of a report not sent yet.
    expect(answeredFor({ ...news, overlay: { kind: "edit", groupId: "victims", done: [] } }, more)).toEqual({
      hazardType,
    });
    expect(answeredFor(floodSummary().content, more)).toEqual({ hazardType });
    expect(answeredFor(followUpContent({ ticketNumber: "LA-251126-01", base: placed, photosLeft: 4 }), more)).toEqual(
      {},
    );
    // On the way to the review, and in a question the news opened, it is not.
    const asking = { ...EMPTY_CONTENT, states: held };
    expect(answeredFor(asking, more)).toEqual(held);
    // Unless the words say they put something right.
    expect(answeredFor(asking, "koreksi: dua orang meninggal")).toEqual({ hazardType });
    const opened = { ...news, states: { ...held, victims: tapped("yes") } };
    expect(answeredFor(opened, more)).toEqual(opened.states);
  });

  const chronology: FieldState = {
    state: "value",
    value: { steps: [["houses"]], otherText: {}, note: "Air masuk rumah.", text: "Air masuk rumah." },
    origin: "tappedOption",
  };
  const holding = (states: FieldStates): TurnDraft => ({
    ...followUp,
    content: followUpContent({ ticketNumber: "LA-251126-01", base: states, photosLeft: 4 }),
  });
  const noteOf = (told: { readonly draft: TurnDraft }) => {
    const state = told.draft.content.states.chronology;
    return state?.state === "value" ? (state.value as { readonly note: string | null }).note : null;
  };

  describe("words that change nothing that is sent", () => {
    const held: FieldStates = {
      ...base,
      chronology,
      victims: tapped("yes"),
      dead: { state: "none", origin: "boxEntry" },
    };
    const dead = (count: number, quote: string) =>
      story(quote, { fields: { dead: { kind: "count", count, quote, translation: null } } });

    test("join the story, which is what sends them: plain news, and a figure the report holds already", () => {
      expect(noteOf(next(holding(held), story("air sudah surut")))).toBe("Air masuk rumah. air sudah surut.");
      expect(noteOf(next(holding(held), dead(0, "tidak ada yang meninggal")))).toBe(
        "Air masuk rumah. tidak ada yang meninggal.",
      );
      // Beside news told before in this draft too.
      const first = next(holding(held), dead(2, "dua orang meninggal"));
      expect(noteOf(first)).toBe("Air masuk rumah.");
      const second = next(first.draft, story("air naik"));
      expect(noteOf(second)).toBe("Air masuk rumah. air naik.");
    });

    test("so do words that tell more than the figure in them, but none that put one right", () => {
      const told = (words: string, quote = "dua orang meninggal") =>
        noteOf(
          next(
            holding(held),
            story(words, { fields: { dead: { kind: "count", count: 2, quote, translation: null } } }),
          ),
        );
      const joined = (words: string) => `Air masuk rumah. ${words}.`;
      for (const more of ["dua orang meninggal, jembatan putus", "Listrik padam. Dua orang meninggal"])
        expect(told(more), more).toBe(joined(more));
      // What is left holds one word, or only short ones.
      for (const same of ["dua orang meninggal bapak", "pak, dua orang meninggal di sini ya"])
        expect(told(same), same).toBe("Air masuk rumah.");
      expect(told("koreksi: dua orang meninggal, bukan tiga orang")).toBe("Air masuk rumah.");
      // Two values told in one phrase quote it both.
      const both = story("dua orang meninggal", {
        fields: {
          dead: { kind: "count", count: 2, quote: "dua orang meninggal", translation: null },
          missing: { kind: "count", count: 2, quote: "dua orang", translation: null },
        },
      });
      expect(noteOf(next(holding(held), both))).toBe("Air masuk rumah.");
    });

    test("so do words that put right what the report tells in words, once", () => {
      const told = { ...chronology, value: { steps: [], otherText: {}, note: "3 orang meninggal.", text: "x" } };
      const before = {
        ...held,
        chronology: told,
        dead: { state: "value", value: 3, origin: "quote", quote: "3 orang" },
      };
      const first = next(holding(before as FieldStates), dead(2, "koreksi, dua orang meninggal"));
      expect(noteOf(first)).toBe("3 orang meninggal. koreksi, dua orang meninggal.");
      const again = next(first.draft, dead(2, "koreksi, dua orang meninggal"));
      expect(noteOf(again)).toBe("3 orang meninggal. koreksi, dua orang meninggal.");
    });

    test("so do words of what news may not change, which stays as it was, and words the report cannot show yet", () => {
      const eventTime: FieldState = { state: "value", value: { kind: "olderThan30Days" }, origin: "tappedOption" };
      const when = next(holding({ ...held, eventTime }), story("kejadiannya kemarin jam 8 pagi"));
      expect(when.draft.content.states.eventTime).toEqual(eventTime);
      expect(noteOf(when)).toBe("Air masuk rumah. kejadiannya kemarin jam 8 pagi.");
      // How many are in a hospital does not show where nobody is hurt.
      const inpatient = { kind: "count" as const, count: 2, quote: "dua dirawat", translation: null };
      const injured = { state: "none", origin: "boxEntry" } as const;
      const nursed = next(
        holding({ ...held, injured }),
        story("dua dirawat", { fields: { injuredInpatient: inpatient } }),
      );
      expect(nursed.draft.content.states.injuredInpatient).toMatchObject({ value: 2 });
      expect(noteOf(nursed)).toBe("Air masuk rumah. dua dirawat.");
    });

    test("but not words that are about no disaster, which are refused", () => {
      const told = next(holding(held), story("halo semuanya", { topic: "offTopic" }));
      expect(told.notices).toContainEqual({ kind: "refusal", copyKey: "refusal.offTopic" });
      expect(told.draft.content.states).toEqual(held);
    });

    test("typed while the cancel is asked about they are kept, and the question stays", () => {
      const asked = next(holding(held), { kind: "cancel" });
      const told = next(asked.draft, story("air sudah surut"));
      expect(told.question).toEqual({ kind: "cancelConfirm" });
      expect(noteOf(told)).toBe("Air masuk rumah. air sudah surut.");
      // Someone in danger is a no to it, on the way to a first report too.
      const danger = story("jangan, masih ada org kejebak", { lifeAtRisk: true });
      for (const from of [asked.draft, next(draft(placed), { kind: "cancel" }).draft]) {
        const no = next(from, danger);
        expect(no.question.kind).not.toBe("cancelConfirm");
        expect(no.notices).toContainEqual({ kind: "lifeLine" });
      }
      const overlay = { kind: "edit", groupId: "affected", done: [] } as const;
      const open = { ...asked.draft, content: { ...asked.draft.content, overlay } };
      expect(next(open, danger).draft.content.overlay).toEqual(overlay);
    });

    test("words that answer the question asked are its answer, not the story's", () => {
      const asking = holding({ ...held, displacedPeople: { state: "value", value: 5, origin: "boxEntry" } });
      const opened = next(asking, { kind: "editGroup", groupId: "displacement" });
      const told = next(opened.draft, story("belum tahu"));
      expect(told.draft.content.states.displacedPeople).toMatchObject({ state: "confirmedUnknown" });
      expect(noteOf(told)).toBe("Air masuk rumah.");
    });
  });

  describe("words of a danger", () => {
    const cry = story("tolong, kami masih di atap", { lifeAtRisk: true });

    test("join the story, so they can be sent though they change no answer", () => {
      const told = next(holding({ ...base, chronology }), cry);
      expect(told.question).toEqual({ kind: "summary" });
      expect(told.notices).toContainEqual({ kind: "lifeLine" });
      expect(told.draft.content.lifeHeard).toBe(true);
      expect(told.draft.content.states.chronology).toMatchObject({
        origin: "tappedOption",
        value: { steps: [["houses"]], note: "Air masuk rumah. tolong, kami masih di atap." },
      });
      expect(told.draft.content.states.chronology).not.toHaveProperty("quote");
    });

    test("are the story where there is none yet, of a kind that is known or not", () => {
      for (const states of [base, placed, { ...base, chronology: unknown }]) {
        const told = next(holding(states), cry);
        expect(told.draft.content.states.chronology).toEqual({
          state: "value",
          value: {
            steps: [],
            otherText: {},
            note: "tolong, kami masih di atap.",
            text: "tolong, kami masih di atap.",
          },
          origin: "quote",
          quote: "tolong, kami masih di atap.",
        });
      }
    });

    test("start no story in the review of an emergency not sent yet, which has none", () => {
      for (const followUpOf of [null, undefined]) {
        const content = {
          ...followUp.content,
          states: base,
          followUp: followUpOf,
          emergency: { victims: "no" as const },
        };
        const told = next({ ...followUp, content }, cry);
        expect(told.draft.content.states).toEqual(base);
        expect(told.draft.content.lifeHeard).toBe(true);
      }
    });
  });
});
