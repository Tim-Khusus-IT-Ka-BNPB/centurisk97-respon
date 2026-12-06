import { describe, expect, test } from "vitest";
import { ALARMS, alarmOf, slideSigns } from "./alarm";
import type { FieldState, FieldStates } from "./fieldState";
import type { Reading } from "./level";

const value = (one: unknown): FieldState => ({ state: "value", value: one, origin: "tappedOption" }) as FieldState;
const steps = (...ids: string[]) => value({ steps: [ids], otherText: {}, note: null, text: "" });
const slide = (over: FieldStates = {}): FieldStates => ({ hazardType: value("landslide"), ...over });
const told = { lifeAtRisk: false, place: "searched", otherReporters: 0 } as const;
const clear: Reading = {
  guideline: 3,
  reading: "noGroundForDoubt",
  junk: null,
  grounds: [],
  addressesReader: false,
  corrections: [],
  eventAge: "notSaid",
  cannotJudge: null,
  quotes: [],
  dropped: [],
};
const joke: Reading = { ...clear, reading: "notAReport", junk: "joke" };

describe("cracks or rumbling", () => {
  test("are signs when nothing has come down", () => {
    expect(slideSigns(slide())).toBe(false);
    for (const id of ["newCracks", "rumblingFromSlope", "otherSlopesCracked", "newCracksNotMoving"])
      expect(slideSigns(slide({ chronology: steps(id) })), id).toBe(true);
    // Beside other answers, and not when nothing is answered.
    expect(slideSigns(slide({ chronology: steps("heavyRainToday", "newCracks", "stopped") }))).toBe(true);
    expect(slideSigns(slide({ chronology: steps() }))).toBe(false);
    for (const id of ["springChanged", "stopped", "heavyRainToday", "slowCreep"])
      expect(slideSigns(slide({ chronology: steps(id) })), id).toBe(false);
    expect(slideSigns(slide({ hazardSubtype: value("slowCreep") }))).toBe(true);
    expect(slideSigns(slide({ hazardSubtype: value("unknown"), chronology: steps("newCracks") }))).toBe(true);
    expect(
      slideSigns(
        slide({ hazardSubtype: { state: "confirmedUnknown", origin: "tappedOption" }, chronology: steps("newCracks") }),
      ),
    ).toBe(true);
  });

  test("before a slide that came down are none of their own", () => {
    for (const id of ["suddenCollapse", "mudFlow", "sinking", "houses", "roads", "farmland", "smallFurtherSlides"]) {
      expect(slideSigns(slide({ chronology: steps("newCracks", id) })), id).toBe(false);
      expect(slideSigns(slide({ hazardSubtype: value("slowCreep"), chronology: steps(id) })), id).toBe(false);
    }
    for (const subtype of ["slide", "rockfall", "debrisFlow"]) {
      expect(slideSigns(slide({ hazardSubtype: value(subtype), chronology: steps("newCracks") })), subtype).toBe(false);
      // Told in so many words that nothing moves yet, it is a sign all the same.
      expect(slideSigns(slide({ hazardSubtype: value(subtype), chronology: steps("newCracksNotMoving") }))).toBe(true);
    }
  });
});

describe("why a report rings", () => {
  test("a life at risk first, whatever the AI thinks", () => {
    const risk = { ...told, lifeAtRisk: true };
    expect(alarmOf(slide({ chronology: steps("newCracksNotMoving") }), { ...risk, place: "gps" }, null)).toBe(
      "lifeAtRisk",
    );
    expect(alarmOf(slide(), { ...risk }, joke)).toBe("lifeAtRisk");
  });

  test("signs, then a phone's own reading of the place, then another phone", () => {
    const signs = slide({ chronology: steps("newCracksNotMoving") });
    expect(alarmOf(signs, { ...told, place: "gps", otherReporters: 1 }, null)).toBe("signs");
    expect(alarmOf(slide(), { ...told, place: "gps", otherReporters: 1 }, null)).toBe("gps");
    expect(alarmOf(slide(), { ...told, otherReporters: 1 }, null)).toBe("phones");
    expect(alarmOf(slide(), told, null)).toBeNull();
    expect(alarmOf(slide(), { ...told, place: "doubted" }, null)).toBeNull();
  });

  test("words the AI reads as no report, or with a ground for doubt, do not ring; the rest do", () => {
    const signs = slide({ chronology: steps("newCracksNotMoving") });
    const doubted: Reading = { ...clear, reading: "groundForDoubt", grounds: ["notADisaster"] };
    for (const states of [signs, slide()])
      for (const reading of [joke, doubted])
        expect(alarmOf(states, { ...told, place: "gps", otherReporters: 2 }, reading)).toBeNull();
    const noted: Reading = { ...clear, corrections: ["hazardDiffers"] };
    const unread: Reading = { ...clear, reading: "cannotJudge", cannotJudge: "unreadable" };
    for (const reading of [clear, noted, unread])
      expect(alarmOf(slide(), { ...told, place: "gps" }, reading)).toBe("gps");
  });

  test("every other kind rings for a life at risk, and for nothing less", () => {
    for (const kind of ["flood", "earthquake", "buildingFire", "forestFire", "extremeWeather", "drought", "other"]) {
      const states: FieldStates = { hazardType: value(kind), chronology: steps("newCracksNotMoving") };
      expect(alarmOf(states, { ...told, lifeAtRisk: true }, joke), kind).toBe("lifeAtRisk");
      expect(alarmOf(states, { ...told, place: "gps", otherReporters: 2 }, null), kind).toBeNull();
    }
    expect(alarmOf({}, { ...told, place: "gps" }, null)).toBeNull();
    expect(ALARMS).toEqual(["lifeAtRisk", "signs", "gps", "phones"]);
  });
});
