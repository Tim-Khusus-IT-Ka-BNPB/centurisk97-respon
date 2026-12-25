import { describe, expect, test } from "vitest";
import { asSentence, chronologyText, joinChronology, stepSentence } from "./sentence";

const phraseOf = (key: string) => {
  const parts = key.split(".");
  if (parts.at(-1) === "prefix") return "Genangan merendam";
  const id = parts.at(-2) as string;
  return id === "homes" ? "dan menghanguskan rumah tinggal." : `Frasa ${id}`;
};

describe("joining the chronology", () => {
  test("a sentence in lower case continues the one before, any other starts a new one, and it ends with a stop", () => {
    expect(joinChronology([])).toBe("");
    expect(joinChronology(["Kebakaran diduga dari kompor", "dan menghanguskan rumah tinggal."])).toBe(
      "Kebakaran diduga dari kompor dan menghanguskan rumah tinggal.",
    );
    expect(joinChronology(["Api muncul.", "dan menjalar"])).toBe("Api muncul dan menjalar.");
    expect(joinChronology(["Api muncul", "Asap tebal"])).toBe("Api muncul. Asap tebal.");
    expect(joinChronology(["Api muncul!", "Asap tebal?"])).toBe("Api muncul! Asap tebal?");
    expect(joinChronology(["Api muncul?", "Asap tebal"])).toBe("Api muncul? Asap tebal.");
    expect(joinChronology(["Ébranlé", "écrit"])).toBe("Ébranlé écrit.");
  });
});

describe("one step's sentence", () => {
  const answers = (steps: string[][], otherText: Record<number, string> = {}) => ({ steps, otherText });
  test("a single step is its phrase; a silent answer adds nothing", () => {
    expect(stepSentence("flood", 0, answers([["heavyRain"]]), phraseOf)).toBe("Frasa heavyRain");
    expect(stepSentence("flood", 0, answers([["heavyRain"]]), (key) => key)).toBe(
      "chronology.flood.step1.option.heavyRain.phrase",
    );
    expect(stepSentence("flood", 1, answers([["x"], ["unknown"]]), phraseOf)).toBeNull();
    expect(stepSentence("other", 0, answers([["x"]]), phraseOf)).toBeNull();
  });

  test("a multiple step is its prefix and the phrases, a typed Lainnya joined in lower case", () => {
    expect(
      stepSentence("flood", 2, answers([["a"], ["b"], ["homes", "roads", "other"]], { 2: "Lapangan bola" }), phraseOf),
    ).toBe("Genangan merendam dan menghanguskan rumah tinggal., Frasa roads, lapangan bola.");
    expect(stepSentence("flood", 2, answers([["a"], ["b"], ["other"]]), phraseOf)).toBeNull();
    expect(stepSentence("flood", 2, answers([["a"], ["b"], ["nope"]]), phraseOf)).toBeNull();
  });

  test("the whole chronology ends with the reporter's note", () => {
    expect(
      chronologyText("buildingFire", answers([["sawSmoke"], ["unknown"], ["homes"]]), "Ada tabung gas", phraseOf),
    ).toBe("Frasa sawSmoke. Frasa unknown dan menghanguskan rumah tinggal. Ada tabung gas.");
    expect(chronologyText("flood", answers([]), null, phraseOf)).toBe("");
    // A note in lower case is the reporter's own sentence, not the step's going on.
    expect(chronologyText("flood", answers([["heavyRain"]]), "air dari sungai", phraseOf)).toBe(
      "Frasa heavyRain. air dari sungai.",
    );
    expect(chronologyText("flood", answers([]), "air dari sungai!", phraseOf)).toBe("air dari sungai!");
    expect(chronologyText("flood", answers([["heavyRain"], ["unknown"], ["roads"]]), null, phraseOf)).toBe(
      "Frasa heavyRain. Genangan merendam Frasa roads.",
    );
  });

  test("two steps that end in the same sentence say it once", () => {
    const same = (key: string) => {
      const id = key.split(".").at(-2) as string;
      return id === "stillOngoing" || id === "stillBad" ? "Masih berlangsung." : `Frasa ${id}.`;
    };
    const steps = [["unknown"], ["whirlwind"], ["stillOngoing"], ["unknown"], ["unknown"], ["stillBad"]];
    expect(chronologyText("extremeWeather", answers(steps), null, same)).toBe("Frasa whirlwind. Masih berlangsung.");
  });
});

describe("a message as a sentence", () => {
  test("ends with its own stop, or a full stop in place of a trailing comma", () => {
    expect(asSentence("air naik")).toBe("air naik.");
    expect(asSentence("air naik!")).toBe("air naik!");
    expect(asSentence("air naik?")).toBe("air naik?");
    expect(asSentence("air naik.")).toBe("air naik.");
    expect(asSentence("hujan deras, ")).toBe("hujan deras.");
    // One already ended keeps its one stop, whatever stands after it.
    expect(asSentence("air naik. ")).toBe("air naik.");
    expect(asSentence("air naik!,")).toBe("air naik!");
    expect(asSentence("hujan deras;")).toBe("hujan deras.");
    expect(asSentence("hujan deras:")).toBe("hujan deras.");
  });
});
