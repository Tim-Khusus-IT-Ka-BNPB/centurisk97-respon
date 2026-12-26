import { describe, expect, test } from "vitest";
import type { ModelRequest } from "../../domain/modelRequest";
import { createLogger, type LogLine } from "../../platform/log";
import { DECLINED } from "../../ports/model";
import { streamedAnswer } from "../../testing/streamed";
import { wholeSoFar } from "./cut";
import { httpModel } from "./http";

const REQUEST: ModelRequest = { system: "s", user: "u", schema: {} };
const field = (name: string, value: string, quote: string) => ({ field: name, value, quote, quoteIndonesian: "" });
const ANSWER = {
  topic: "disaster",
  lifeAtRisk: true,
  hazardGuesses: [{ hazardType: "flood", subtype: "", confidence: 0.9 }],
  fields: [
    field("trapped", "seen", 'nenek "masih" di dalam, [atas]'),
    field("housesHeavy", "3", "3 rumah rusak berat"),
  ],
  indonesian: "Banjir di desa, nenek saya masih di dalam.",
};
const WHOLE = JSON.stringify(ANSWER);
const upTo = (words: string) => WHOLE.slice(0, WHOLE.indexOf(words) + words.length);

function logged() {
  const lines: LogLine[] = [];
  return { lines, log: createLogger("debug", (_level, line) => lines.push(line)) };
}
const answered = (counts: Record<string, number> = {}) => ({
  event: "model.answered",
  model: "m",
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  ...counts,
});

// The provider sending these pieces of its stream, then ending, breaking off, or writing on until it is stopped.
function provider(pieces: readonly (string | Uint8Array)[], then: "end" | "break" | "hang" = "end") {
  return (async (_url: string, init: RequestInit) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const piece of pieces)
          controller.enqueue(typeof piece === "string" ? new TextEncoder().encode(piece) : piece);
        if (then === "end") controller.close();
        if (then === "break") setTimeout(() => controller.error(new TypeError("terminated")), 5);
        if (then === "hang") init.signal?.addEventListener("abort", () => controller.error(init.signal?.reason));
      },
    });
    return new Response(body);
  }) as typeof fetch;
}
const ask = (fetchFn: typeof fetch, log = logged().log, signal: AbortSignal = new AbortController().signal) =>
  httpModel({ baseUrl: "x", name: "m", apiKey: null }, fetchFn, log).extract(REQUEST, signal);
// The stream of an answer that never says it ended.
const unfinished = (text: string) => streamedAnswer(text).split("event: message_delta")[0] as string;

describe("an answer that is cut", () => {
  test("at its length, what is whole of it is used, and the log says so in counts only", async () => {
    const { lines, log } = logged();
    const cut = upTo('"housesHeavy","value":"3"');
    const usage = { input_tokens: 9, output_tokens: 2048 };
    expect(await ask(provider([streamedAnswer(cut, { usage, stop: "max_tokens" })]), log)).toEqual({
      ...ANSWER,
      fields: [ANSWER.fields[0]],
      indonesian: undefined,
      cut: true,
    });
    expect(lines).toEqual([
      answered({ inputTokens: 9, outputTokens: 2048 }),
      { event: "model.cut", errorCode: "model.tooLong", count: cut.length },
    ]);
  });

  test("by its time, or by the line, too", async () => {
    const late = logged();
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 20);
    const cut = upTo("Banjir di desa, nen");
    expect(await ask(provider([unfinished(cut)], "hang"), late.log, controller.signal)).toEqual({
      ...ANSWER,
      indonesian: "Banjir di desa, ...",
      cut: true,
    });
    expect(late.lines).toEqual([answered(), { event: "model.cut", errorCode: "model.timeout", count: cut.length }]);
    const broken = logged();
    expect(await ask(provider([unfinished(cut)], "break"), broken.log)).toMatchObject({ lifeAtRisk: true });
    expect(broken.lines.at(-1)).toMatchObject({ event: "model.cut", errorCode: "model.unreachable" });
    const overloaded = 'event: error\ndata: {"type":"error","error":{"type":"overloaded_error"}}\n\n';
    expect(await ask(provider([unfinished(cut), overloaded]))).toMatchObject({ lifeAtRisk: true });
  });

  test("with nothing whole in it, it is no answer; one that came whole before it was stopped is whole", async () => {
    const { lines, log } = logged();
    const signal = AbortSignal.timeout(20);
    expect(await ask(provider([unfinished('{"topic":"disas')], "hang"), log, signal)).toBeNull();
    expect(lines.at(-1)).toEqual({ event: "model.failed", errorCode: "model.timeout" });
    expect(await ask(provider([unfinished(WHOLE)], "break"))).toEqual(ANSWER);
  });

  test("a model that declines in the middle leaves what it had read", async () => {
    const { lines, log } = logged();
    const declined = (text: string) => provider([streamedAnswer(text, { stop: "refusal" })]);
    expect(await ask(declined(upTo('"lifeAtRisk":true,')), log)).toEqual({
      topic: "disaster",
      lifeAtRisk: true,
      cut: true,
    });
    expect(lines.at(-1)).toMatchObject({ event: "model.cut", errorCode: "model.declined" });
    expect(await ask(declined('{"topic'))).toBe(DECLINED);
  });

  test("the pieces may break anywhere, in a line or in a letter", async () => {
    const said = { ...ANSWER, indonesian: "Rumah Bu Siti kebanjiran 😢" };
    const bytes = new TextEncoder().encode(streamedAnswer(JSON.stringify(said)));
    expect(await ask(provider([...bytes].map((byte) => Uint8Array.of(byte))))).toEqual(said);
  });
});

describe("what is whole of an answer", () => {
  const wholeIn = (text: string) => JSON.parse(wholeSoFar(text) || "null") as Record<string, unknown> | null;

  test("cut at any letter, it is JSON that holds only finished values, and never loses one it had", () => {
    let held = 0;
    for (let at = 0; at <= WHOLE.length; at += 1) {
      const kept = wholeIn(WHOLE.slice(0, at)) ?? {};
      const { indonesian, fields = [], hazardGuesses = [], ...rest } = kept as Partial<typeof ANSWER>;
      expect(ANSWER).toMatchObject(rest);
      expect(ANSWER.fields.slice(0, fields.length)).toEqual(fields);
      expect(ANSWER.hazardGuesses.slice(0, hazardGuesses.length)).toEqual(hazardGuesses);
      if (indonesian !== undefined) expect(ANSWER.indonesian).toContain(indonesian.replace(" ...", ""));
      const now = Object.keys(kept).length + fields.length + hazardGuesses.length;
      expect(now).toBeGreaterThanOrEqual(held);
      held = now;
    }
    expect(held).toBe(8);
  });

  test("only of the Indonesian a part is kept: half a place is another place", () => {
    expect(wholeIn('{"topic":"disaster","place":"Kota Bang')).toEqual({ topic: "disaster" });
    expect(wholeIn('{"topic":"disaster", "indonesian": "kata \\"ini\\" lalu \\u00')).toEqual({
      topic: "disaster",
      indonesian: 'kata "ini" lalu ...',
    });
    expect(wholeIn('{"topic":"disaster","indonesian":"Banj')).toEqual({ topic: "disaster" });
  });

  test("words that are no JSON have nothing whole", () => {
    for (const text of ["", "Laporan lengkap, aman", "{", '{"a', "]", "}}", '{"a":1'])
      expect(wholeSoFar(text)).toBe("");
  });

  test("a long answer is read in no time", () => {
    for (const unit of ['"', "\\", "{", "[", "},", ',"indonesian":"', " a"]) {
      const started = performance.now();
      wholeSoFar(`{"a":1,"indonesian":"${unit.repeat(20_000)}`);
      expect(performance.now() - started).toBeLessThan(100);
    }
  });
});
