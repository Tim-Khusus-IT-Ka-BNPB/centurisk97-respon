import { describe, expect, test } from "vitest";
import { chat, count, newsOf, option, rings, start, summaryOf, type Told, told } from "../../testing/danger";
import { draft, next, placed, run, story, tapped, unknown } from "../../testing/turn";
import { currentQuestion } from "./engine";

// People in danger whom no figure, no topic and no missing day may leave unheard.

describe("someone dead or missing whom the SI counts in words that hold no figure", () => {
  const nobody: Told = ["ga ada yang meninggal alhamdulillah", { fields: { dead: count(0, "ga ada yang meninggal") } }];
  test.each([
    ["innalillahi pak, bapak saya udah ga ada", "dead"],
    ["tetangga saya juga ga ketolong pak", "dead"],
    ["pak kabar duka, nenek saya sudah berpulang tadi subuh di pengungsian kedinginan", "dead"],
    ["ada bayi juga yang ga ketolong pak barusan", "dead"],
    ["adek saya belom keliatan dari tadi pak", "missing"],
  ] as const)("%s: it rings at once, with 112, and no figure is made up", (words, id) => {
    for (const from of [start, draft(placed), summaryOf(chat(nobody)), newsOf(chat())]) {
      const { draft: after, notices } = next(from, story(words, { uncounted: [id] }));
      expect(rings(after.content)).toBe(true);
      expect(after.content.lifeHeard).toBe(true);
      expect(notices).toContainEqual({ kind: "lifeLine" });
      expect(after.content.states[id]?.state).not.toBe("value");
      expect(JSON.stringify([after.content.told, after.content.states.chronology])).toContain(words);
    }
  });

  test("found, and dead: nobody says that none is missing", () => {
    const from = summaryOf(chat(["3 orang hilang", { fields: { missing: count(3, "3 orang hilang") } }]));
    const found: Told = ["udah ketemu pak, udah berpulang", { uncounted: ["dead"] }];
    expect(told(from, found).states.missing).toMatchObject({ value: 3 });
  });
});

describe("a cry typed at the time card with an hour and no day", () => {
  const atTime = draft({ ...placed, hazardType: tapped("flood"), hazardSubtype: tapped("riverOverflow") });
  const from = draft({ ...atTime.content.states, chronology: unknown });
  test.each([
    "anak saya hanyut jam 4 sore",
    "tolong pak kami di atap dari jam 2 siang",
    "suami saya belum pulang dari jam 8 malam",
    "ibu saya kejebak di rumah dari jam 3",
    "2 orang hilang sejak hari minggu",
    "kami terjebak sudah 2 hari, besok makanan habis",
  ])("%s: it rings, its words are kept, and the day is asked", (words) => {
    expect(currentQuestion(from)).toEqual({ kind: "eventTime" });
    for (const read of [{ lifeAtRisk: true }, { lifeAtRisk: true, fields: { victims: option("yes", words) } }, {}]) {
      const { draft: after, question, notices } = next(from, story(words, read));
      expect(question).toEqual({ kind: "eventTime" });
      expect(after.content.told).toEqual([words]);
      if (read.lifeAtRisk) expect(rings(after.content)).toBe(true);
      if (read.lifeAtRisk) expect(notices).toContainEqual({ kind: "lifeLine" });
    }
  });

  test("with nothing but an hour in it, it is still told that the day is missing, unless a danger was read", () => {
    for (const words of [
      "jam 4 sore",
      "kira kira jam 4 sore pak",
      "kayaknya sih jam 4an sore",
      "mungkin sekitar jam 4 sore",
    ])
      expect(run(from, story(words)), words).toMatchObject({ kind: "invalid" });
    const md = "md 2 jam 4";
    for (const read of [{ lifeAtRisk: true }, { uncounted: ["dead"] }, { fields: { dead: count(2, "md 2") } }] as const)
      expect(rings(next(from, story(md, read)).draft.content)).toBe(true);
  });
});

describe("a danger the SI hears in a message it calls something else", () => {
  test.each([
    ["anak ambo dibao aia", "anak saya dibawa air"],
    ["ambo jo anak di ateh atok", "saya dan anak di atas atap"],
    ["tulung", "tolong"],
  ])("%s: it rings, and its words are kept", (words, indonesian) => {
    for (const topic of ["offTopic", "dataRequest", "steering"] as const)
      for (const read of [{ lifeAtRisk: true }, { uncounted: ["missing"] }] as const)
        for (const place of [draft({}, { state: "place" }), start, summaryOf(chat())]) {
          const { draft: after, notices } = next(place, story(words, { topic, indonesian, ...read }));
          expect(rings(after.content)).toBe(true);
          expect(after.content.told).toEqual([words]);
          expect(notices).toContainEqual({ kind: "lifeLine" });
          expect(notices).not.toContainEqual(expect.objectContaining({ kind: "refusal" }));
          // With nobody in danger it is refused as before.
          const refused = next(place, story(words, { topic, indonesian }));
          expect(refused.notices).toContainEqual(expect.objectContaining({ kind: "refusal" }));
        }
  });
});
