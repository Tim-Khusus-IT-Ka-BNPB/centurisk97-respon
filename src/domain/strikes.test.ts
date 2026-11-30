import { describe, expect, test } from "vitest";
import type { Extraction } from "./extraction";
import { LIMITS } from "./limits";
import type { MaskedText } from "./masking";
import {
  BLOCK_MS,
  blockEnds,
  countedFrom,
  REPEAT_BLOCK_MS,
  REPEAT_WITHIN_MS,
  STRIKE_WINDOW_MS,
  STRIKES_TO_BLOCK,
  strikeReason,
  strikeStep,
  strikeSubject,
  WARNINGS,
} from "./strikes";
import { DAY_MS } from "./time";

describe("strikes", () => {
  test("rules as agreed: three warnings, the fourth strike within a day blocks for a day, a week when repeated", () => {
    expect({ STRIKES_TO_BLOCK, WARNINGS, STRIKE_WINDOW_MS, BLOCK_MS, REPEAT_WITHIN_MS, REPEAT_BLOCK_MS }).toEqual({
      STRIKES_TO_BLOCK: 4,
      WARNINGS: 3,
      STRIKE_WINDOW_MS: DAY_MS,
      BLOCK_MS: DAY_MS,
      REPEAT_WITHIN_MS: 7 * DAY_MS,
      REPEAT_BLOCK_MS: 7 * DAY_MS,
    });
    expect(LIMITS["chat.blocked"].max).toBe(WARNINGS);
  });

  test("a device is struck by its device; a signed-in account by its number", () => {
    expect(strikeSubject({ ownerSlot: "d-1", numberKey: "n-1" })).toEqual({ subject: "device", key: "d-1" });
    expect(strikeSubject({ ownerSlot: "session", numberKey: "n-1" })).toEqual({ subject: "number", key: "n-1" });
  });

  test("the first strike is a plain refusal, the next warn 1 and 2 of 3, the fourth and later block", () => {
    expect(strikeStep(1)).toEqual({ kind: "none" });
    expect(strikeStep(2)).toEqual({ kind: "warning", n: 1 });
    expect(strikeStep(3)).toEqual({ kind: "warning", n: 2 });
    expect(strikeStep(4)).toEqual({ kind: "block" });
    expect(strikeStep(5)).toEqual({ kind: "block" });
  });

  test("strikes count from a day back, or from the latest block when it began later", () => {
    const now = 10 * DAY_MS;
    expect(countedFrom(now, null)).toBe(9 * DAY_MS);
    expect(countedFrom(now, 9.5 * DAY_MS)).toBe(9.5 * DAY_MS);
    expect(countedFrom(now, 2 * DAY_MS)).toBe(9 * DAY_MS);
  });

  test("a block lasts a day, or a week when another began within the week before", () => {
    const now = 20 * DAY_MS;
    expect(blockEnds(now, null)).toEqual({ endsMs: now + DAY_MS, repeat: false });
    // Never blocked is no repeat, however early the clock.
    expect(blockEnds(DAY_MS, null)).toEqual({ endsMs: 2 * DAY_MS, repeat: false });
    expect(blockEnds(now, now - 7 * DAY_MS)).toEqual({ endsMs: now + 7 * DAY_MS, repeat: true });
    expect(blockEnds(now, now - 7 * DAY_MS - 1)).toEqual({ endsMs: now + DAY_MS, repeat: false });
  });

  test("a strike is a message code refused, or orders the model saw that the turn refused", () => {
    const refusal = [{ kind: "refusal", copyKey: "refusal.offTopic" }] as const;
    const story = (topic: Extraction["topic"]) =>
      ({ kind: "story", message: "x" as MaskedText, extraction: { topic } as Extraction }) as const;
    expect(strikeReason({ kind: "refused", topic: "dataRequest" }, [])).toBe("dataRequest");
    expect(strikeReason({ kind: "refused", topic: "offTopic" }, [])).toBe("offTopic");
    expect(strikeReason(story("steering"), refusal)).toBe("steering");
    // Orders with a checked value in them were not refused; chatter and data asks the model saw are no strike.
    expect(strikeReason(story("steering"), [])).toBeNull();
    expect(strikeReason(story("steering"), [{ kind: "refusal", copyKey: "refusal.dataRequest" }])).toBeNull();
    expect(strikeReason(story("steering"), [{ kind: "danger", copyKey: "refusal.offTopic" }])).toBeNull();
    expect(strikeReason(story("offTopic"), refusal)).toBeNull();
    expect(strikeReason({ kind: "back" }, refusal)).toBeNull();
  });
});
