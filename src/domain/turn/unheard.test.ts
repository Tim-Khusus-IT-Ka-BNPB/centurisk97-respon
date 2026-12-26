import { describe, expect, test } from "vitest";
import { chat, count, newsOf, rings, start, summaryOf, type Told, told } from "../../testing/danger";
import { draft, next, placed, story } from "../../testing/turn";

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
