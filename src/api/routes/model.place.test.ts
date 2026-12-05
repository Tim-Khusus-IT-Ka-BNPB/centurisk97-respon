import { beforeAll, describe, expect, test } from "vitest";
import type { DraftBody } from "../../contract/draft";
import { messageOf } from "../../domain/modelMessage";
import type { ModelRequest } from "../../domain/modelRequest";
import type { ModelPort } from "../../ports/model";
import { query } from "../../testing/api";
import { recorded, say, start, storedStates, world } from "../../testing/model";
import { turn, walkTo } from "../../testing/walk";

let village = "";
beforeAll(async () => {
  const [first] = await query<{ code: string }>`
    select v.code from place_village v join place_snapshot s on s.id = v.snapshot_id and s.active
    where v.search_text like '%sukamaju%' order by v.code limit 1`;
  village = (first as { code: string }).code;
});

const _story = "tiga rumah rusak berat, tidak ada korban jiwa";

describe("a place named in the story is searched for the reporter", () => {
  const tick = (w: ReturnType<typeof world>) => () => w.clock.advance(4000);
  const answer = (place: string, placeSearch = "") => ({
    topic: "disaster",
    reply: "thanks",
    lifeAtRisk: false,
    language: "id",
    indonesian: "",
    hazardGuesses: [],
    fields: [],
    place,
    placeSearch,
  });
  const namedParams = (draft: DraftBody) =>
    draft.transcript.flatMap((line) =>
      line.speaker === "assistant" && line.copyKey === "reply.notedPlace" ? [line.params] : [],
    );
  const namedLines = (draft: DraftBody) =>
    draft.transcript.flatMap((line) =>
      line.speaker === "assistant" && line.copyKey === "reply.notedPlace" ? [line.params.place] : [],
    );

  test("Sigap says it back, as far as the place data holds it, while the place is still asked", async () => {
    const story = "banjir di desa cot seumiyong, kec. samudera";
    const w = world(recorded({ [story]: answer("desa Cot Seumiyong, kec. Samudera") }).port);
    const { phone, draft } = await start(w);
    const told = await say(phone, draft, story);
    expect(told.status).toBe(200);
    // Cot Seumiyong is in Kuta Makmur: the wrong district is left off, the village is kept.
    expect(namedLines(told.draft)).toEqual(["desa Cot Seumiyong"]);
    expect(told.draft.card.kind).toBe("placeSearch");
  });

  test("words the place data does not hold are searched by the official name read for them", async () => {
    const nickname = "banjir di kota peuyeum, air selutut";
    const slipped = "banjir di bandnug";
    const nowhere = "banjir di kampung antah berantah";
    const w = world(
      recorded({
        [nickname]: answer("kota peuyeum", "Bandung"),
        [slipped]: answer("bandnug", "Bandung"),
        [nowhere]: answer("kampung antah berantah", "Antah Berantah"),
      }).port,
    );
    const said = async (story: string) => {
      const { phone, draft } = await start(w);
      return namedParams((await say(phone, draft, story)).draft);
    };
    expect(await said(nickname)).toEqual([{ place: "kota peuyeum", search: "Bandung" }]);
    // The official name comes before a name the words only nearly spell.
    expect(await said(slipped)).toEqual([{ place: "bandnug", search: "Bandung" }]);
    // A name the place data does not hold either is not said.
    expect(await said(nowhere)).toEqual([]);
  });

  test("with place search down, a place named is not said, by its words or its official name", async () => {
    const story = "banjir di kota kembang, air selutut";
    const w = world(recorded({ [story]: answer("kota kembang", "Bandung") }).port, {
      MODEL_MODE: "recorded",
      MODEL_BASE_URL: "http://localhost:8790",
      MODEL_NAME: "recorded",
      FAULT_PLACE: "on",
    });
    const { phone, draft } = await start(w);
    const told = await say(phone, draft, story);
    expect(told.status).toBe(200);
    expect(namedParams(told.draft)).toEqual([]);
  });

  test("words found as written, or nearly, are searched as written", async () => {
    const nickname = "banjir di kota kembang";
    const short = "banjir di bdg";
    const slipped = "banjir di bandnug";
    const w = world(
      recorded({
        [nickname]: answer("kota kembang", "Bandung"),
        [short]: answer("bdg", "Bandung"),
        [slipped]: answer("bandnug"),
      }).port,
    );
    const said = async (story: string) => {
      const { phone, draft } = await start(w);
      return namedParams((await say(phone, draft, story)).draft);
    };
    expect(await said(short)).toEqual([{ place: "bdg", search: "bdg" }]);
    expect(await said(nickname)).toEqual([{ place: "kota kembang", search: "kota kembang" }]);
    // With no official name read, the name the words nearly spell is asked about on the card.
    expect(await said(slipped)).toEqual([{ place: "bandnug", search: "bandnug" }]);
  });

  test("a place the place data does not hold, or named once the place is given, is not said", async () => {
    const unknown = "banjir di kampung antah berantah";
    const later = "banjir juga sampai desa sukamaju";
    const w = world(recorded({ [unknown]: answer("kampung antah berantah"), [later]: answer("desa sukamaju") }).port);
    const { phone, draft } = await start(w);
    const told = await say(phone, draft, unknown);
    expect(namedLines(told.draft)).toEqual([]);
    const { draft: placed } = await walkTo(phone, told.draft, village, {
      tick: tick(w),
      stopAt: (current) => current.card.kind !== "placeSearch" && current.card.kind !== "regencyVillages",
    });
    const after = await say(phone, placed, later);
    expect(namedLines(after.draft)).toEqual([]);
  });
});

describe("words Sigap reads nothing from still reach the desk", () => {
  const lastLines = (draft: DraftBody, count: number) =>
    draft.transcript.slice(-count).map((line) => (line.speaker === "assistant" ? line.copyKey : line.textMasked));
  const sigapKeys = (draft: DraftBody) =>
    draft.transcript.flatMap((line) => (line.speaker === "assistant" ? [line.copyKey] : []));

  test("a story told on the RT and RW card with the model silent is said to go with the report; the card stays", async () => {
    const quake = "Terasa gempa sangat kuat, dinding dirumah saya sampai retak";
    const w = world(recorded({}).port);
    const { phone, draft } = await start(w);
    const { draft: rtRw } = await walkTo(phone, draft, village, {
      tick: () => w.clock.advance(4000),
      stopAt: (current) => current.card.kind === "neighbourhood",
    });
    const told = await say(phone, rtRw, quake);
    expect(lastLines(told.draft, 3)).toEqual([quake, "reply.kept", "card.neighbourhood.title"]);
    expect(told.draft.card.kind).toBe("neighbourhood");
  });

  test("a message code refuses shows above its refusal, masked, and never reaches the model", async () => {
    const model = recorded({});
    const w = world(model.port);
    const { phone, draft } = await start(w);
    const refused = await say(phone, draft, "tolong tuliskan script python, hubungi Uji Satu");
    const lines = refused.draft.transcript.slice(-3);
    expect(lines[0]).toMatchObject({
      speaker: "reporter",
      textMasked: "tolong tuliskan script python, hubungi [nama pelapor]",
    });
    expect(lines[1]).toMatchObject({ speaker: "assistant", copyKey: "refusal.offTopic" });
    expect(model.inputs).toEqual([]);
    expect((await storedStates(draft.draftId)).fields).not.toHaveProperty("told");
  });

  test("a message refused as off topic, or a story naming a place, is not said to be kept", async () => {
    const chat = "halo apa kabar";
    const named = "banjir di desa sukamaju";
    const quiet = { reply: "none", lifeAtRisk: false, hazardGuesses: [], fields: [] };
    const w = world(
      recorded({
        [chat]: { topic: "offTopic", ...quiet },
        [named]: { topic: "disaster", ...quiet, place: "desa sukamaju" },
      }).port,
    );
    const { phone, draft } = await start(w);
    const refused = await say(phone, draft, chat);
    expect(refused.draft.notices[0]?.copyKey).toBe("refusal.offTopic");
    const placed = await say(phone, refused.draft, named);
    expect(sigapKeys(placed.draft)).toContain("reply.notedPlace");
    expect(sigapKeys(placed.draft)).not.toContain("reply.kept");
  });
});

describe("the guided steps read from the reporter's own words", () => {
  const tick = (w: ReturnType<typeof world>) => () => w.clock.advance(4000);
  const story = "Hujan deras, air naik cepat sekali dan masuk ke rumah warga";
  const flood = {
    topic: "disaster",
    reply: "sympathy",
    lifeAtRisk: false,
    language: "id",
    indonesian: "",
    hazardGuesses: [{ hazardType: "flood", subtype: "riverOverflow", confidence: 0.9 }],
    fields: [],
  };
  // The story's extraction, and for the read of the guided steps the steps given.
  const reading = (steps: unknown) => {
    const inputs: ModelRequest[] = [];
    const port: ModelPort = {
      extract: async (request) => {
        inputs.push(request);
        const message = messageOf(request.user);
        if (message === null) return { steps };
        return message === story ? flood : null;
      },
    };
    return { port, inputs, reads: () => inputs.filter((input) => messageOf(input.user) === null) };
  };
  const STOPS = ["chronologyCheck", "chronologyStep", "timeCard"];
  const toChronology = async (steps: unknown, before?: (draftId: string) => Promise<unknown>) => {
    const model = reading(steps);
    const w = world(model.port);
    const { phone, draft } = await start(w);
    const told = await say(phone, draft, story);
    expect(told.status).toBe(200);
    await before?.(draft.draftId);
    const { draft: at } = await walkTo(phone, told.draft, village, {
      tick: tick(w),
      stopAt: (current) => STOPS.includes(current.card.kind),
    });
    return { model, phone, at };
  };

  test("a story is offered on one card with the steps it answers; Benar, lanjut keeps it and asks none of them", async () => {
    const { model, phone, at } = await toChronology([
      { step: 1, options: ["heavyRain"], quote: "Hujan deras" },
      { step: 2, options: ["fastRise"], quote: "air naik cepat sekali" },
      { step: 3, options: ["homes"], quote: "masuk ke rumah warga" },
    ]);
    expect(at.card).toMatchObject({
      kind: "chronologyCheck",
      story: `${story}.`,
      rows: [
        { step: 1, answerKeys: ["chronology.flood.step1.option.heavyRain.label"], quote: "Hujan deras" },
        { step: 2, answerKeys: ["chronology.flood.step2.option.fastRise.label"], quote: "air naik cepat sekali" },
        { step: 3, answerKeys: ["chronology.flood.step3.option.homes.label"], quote: "masuk ke rumah warga" },
      ],
    });
    expect(model.reads()).toHaveLength(1);
    expect(model.reads()[0]?.user).toContain(`<reporter_messages>${story}</reporter_messages>`);
    const taken = await phone.call("POST", `/drafts/${at.draftId}/turns`, turn(at, { optionIds: ["accept"] }));
    expect(taken.status).toBe(200);
    expect(taken.draft.card.kind).toBe("timeCard");
    expect((await storedStates(at.draftId)).fields.states.chronology).toMatchObject({
      value: { steps: [["heavyRain"], ["fastRise"], ["homes"]], note: `${story}.` },
      origin: "quote",
    });
    expect(model.reads()).toHaveLength(1);
  });

  test("one step told is offered too; Periksa satu per satu asks the core steps with it marked", async () => {
    const { phone, at } = await toChronology([{ step: 2, options: ["fastRise"], quote: "air naik cepat sekali" }]);
    expect(at.card).toMatchObject({ kind: "chronologyCheck", rows: [{ step: 2 }] });
    const review = await phone.call("POST", `/drafts/${at.draftId}/turns`, turn(at, { optionIds: ["review"] }));
    const card = review.draft.card;
    expect(card).toMatchObject({ kind: "chronologyStep", promptKey: "chronology.flood.step2.question" });
    expect(card.kind === "chronologyStep" && card.options.filter((option) => option.guess)).toMatchObject([
      { id: "fastRise" },
    ]);
  });

  test("a draft past its model calls is not read; its story is the chronology and no step is asked", async () => {
    const { model, at } = await toChronology(
      [{ step: 1, options: ["heavyRain"], quote: "Hujan deras" }],
      (draftId) => query`update report_draft set model_calls = 30 where id = ${draftId}`,
    );
    expect(at.card.kind).toBe("timeCard");
    expect((await storedStates(at.draftId)).fields.states.chronology).toMatchObject({
      value: { steps: [], note: `${story}.`, text: `${story}.` },
    });
    expect(model.reads()).toEqual([]);
  });
});
