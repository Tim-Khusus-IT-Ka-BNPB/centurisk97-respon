import { describe, expect, test } from "vitest";
import type { FieldState, FieldStates } from "../fieldState";
import { type AnswerContext, applyAnswer, type CardAnswer } from "./answer";
import { type DraftContent, EMPTY_CONTENT, type Question } from "./content";

const NOW = Date.parse("2026-11-23T03:00:00.000Z");
const context: AnswerContext = {
  nowMs: NOW,
  zone: "WIB",
  reporter: { name: "Uji Satu", number: "+6280000000001" },
  phraseOf: (key) => `phrase ${key.split(".").slice(-2, -1)[0]}`,
  takenCount: 0,
};
const with_ = (states: FieldStates, extra: Partial<DraftContent> = {}): DraftContent => ({
  ...EMPTY_CONTENT,
  states,
  ...extra,
});
const answer = (optionIds: string[] = [], values: Record<string, string> = {}): CardAnswer => ({ optionIds, values });
const apply = (question: Question, given: CardAnswer, content: DraftContent = EMPTY_CONTENT) =>
  applyAnswer(question, given, content, context);
const states = (result: ReturnType<typeof apply>) => (result.kind === "applied" ? result.content.states : null);

describe("number forms", () => {
  const victims = { kind: "numberForm", groupId: "victims", fieldIds: ["dead", "missing", "injured"] } as const;
  test("0 is a none, a count a value, empty not yet known, belum tahu not known, tidak ada a none", () => {
    const result = apply(victims, answer([], { dead: "0", missing: "", injured: "12" }));
    expect(result).toEqual({
      kind: "applied",
      content: with_({
        dead: { state: "none", origin: "boxEntry" },
        missing: { state: "notYetKnown" },
        injured: { state: "value", value: 12, origin: "boxEntry" },
      }),
    });
    for (const typed of ["belum tahu juga", "saya belum tahu", "nihil sekali", "2 tidak ada"])
      expect(apply(victims, answer([], { dead: typed })).kind, typed).toBe("invalid");
    expect(states(apply(victims, answer([], { dead: "Belum tahu", missing: "tidak ada" })))).toMatchObject({
      dead: { state: "confirmedUnknown", origin: "boxEntry" },
      missing: { state: "none", origin: "boxEntry" },
    });
  });

  test("the form buttons settle empty boxes only, and keep a box already filled from words", () => {
    const told = with_({
      dead: { state: "none", origin: "quote", quote: "tidak ada korban jiwa" },
      missing: { state: "value", value: 2, origin: "quote", quote: "dua hilang" },
    });
    const cleared = apply(victims, answer([], {}), told);
    expect(states(cleared)?.dead).toEqual({ state: "notYetKnown" });
    const none = apply(victims, answer(["allNone"], { injured: "3" }), told);
    expect(states(none)).toEqual({
      dead: { state: "none", origin: "quote", quote: "tidak ada korban jiwa" },
      missing: { state: "value", value: 2, origin: "quote", quote: "dua hilang" },
      injured: { state: "value", value: 3, origin: "boxEntry" },
    });
    const unknown = apply(victims, answer(["allUnknown"]), with_({ dead: { state: "notYetKnown" } }));
    expect(states(unknown)).toEqual({
      dead: { state: "confirmedUnknown", origin: "tappedOption" },
      missing: { state: "confirmedUnknown", origin: "tappedOption" },
      injured: { state: "confirmedUnknown", origin: "tappedOption" },
    });
    expect(
      states(apply(victims, answer(["allNone"]), with_({ dead: { state: "confirmedUnknown", origin: "boxEntry" } })))
        ?.dead,
    ).toEqual({ state: "none", origin: "tappedOption" });
  });

  test("a form button pressed with no box left empty is for what they hold", () => {
    const told = with_({ dead: { state: "value", value: 2, origin: "quote", quote: "dua meninggal" } });
    const filled = { dead: "2", missing: "0", injured: "ada" };
    const every = (state: FieldState) => ({ dead: state, missing: state, injured: state });
    expect(states(apply(victims, answer(["allNone"], filled), told))).toEqual(
      every({ state: "none", origin: "tappedOption" }),
    );
    expect(states(apply(victims, answer(["allUnknown"], filled), told))).toEqual(
      every({ state: "confirmedUnknown", origin: "tappedOption" }),
    );
    // One left empty, or only spaces in it, and it settles that one.
    expect(states(apply(victims, answer(["allNone"], { ...filled, injured: " " }), told))).toMatchObject({
      dead: { state: "value", value: 2 },
      injured: { state: "none", origin: "tappedOption" },
    });
    expect(apply(victims, answer([], filled), told).kind).toBe("invalid");
  });

  test("ada, a fraction and a count over the maximum are refused naming each box; buttons other than the two are stale", () => {
    expect(apply(victims, answer([], { dead: "ada", missing: "1,5", injured: "1000001" }))).toEqual({
      kind: "invalid",
      errors: [
        { fieldId: "dead", rule: "countNeeded", params: { label: "field.dead.label", max: 100_000 } },
        { fieldId: "missing", rule: "wholeNumber", params: { label: "field.missing.label", max: 100_000 } },
        { fieldId: "injured", rule: "tooLarge", params: { label: "field.injured.label", max: 1_000_000 } },
      ],
    });
    expect(apply(victims, answer(["allNone", "allUnknown"]))).toEqual({ kind: "stale" });
    expect(apply(victims, answer(["send"]))).toEqual({ kind: "stale" });
  });
});

describe("text questions", () => {
  const shelters = { kind: "textQuestion", fieldId: "shelters" } as const;
  test("words are masked and stored as typed; Tidak tahu, belum tahu and tidak ada are their states", () => {
    expect(states(apply(shelters, answer([], { shelters: "  masjid  dekat rumah Uji Satu " })))?.shelters).toEqual({
      state: "value",
      value: "masjid dekat rumah [nama pelapor]",
      origin: "boxEntry",
    });
    expect(states(apply(shelters, answer(["unknown"])))?.shelters).toEqual({
      state: "confirmedUnknown",
      origin: "tappedOption",
    });
    expect(states(apply(shelters, answer([], { shelters: "belum diketahui" })))?.shelters).toEqual({
      state: "confirmedUnknown",
      origin: "boxEntry",
    });
    expect(states(apply(shelters, answer([], { shelters: "Tidak ada" })))?.shelters).toEqual({
      state: "none",
      origin: "boxEntry",
    });
    // Tidak tahu takes back the words the box was drawn with, not words just typed.
    const drawn = with_({ shelters: { state: "value", value: "masjid", origin: "quote", quote: "masjid" } });
    const unknown = { state: "confirmedUnknown", origin: "tappedOption" };
    expect(states(apply(shelters, answer(["unknown"], { shelters: "masjid " }), drawn))?.shelters).toEqual(unknown);
    expect(states(apply(shelters, answer(["unknown"], { shelters: " " }), drawn))?.shelters).toEqual(unknown);
    for (const before of [drawn, with_({}), with_({ shelters: { state: "notYetKnown" } })])
      expect(states(apply(shelters, answer(["unknown"], { shelters: "balai desa" }), before))?.shelters).toEqual({
        state: "value",
        value: "balai desa",
        origin: "boxEntry",
      });
    expect(apply(shelters, answer(["unknown", "x"]))).toEqual({ kind: "stale" });
    expect(apply(shelters, answer(["x"]))).toEqual({ kind: "stale" });
  });

  test("300 characters pass, 301 are refused with the length; empty stays not yet known", () => {
    expect(states(apply(shelters, answer([], { shelters: "a".repeat(300) })))?.shelters).toMatchObject({
      state: "value",
    });
    expect(apply(shelters, answer([], { shelters: "a".repeat(301) }))).toEqual({
      kind: "invalid",
      errors: [
        { fieldId: "shelters", rule: "text.tooLong", params: { label: "field.shelters.label", length: 301, max: 300 } },
      ],
    });
    for (const typed of [undefined, " "])
      expect(apply(shelters, answer([], typed === undefined ? {} : { shelters: typed }))).toEqual({
        kind: "applied",
        content: with_({ shelters: { state: "notYetKnown" } }),
      });
  });
});

describe("event time", () => {
  const time = { kind: "eventTime" } as const;
  const stored = (given: CardAnswer, zone: AnswerContext["zone"] = "WIB") => {
    const result = applyAnswer(time, given, EMPTY_CONTENT, { ...context, zone }, null);
    return result.kind === "applied" ? result.content.states.eventTime : result;
  };
  test("today, yesterday and another date, each with or without a typed hour, in the zone of the place", () => {
    expect(stored(answer(["today"]))).toEqual({
      state: "value",
      value: { kind: "dateOnly", localDate: "2026-11-23", zone: "WIB" },
      origin: "tappedOption",
    });
    expect(stored(answer(["today"], { hour: " 09.05 " }))).toMatchObject({ value: { localTime: "09:05" } });
    expect(stored(answer(["yesterday"], { hour: "23.00" }))).toMatchObject({ value: { localTime: "23:00" } });
    expect(stored(answer(["yesterday"], { hour: "9.05" }), "WIT")).toEqual({
      state: "value",
      value: { kind: "dateTime", localDate: "2026-11-22", localTime: "09:05", zone: "WIT" },
      origin: "boxEntry",
    });
    expect(stored(answer(["otherDate"], { date: " 2026-11-20 ", hour: "" }))).toEqual({
      state: "value",
      value: { kind: "dateOnly", localDate: "2026-11-20", zone: "WIB" },
      origin: "boxEntry",
    });
    expect(stored(answer(["today", "hourUnknown"], { hour: "23:59", date: "2020-01-01" }))).toEqual({
      state: "value",
      value: { kind: "dateOnly", localDate: "2026-11-23", zone: "WIB" },
      origin: "tappedOption",
    });
    expect(stored(answer(["olderThan30Days"], { date: "x", hour: "y" }))).toEqual({
      state: "value",
      value: { kind: "olderThan30Days" },
      origin: "tappedOption",
    });
  });

  test("today and yesterday are of the day the card was drawn on, pressed just past midnight too", () => {
    const local = (text: string) => Date.parse(`${text}:00+07:00`);
    const pressed = (option: string, drawn: string, now: string, hour = "") => {
      const at = { ...context, nowMs: local(now), drawnMs: local(drawn) };
      const result = applyAnswer(time, answer([option], { hour }), EMPTY_CONTENT, at, null);
      const { eventTime } = states(result) as { eventTime: { value: { localDate: string } } };
      return eventTime.value.localDate;
    };
    expect(pressed("today", "2026-11-22T23:59", "2026-11-23T00:01")).toBe("2026-11-22");
    expect(pressed("today", "2026-11-22T23:59", "2026-11-23T00:01", "23.50")).toBe("2026-11-22");
    expect(pressed("yesterday", "2026-11-22T23:59", "2026-11-23T00:01")).toBe("2026-11-21");
    expect(pressed("today", "2026-11-22T23:59", "2026-11-23T00:59")).toBe("2026-11-22");
    // An hour that has come since is of the day it was pressed on, and one still to come is of the day before.
    expect(pressed("today", "2026-11-22T23:50", "2026-11-23T00:31", "00.20")).toBe("2026-11-23");
    expect(pressed("today", "2026-11-22T23:50", "2026-11-23T00:31", "0.31")).toBe("2026-11-23");
    expect(pressed("today", "2026-11-22T23:50", "2026-11-23T00:31", "00.32")).toBe("2026-11-22");
    expect(pressed("yesterday", "2026-11-22T23:50", "2026-11-23T00:31", "00.20")).toBe("2026-11-21");
    // Left open overnight, it is read in the morning.
    expect(pressed("today", "2026-11-22T23:59", "2026-11-23T01:00")).toBe("2026-11-23");
    expect(pressed("yesterday", "2026-11-22T21:00", "2026-11-23T06:00")).toBe("2026-11-22");
  });

  test("no date, a bad date, a bad hour, the future and over 30 days are refused at their field", () => {
    const error = (fieldId: string, rule: string, label: string) => ({
      kind: "invalid",
      errors: [{ fieldId, rule, params: { label } }],
    });
    expect(stored(answer([]))).toEqual(error("date", "time.dateRequired", "card.timeCard.date"));
    expect(stored(answer(["otherDate"], { date: " " }))).toEqual(
      error("date", "time.dateRequired", "card.timeCard.date"),
    );
    expect(stored(answer(["otherDate"]))).toEqual(error("date", "time.dateRequired", "card.timeCard.date"));
    expect(stored(answer(["otherDate"], { date: "2026-02-30" }))).toEqual(
      error("date", "time.dateRequired", "card.timeCard.date"),
    );
    expect(stored(answer([], { date: "2026-11-20" }))).toEqual(
      error("date", "time.dateRequired", "card.timeCard.date"),
    );
    for (const hour of ["24.00", "10.60", "1000", "x", "10.30x", "x10.30"])
      expect(stored(answer(["today"], { hour }))).toEqual(error("hour", "time.hourFormat", "card.timeCard.hour"));
    expect(stored(answer(["today"], { hour: "10.11" }))).toEqual(error("date", "time.inFuture", "card.timeCard.date"));
    expect(stored(answer(["today"], { hour: "10.10" }))).toMatchObject({ state: "value" });
    expect(stored(answer(["otherDate"], { date: "2026-10-23", hour: "09.59" }))).toEqual(
      error("date", "time.tooOld", "card.timeCard.date"),
    );
    expect(stored(answer(["otherDate"], { date: "2026-10-24", hour: "10.00" }))).toMatchObject({ state: "value" });
    expect(stored(answer(["later"]))).toEqual({ kind: "stale" });
  });
});
