import { describe, expect, test } from "vitest";
import { chat, count, newsOf, option, rings, summaryOf, type Told, told } from "../../testing/danger";
import { context, draft, nothing, said } from "../../testing/turn";
import type { Extraction } from "../extraction";
import type { TurnDraft } from "./engine";
import { applyStory } from "./freeText";

// A figure of those dead, missing or hurt goes down only by words that correct it.

const both: Told = [
  "2 orang meninggal 3 orang hilang",
  { fields: { dead: count(2, "2 orang meninggal"), missing: count(3, "3 orang hilang") } },
];
const places = (first: Told) => [
  draft(chat(first).states, {}, chat(first)),
  summaryOf(chat(first)),
  newsOf(chat(first)),
];

describe("fewer dead, missing or hurt than were told", () => {
  test.each([
    ["dead", "barusan 1 orang meninggal di rs", "1 orang meninggal"],
    ["dead", "yang luka tadi 1 meninggal", "1 meninggal"],
    ["dead", "malam ini 1 warga meninggal kedinginan", "1 warga meninggal"],
    ["dead", "ada seorang ibu meninggal kelelahan di pengungsian", "seorang ibu meninggal"],
    ["missing", "barusan 1 anak hilang di pasar", "1 anak hilang"],
    ["dead", "yang meninggal tinggal 1 belum dimakamkan", "yang meninggal tinggal 1"],
  ] as const)("%s, %s: the figure stands, it rings, and the words are kept", (id, words, quote) => {
    for (const from of places(both)) {
      const before = from.content.states[id];
      const after = told(from, [words, { fields: { [id]: count(1, quote) } }]);
      expect(after.states[id]).toEqual(before);
      expect(after).toMatchObject({ lifeHeard: true });
      expect(rings(after)).toBe(true);
      if (after.states.chronology) expect(JSON.stringify(after.states.chronology)).toContain(words);
    }
  });

  test("the words are kept however short, and the same figure said again rings no more", () => {
    const after = told(summaryOf(chat(both)), ["md 1", { fields: { dead: count(1, "md 1") } }]);
    expect(after.states.chronology).toMatchObject({ value: { note: expect.stringContaining("md 1") } });
    for (const from of [summaryOf(chat(both)), newsOf(chat(both))])
      expect(
        told(from, ["2 orang meninggal pak", { fields: { dead: count(2, "2 orang meninggal") } }]),
      ).not.toHaveProperty("lifeHeard");
  });

  test("those hurt too, and it rings only where the ones before did", () => {
    const hurt = "5 orang luka, 3 dirawat inap";
    const fields = { injured: count(5, "5 orang luka"), injuredInpatient: count(3, "3 dirawat inap") };
    const treated = { medicalHelp: option("handled", hurt) };
    const less = { injured: count(1, "1 lagi luka"), injuredInpatient: count(1, "1 dirawat") };
    for (const [first, isRinging] of [
      [[hurt, { fields }], true],
      [[hurt, { fields: { ...fields, ...treated } }], false],
    ] as const)
      for (const from of [draft(chat(first).states), summaryOf(chat(first)), newsOf(chat(first))]) {
        const after = told(from, ["ada anak 1 luka juga, 1 dirawat", { fields: less }]);
        expect(after.states).toMatchObject({ injured: { value: 5 }, injuredInpatient: { value: 3 } });
        expect(after.lifeHeard ?? false).toBe(isRinging);
      }
    // Those in hospital alone are no danger of their own.
    const roofed = newsOf(chat([hurt, { fields }]));
    const inpatient = told(roofed, ["1 orang dirawat", { fields: { injuredInpatient: count(1, "1 orang dirawat") } }]);
    expect(inpatient.states.injuredInpatient).toMatchObject({ value: 3 });
    expect(inpatient).not.toHaveProperty("lifeHeard");
  });

  test.each([
    ["dead", "ralat pak yang meninggal 1", true],
    ["dead", "eh salah, jam 5 bukan jam 6, yang meninggal 1", true],
    ["dead", "eh jam 5 bukan jam 6, barusan 1 orang meninggal", false],
    ["missing", "yang hilang tinggal 1 orang pak", true],
    ["missing", "sisa 1 yang hilang", true],
    ["missing", "sisanya 1 yang hilang", true],
    ["missing", "Tinggal seorang yang hilang", true],
    ["missing", "yang hilang tinggal sekitar 1 orang", true],
    ["missing", "1 hilang, tinggal 4 orang di rumah", false],
    ["missing", "hilang 1 yang tinggal di rt 1", false],
    ["missing", "hilang 1, tinggal bapak sama ibu di rt 1", false],
  ] as const)("%s, %s: it takes the place of the one told, %s", (id, words, isTaken) => {
    const read = { correction: /bukan|ralat/.test(words), fields: { [id]: count(1, words) } };
    for (const from of [summaryOf(chat(both)), newsOf(chat(both))]) {
      const after = told(from, [words, read]);
      if (isTaken) expect(after.states[id]).toMatchObject({ value: 1 });
      else expect(after.states[id]).toEqual(from.content.states[id]);
      expect(after.lifeHeard ?? false).toBe(!isTaken);
    }
  });

  test.each([
    "ubah yang meninggal jadi 1",
    "ganti yang meninggal menjadi 1",
    "jumlah yang benar meninggal 1",
    "ubah yang meninggal dunia jadi 1",
    "ubah korban jiwa yang tewas tadi jadi 1",
    "yang bener meninggal 1",
    "maaf yang benar itu 1 orang meninggal",
    "jumlah korban meninggal yang benar 1 orang",
    "2 orang meninggal salah yang benar 1",
    "yang benar adalah 1 orang meninggal",
    "yang benar hanya ada 1 orang meninggal",
    "info yang benar 1 orang meninggal",
    "oh iya yang benar 1 orang yang meninggal",
    "ganti anak yang meninggal jadi 1",
  ])("%s puts it right with no word of the SI", (words) => {
    const after = told(summaryOf(chat(both)), [words, { fields: { dead: count(1, words) } }]);
    expect(after.states.dead).toMatchObject({ value: 1 });
  });

  test.each([
    "yang bener aja 1 anak meninggal nunggu bantuan",
    "telat ganti oksigen jadi 1 orang meninggal",
    "belum ada info yang benar, katanya 1 orang meninggal",
    "belum ada data yang benar 1 orang meninggal",
  ])("%s puts nothing right", (words) => {
    const after = told(summaryOf(chat(both)), [words, { fields: { dead: count(1, words) } }]);
    expect(after.states.dead).toMatchObject({ value: 2 });
  });

  test("the card reopened to change that figure takes a lower one, and no other card does", () => {
    const from = summaryOf(chat(both));
    const less = ["yang meninggal 1", { fields: { dead: count(1, "yang meninggal 1") } }] as const;
    for (const [groupId, done, value] of [
      ["victims", ["victims"], 1],
      ["event", [], 2],
    ] as const) {
      const card = draft(from.content.states, {}, { ...from.content, overlay: { kind: "edit", groupId, done } });
      expect(told(card, [...less]).states.dead, groupId).toMatchObject({ value });
    }
    // Whatever else of them is told in the same words.
    const of = (words: string) => [words, { fields: { dead: count(1, "yang meninggal 1") } }] as const;
    const open = { kind: "edit", groupId: "victims", done: ["victims"] } as const;
    for (const rest of ["yang ilang", "yang hilang", "yang luka", "yang terluka", "yang cidera"]) {
      const words = `maaf yang meninggal 1 ya sama ${rest} itu`;
      const after = told(draft(from.content.states, {}, { ...from.content, overlay: open }), [...of(words)]);
      expect(after.states.dead, words).toMatchObject({ value: 1 });
    }
    for (const words of [
      "meninggal 1, hilang 0, luka 3, dirawat inap 1",
      "meninggal 1 hilang tidak ada",
      "meninggal 1, hilang belum tahu",
      "meninggal 1, hilang blm tahu",
      "cuma 1 yang meninggal",
      "cuman 1 yang meninggal",
      "yg md 1 sj pak",
    ]) {
      const after = told(draft(from.content.states, {}, { ...from.content, overlay: open }), [
        words,
        { fields: { dead: count(1, words) } },
      ]);
      expect(after.states.dead, words).toMatchObject({ value: 1 });
    }
    // Someone new is told of on it.
    const card = draft(
      from.content.states,
      {},
      { ...from.content, overlay: { kind: "edit", groupId: "victims", done: ["victims"] } },
    );
    for (const words of ["barusan 1 orang meninggal di rs", "seorang meninggal", "1 orangtua meninggal"])
      expect(told(card, [words, { fields: { dead: count(1, words) } }]).states.dead, words).toMatchObject({ value: 2 });
    // The card that asks the rest of them for the first time is no change of it.
    const form = { kind: "numberForm", groupId: "victims", fieldIds: ["dead", "injured"] } as const;
    const result = applyStory(form, from.content, said(less[0]), { ...nothing, ...less[1] }, context);
    expect(result).toMatchObject({ content: { lifeHeard: true, states: { dead: { value: 2 } } } });
  });

  test("the rest of those found is taken still", () => {
    const words = "1 udah ketemu, 2 orang belum";
    const after = told(summaryOf(chat(both)), [words, { fields: { missing: count(2, "2 orang belum") } }]);
    expect(after.states.missing).toMatchObject({ value: 2 });
    // And says nothing of the dead.
    const more = "yang hilang 1 udah ketemu, 1 meninggal";
    const dead = told(summaryOf(chat(both)), [more, { fields: { dead: count(1, "1 meninggal") } }]);
    expect(dead.states.dead).toMatchObject({ value: 2 });
  });
});

describe("a figure put right that has no field of its own", () => {
  const two = "ada dua orang yang masih kejebak di lantai dua";
  const trapped = chat([two, { fields: { victims: option("yes", two), trapped: option("seen", two) } }]);
  const noteAfter = (from: TurnDraft, words: string, fields: Extraction["fields"]) =>
    JSON.stringify(told(from, [words, { correction: true, fields }]).states.chronology);

  test.each([
    ["eh bukan dua pak yang kejebak tiga, satunya anak kecil", "yang kejebak tiga", "satunya anak kecil"],
    ["bukan 2 pak yang kejebak 4 orang, satunya lagi hamil", "yang kejebak 4 orang", "satunya lagi hamil"],
    ["bukan 1 pak yang kejebak 2, satunya anak kecil", "yang kejebak 2", "satunya anak kecil"],
  ])("%s: the chronology tells it, with one more thing told beside it", (words, own, beside) => {
    const fields = { trapped: option("seen", own), vulnerableGroups: option("infantsToddlers", beside) };
    for (const from of [summaryOf(trapped), newsOf(trapped)]) expect(noteAfter(from, words, fields)).toContain(words);
  });

  test("a figure that is only called wrong is not told again", () => {
    const from = summaryOf(chat(both));
    for (const words of [
      "bukan 3 yang hilang, tapi 2",
      "di rt 5 bukan 3 yang hilang, tapi 2",
      "bukan dua puluh lima yang hilang, tapi 2",
    ])
      expect(noteAfter(from, words, { missing: count(2, "tapi 2") }), words).toBe(
        JSON.stringify(from.content.states.chronology),
      );
  });
});
