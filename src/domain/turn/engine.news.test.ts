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
    expect(answeredFor(asking, more)).toBe(held);
    // Unless the words say they put something right.
    expect(answeredFor(asking, "koreksi: dua orang meninggal")).toEqual({ hazardType });
    const opened = { ...news, states: { ...held, victims: tapped("yes") } };
    expect(answeredFor(opened, more)).toBe(opened.states);
  });

  describe("words of a danger", () => {
    const cry = story("tolong, kami masih di atap", { lifeAtRisk: true });
    const chronology: FieldState = {
      state: "value",
      value: { steps: [["houses"]], otherText: {}, note: "Air masuk rumah.", text: "Air masuk rumah." },
      origin: "tappedOption",
    };
    const holding = (states: FieldStates): TurnDraft => ({
      ...followUp,
      content: followUpContent({ ticketNumber: "LA-251126-01", base: states, photosLeft: 4 }),
    });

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

    test("are no part of it where none is in danger, or in the review of a report not sent yet", () => {
      const calm = next(holding({ ...base, chronology }), story("air sudah surut"));
      expect(calm.draft.content.states.chronology).toEqual(chronology);
      const review = { ...followUp, content: { ...followUp.content, states: { ...base, chronology }, followUp: null } };
      for (const followUpOf of [null, undefined]) {
        const content = { ...review.content, followUp: followUpOf, emergency: { victims: "no" as const } };
        const told = next({ ...review, content }, cry);
        expect(told.draft.content.states.chronology).toEqual(chronology);
        expect(told.draft.content.lifeHeard).toBe(true);
      }
    });
  });
});
