import { describe, expect, test } from "vitest";
import type { Question } from "./content";
import { draftKind, FLOW_STEPS, flowOf, stepOf } from "./steps";

const PLACE: Question = { kind: "place" };
const ROWS: readonly [Question, string][] = [
  [{ kind: "place" }, "place"],
  [{ kind: "placeConfirm" }, "place"],
  [{ kind: "neighbourhood" }, "place"],
  [{ kind: "sameEvent" }, "place"],
  [{ kind: "choice", fieldId: "hazardType" }, "hazard"],
  [{ kind: "choice", fieldId: "hazardSubtype" }, "hazard"],
  [{ kind: "quakePick" }, "hazard"],
  [{ kind: "chronologyStep", step: 2 }, "story"],
  [{ kind: "chronologyCheck" }, "story"],
  [{ kind: "chronologyReview" }, "story"],
  [{ kind: "eventTime" }, "story"],
  [{ kind: "emergencyVictims" }, "victims"],
  [{ kind: "choice", fieldId: "waterDepth" }, "victims"],
  [{ kind: "multiChoice", fieldId: "needs" }, "victims"],
  [{ kind: "numberForm", groupId: "victims", fieldIds: [] }, "victims"],
  [{ kind: "textQuestion", fieldId: "affectedUnits" }, "victims"],
  [{ kind: "photos" }, "send"],
  [{ kind: "summary" }, "send"],
] as unknown as readonly [Question, string][];

describe("the step of a draft", () => {
  test("a report counts six steps, each question in its own", () => {
    for (const [question, key] of ROWS) {
      const steps: readonly string[] = FLOW_STEPS.report;
      expect(stepOf("report", question, PLACE), question.kind).toEqual({ key, n: steps.indexOf(key) + 1, total: 6 });
    }
  });

  test("an emergency counts five with identity first; what it asks of the event counts with its victims", () => {
    expect(FLOW_STEPS.emergency).toEqual(["identity", "place", "hazard", "victims", "send"]);
    expect(stepOf("emergency", { kind: "place" }, PLACE)).toEqual({ key: "place", n: 2, total: 5 });
    expect(stepOf("emergency", { kind: "quakePick" }, PLACE)).toEqual({ key: "hazard", n: 3, total: 5 });
    expect(stepOf("emergency", { kind: "eventTime" }, PLACE)).toEqual({ key: "victims", n: 4, total: 5 });
    expect(stepOf("emergency", { kind: "emergencyVictims" }, PLACE)).toEqual({ key: "victims", n: 4, total: 5 });
    expect(stepOf("emergency", { kind: "summary" }, PLACE)).toEqual({ key: "send", n: 5, total: 5 });
    // Every question that is not a report's story keeps its own step in an emergency too.
    for (const [question, key] of ROWS) {
      const steps: readonly string[] = FLOW_STEPS.emergency;
      const shown = key === "story" ? "victims" : key;
      expect(stepOf("emergency", question, PLACE), question.kind).toEqual({
        key: shown,
        n: steps.indexOf(shown) + 1,
        total: 5,
      });
    }
  });

  test("a cancel question keeps the step under it, and news has none", () => {
    expect(stepOf("report", { kind: "cancelConfirm" }, { kind: "summary" })).toEqual({ key: "send", n: 6, total: 6 });
    expect(stepOf("report", { kind: "cancelConfirm" }, PLACE)).toEqual({ key: "place", n: 2, total: 6 });
    expect(stepOf("news", { kind: "summary" }, PLACE)).toBeNull();
  });

  test("the flow is news when it adds to a report, an emergency when it holds one, else a report", () => {
    const followUp = { ticketNumber: "LA-1" } as never;
    expect(flowOf({ followUp, emergency: { victims: null } })).toBe("news");
    expect(flowOf({ emergency: { victims: null } })).toBe("emergency");
    expect(flowOf({ emergency: null })).toBe("report");
    expect(flowOf({})).toBe("report");
    expect([draftKind("LA-1", true), draftKind(null, true), draftKind(null, false)]).toEqual([
      "news",
      "emergency",
      "report",
    ]);
  });
});
