import { expect, test } from "vitest";
import { httpModel } from "../../adapters/model/http";
import { query } from "../../testing/api";
import { recorded, say, start, storedStates, world } from "../../testing/model";
import { streamedAnswer } from "../../testing/streamed";

const field = (name: string, value: string, quote: string, quoteIndonesian = "") => ({
  field: name,
  value,
  quote,
  quoteIndonesian,
});
const line = async (draftId: string) =>
  (
    await query<{ text_language: string; text_indonesian: string | null }>`
      select text_language, text_indonesian from draft_message
      where draft_id = ${draftId} and speaker = 'reporter' order by seq desc limit 1`
  )[0];
const valuesOf = async (draftId: string) => {
  const { states } = (await storedStates(draftId)).fields;
  return Object.fromEntries(
    Object.entries(states).map(([id, state]) => [id, (state as { value?: unknown; state: string }).value ?? "none"]),
  );
};

// The provider's answer to each part of a story: a stream, or no way through.
const provider = (parts: Record<"people" | "damage" | "indonesian", string | null>) =>
  httpModel({ baseUrl: "http://localhost:8790", name: "recorded", apiKey: null }, (async (
    _url: string,
    init: RequestInit,
  ) => {
    const { content } = (JSON.parse(init.body as string) as { messages: [{ content: string }] }).messages[0];
    const part = /write only the Indonesian/.test(content)
      ? "indonesian"
      : /give only the fields of houses/.test(content)
        ? "damage"
        : "people";
    const answer = parts[part];
    return answer === null ? new Response("overloaded", { status: 529 }) : new Response(answer);
  }) as typeof fetch);

const JAVANESE =
  "Banjir teka ndadak mau bengi jam sewelas, banyune nerjang omah-omah ing pinggir kali. Omahku klebon banyu nganti sak dhadha, kira-kira ana selawe omah sing klebon banyu. Omah sing rusak abot ana telu, sing rusak sedheng ana papat, sing rusak entheng ana enem. Warga sing ngungsi ana satus rong puluh, saiki manggon ing bale desa. Sing dibutuhake saiki yaiku slimut lan tendha. Bapak lan ibuku isih ing payon, banyune wis tekan genteng.";
const TOLD = {
  topic: "disaster",
  lifeAtRisk: true,
  language: "jv",
  correction: false,
  hazardGuesses: [{ hazardType: "flood", subtype: "riverOverflow", confidence: 0.9 }],
  place: "",
  placeSearch: "",
  reply: "sympathy",
};
const PEOPLE = {
  ...TOLD,
  fields: [
    field("trapped", "seen", "Bapak lan ibuku isih ing payon", "Bapak dan ibuku masih di atap"),
    field("displacedPeople", "120", "Warga sing ngungsi ana satus rong puluh", "Warga yang mengungsi ada 120"),
    field("urgentNeeds", "clothingParcels,tents", "slimut lan tendha", "selimut dan tenda"),
  ],
  indonesian: "",
};
const DAMAGE = {
  ...TOLD,
  fields: [
    field("housesHeavy", "3", "Omah sing rusak abot ana telu", "Rumah yang rusak berat ada 3"),
    field("housesModerate", "4", "sing rusak sedheng ana papat", "yang rusak sedang ada 4"),
    field("housesFlooded", "25", "ana selawe omah sing klebon banyu", "ada 25 rumah yang kemasukan air"),
  ],
  indonesian: "",
};
const INDONESIAN = {
  ...TOLD,
  fields: [],
  indonesian: "Banjir datang tadi malam jam 11. Bapak dan ibuku masih di atap.",
};

test("a long story in Javanese is read in one turn, and a part that is cut keeps what it had", async () => {
  const cut = JSON.stringify(DAMAGE).split('"field":"housesFlooded"')[0] as string;
  const w = world(
    provider({
      people: streamedAnswer(JSON.stringify(PEOPLE)),
      damage: streamedAnswer(cut, { stop: "max_tokens" }),
      indonesian: streamedAnswer(JSON.stringify(INDONESIAN)),
    }),
  );
  const { phone, draft } = await start(w);
  const told = await say(phone, draft, JAVANESE);
  expect(told.status).toBe(200);
  expect(told.draft.transcript.map((one) => (one.speaker === "assistant" ? one.copyKey : ""))).toContain(
    "reply.sympathy",
  );
  expect(told.draft.notices.map((notice) => notice.copyKey)).toContain("notice.lifeLine");
  expect(await valuesOf(draft.draftId)).toMatchObject({
    trapped: "seen",
    displacedPeople: 120,
    urgentNeeds: { optionIds: ["clothingParcels", "tents"] },
    housesHeavy: 3,
    housesModerate: 4,
  });
  expect(await line(draft.draftId)).toEqual({ text_language: "jv", text_indonesian: INDONESIAN.indonesian });
  expect((await storedStates(draft.draftId)).model_calls).toBe(3);
});

test("a part that does not come leaves its figures to the words code knows, and its Indonesian to none", async () => {
  const story =
    "Assalamualaikum mau lapor banjir luapan sungai di desa Sukamaju kecamatan Sidomulyo Lampung Selatan. Air mulai naik jam 2 dini hari tadi, sekarang di dalam rumah setinggi 80 cm. 47 rumah terendam, 3 rumah rusak berat dindingnya jebol, 5 rusak ringan. 62 KK 210 jiwa mengungsi di balai desa. Listrik padam, air PDAM mati. BPBD sudah di lokasi. Butuh selimut, makanan siap saji sama popok bayi.";
  const people = {
    ...TOLD,
    lifeAtRisk: false,
    language: "id",
    fields: [field("displacedFamilies", "62", "62 KK 210 jiwa mengungsi")],
    indonesian: "",
  };
  const w = world(provider({ people: streamedAnswer(JSON.stringify(people)), damage: null, indonesian: null }));
  const { phone, draft } = await start(w);
  expect((await say(phone, draft, story)).status).toBe(200);
  expect(await valuesOf(draft.draftId)).toMatchObject({
    displacedFamilies: 62,
    housesFlooded: 47,
    housesHeavy: 3,
    housesLight: 5,
  });
  expect(await line(draft.draftId)).toEqual({ text_language: "id", text_indonesian: null });
});

test("a phone number told in words is masked in the Indonesian too, on its line and on each value", async () => {
  // Broken off by a word it is not known in the typed line, and the model joins it.
  const typed =
    "omahku kebanjiran, wong loro tatu, hubungi Bu Siti ing nol wolu siji loro terus telu papat limo enem pitu";
  const model = recorded({
    [typed]: {
      ...TOLD,
      fields: [
        field(
          "injured",
          "2",
          "wong loro tatu, hubungi Bu Siti ing nol wolu siji loro terus telu papat limo enem pitu",
          "2 orang luka, hubungi Bu Siti di 0812 3456 7",
        ),
        null,
        { field: "missing", value: 3, quoteIndonesian: 4 },
      ],
      indonesian: "Rumahku kebanjiran, 2 orang luka, hubungi Bu Siti di 0812 3456 7. Saya Uji Satu.",
    },
  });
  const { phone, draft } = await start(world(model.port));
  expect((await say(phone, draft, typed)).status).toBe(200);
  expect(await line(draft.draftId)).toEqual({
    text_language: "jv",
    text_indonesian: "Rumahku kebanjiran, 2 orang luka, hubungi Bu Siti di [nomor HP]. Saya [nama pelapor].",
  });
  expect((await storedStates(draft.draftId)).fields.states.injured).toMatchObject({
    value: 2,
    translation: "2 orang luka, hubungi Bu Siti di [nomor HP]",
  });
});

test("the Indonesian of the longest message is kept whole, and one longer than a translation can be is cut", async () => {
  const typed = `${JAVANESE} `.repeat(5).slice(0, 2000).trim();
  const whole = "Air naik. ".repeat(240).trim();
  const long = "Air naik. ".repeat(700).trim();
  for (const [indonesian, kept] of [
    [whole, whole],
    [long, `${whole} ...`],
  ] as const) {
    const quote = "Omah sing rusak abot ana telu";
    const fields = [field("housesHeavy", "3", quote, `3 rumah. ${indonesian}`)];
    const { phone, draft } = await start(world(recorded({ [typed]: { ...TOLD, fields, indonesian } }).port));
    expect((await say(phone, draft, typed)).status).toBe(200);
    expect((await line(draft.draftId))?.text_indonesian).toBe(kept);
    const { translation } = (await storedStates(draft.draftId)).fields.states.housesHeavy as { translation: string };
    expect(translation.length).toBeLessThanOrEqual(2404);
  }
});
