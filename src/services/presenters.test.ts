import { describe, expect, test } from "vitest";
import { seededIdentity } from "../adapters/identity/seeded";
import { httpModel } from "../adapters/model/http";
import { modelOff } from "../adapters/model/off";
import type { Card } from "../contract/card";
import { makeText } from "../copy/text";
import { TRANSLATIONS } from "../copy/translations";
import { answerText } from "../copy/values";
import type { FieldState, FieldStates } from "../domain/fieldState";
import { fieldById } from "../domain/fields/catalogue";
import { maskText } from "../domain/masking";
import { modelRequest } from "../domain/modelRequest";
import { type DraftContent, EMPTY_CONTENT, type FollowUpOf } from "../domain/turn/content";
import { createClock } from "../platform/clock";
import { sqlState } from "../platform/database";
import { createLogger, type LogLine } from "../platform/log";
import { createServices, photoStoreOf } from "../platform/services";
import { DECLINED } from "../ports/model";
import { testBindings, testBucket } from "../testing/api";
import { cardFor } from "./cards";
import { answerLine } from "./extract";
import { summaryGroups } from "./summary";

const tapped = (value: string): FieldState => ({ state: "value", value, origin: "tappedOption" });
const context = {
  cardId: "c-1",
  nowMs: Date.parse("2026-11-23T03:00:00.000Z"),
  zone: "WIB" as const,
  reporter: { name: "Uji Satu", role: "citizen" as const },
  completePercent: 50,
  asked: {},
  photos: [],
  videos: 0,
};

describe("cards", () => {
  test("a text question shows the words already given", () => {
    const states: FieldStates = {
      displacedPeople: { state: "value", value: 4, origin: "boxEntry" },
      shelters: { state: "value", value: "balai desa", origin: "quote", quote: "ke balai desa" },
    };
    const card = cardFor({ kind: "textQuestion", fieldId: "shelters" }, { ...EMPTY_CONTENT, states }, context);
    expect(card).toMatchObject({
      kind: "textQuestion",
      params: { max: 300 },
      fields: [{ id: "shelters", value: "balai desa", origin: "quote", maxLength: 300 }],
    });
  });

  test("per-hazard variants are used where the catalogue has one", () => {
    const states: FieldStates = { hazardType: tapped("flood") };
    const card = cardFor({ kind: "choice", fieldId: "farmland" }, { ...EMPTY_CONTENT, states }, context);
    expect(card.titleKey).toBe("field.farmland.label.flood");
    const plain = cardFor({ kind: "choice", fieldId: "roadPassable" }, { ...EMPTY_CONTENT, states }, context);
    expect(plain.titleKey).toBe("field.roadPassable.label");
    expect(cardFor({ kind: "choice", fieldId: "roadPassable" }, EMPTY_CONTENT, context).titleKey).toBe(
      "field.roadPassable.label",
    );
  });

  test("hazard guesses come first, and the other types follow in their order", () => {
    const card = cardFor(
      { kind: "choice", fieldId: "hazardType" },
      { ...EMPTY_CONTENT, guesses: ["earthquake", "flood"] },
      context,
    );
    expect(card.kind === "choice" && card.options.map((option) => option.id).slice(0, 4)).toEqual([
      "earthquake",
      "flood",
      "landslide",
      "tidalWaveAbrasion",
    ]);
  });

  test("a multiple choice marks its exclusive answers and the typed Lainnya", () => {
    const card = cardFor(
      { kind: "multiChoice", fieldId: "urgentNeeds" },
      { ...EMPTY_CONTENT, states: { hazardType: tapped("flood") } },
      context,
    ) as Extract<Card, { kind: "multiChoice" }>;
    expect(card.options.find((option) => option.id === "other")).toMatchObject({
      freeTextMaxLength: 120,
      exclusive: false,
    });
    expect(card.options.find((option) => option.id === "noUrgentNeed")).toMatchObject({ exclusive: true });
    expect(card.options.at(-1)).toMatchObject({ id: "unknown", labelKey: "common.unknown", exclusive: true });
  });
});

describe("summary rows", () => {
  test("RT and RW, several options with typed words, a single option and text show as their values", () => {
    const states: FieldStates = {
      neighbourhood: { state: "value", value: { rt: "3", rw: null }, origin: "boxEntry" },
      hazardType: tapped("flood"),
      vulnerableGroups: { state: "value", value: { optionIds: ["elderly"], otherText: null }, origin: "tappedOption" },
      urgentNeeds: { state: "value", value: { optionIds: ["other"], otherText: "selimut" }, origin: "tappedOption" },
      waterDepth: tapped("knee"),
      displacedPeople: { state: "value", value: 4, origin: "boxEntry" },
      shelters: { state: "value", value: "balai desa", origin: "boxEntry" },
    };
    const rows = summaryGroups(states).flatMap((group) => group.rows);
    expect(Object.fromEntries(rows.map((row) => [row.fieldId, row.value]))).toEqual({
      neighbourhood: { kind: "neighbourhood", rt: "3", rw: null },
      hazardType: { kind: "hazardType", hazardType: "flood" },
      displacedPeople: { kind: "count", count: 4 },
      shelters: { kind: "text", text: "balai desa" },
      vulnerableGroups: { kind: "options", optionIds: ["elderly"], otherText: null },
      waterDepth: { kind: "options", optionIds: ["knee"], otherText: null },
      urgentNeeds: { kind: "options", optionIds: ["other"], otherText: "selimut" },
    });
  });
});

describe("what speaks against Tidak ada korban", () => {
  const none: FieldState = { state: "none", origin: "tappedOption" };
  const buried: FieldState = {
    state: "value",
    value: { steps: [[], [], [], ["peopleBuried"], []], otherText: [], note: null, text: "" },
    origin: "tappedOption",
  };
  const told: FieldStates = { hazardType: tapped("landslide"), victims: none, chronology: buried };
  const conflicts = (content: Partial<DraftContent>) => {
    const card = cardFor({ kind: "summary" }, { ...EMPTY_CONTENT, ...content }, context);
    return card.kind === "summary" ? card.conflicts : null;
  };
  const hurt = { copyKey: null, row: { fieldId: "medicalHelp", value: { optionIds: ["seriousInjuries"] } } };

  test("each is given with its part; badly hurt and ill together as badly hurt", () => {
    expect(conflicts({ states: { ...told, medicalHelp: tapped("both") } })).toMatchObject([
      {
        groupId: "event",
        copyKey: "chronology.landslide.step4.option.peopleBuried.label",
        row: null,
      },
      { groupId: fieldById("medicalHelp").group, ...hurt },
    ]);
    expect(conflicts({ states: { ...told, victims: tapped("yes") } })).toEqual([]);
  });

  test("none on an emergency, which goes out as it is", () => {
    expect(conflicts({ states: told, emergency: { victims: null } })).toEqual([]);
  });

  test("on news, only what the news brought: never how it began, nor what the report already said", () => {
    const followUp = { base: told, ticketNumber: "LA-231126-01", photosLeft: 20 } as FollowUpOf;
    expect(conflicts({ states: told, followUp })).toEqual([]);
    expect(conflicts({ states: { ...told, medicalHelp: tapped("seriousInjuries") }, followUp })).toMatchObject([hurt]);
    const before = { ...told, victims: tapped("yes"), medicalHelp: tapped("seriousInjuries") };
    const later = { ...before, victims: none };
    expect(conflicts({ states: later, followUp: { ...followUp, base: before } })).toMatchObject([hurt]);
  });
});

describe("the reporter's line for a card answer", () => {
  const card = cardFor(
    { kind: "numberForm", groupId: "victims", fieldIds: ["dead", "missing"] },
    EMPTY_CONTENT,
    context,
  );
  const lineOf = (...args: Parameters<typeof answerLine>) => answerLine(...args).textMasked;
  test("labels of the picks and boxes typed, masked; empty boxes and unknown keys left out", () => {
    expect(
      lineOf(card, ["allNone"], { dead: "2", missing: " ", extra: "Uji Satu" }, { name: "Uji Satu", number: null }),
    ).toBe("Tidak ada semua, Meninggal: 2, [nama pelapor]");
    expect(lineOf(card, ["nonsense"], {}, { name: null, number: null })).toBe("");
    // Pressed with every box filled the button answers for them all; with none pressed the boxes do.
    const boxes = { dead: "2", missing: "1" };
    expect(lineOf(card, ["allNone"], boxes, { name: null, number: null })).toBe("Tidak ada semua");
    expect(lineOf(card, [], boxes, { name: null, number: null })).toBe("Meninggal: 2, Hilang: 1");
  });

  test("the browser's time and date boxes are said as the app writes them", () => {
    const time = cardFor({ kind: "eventTime" }, EMPTY_CONTENT, context);
    const nobody = { name: null, number: null };
    expect(lineOf(time, ["yesterday"], { hour: "21:31" }, nobody)).toBe("Kemarin, Jam: 21.31");
    expect(lineOf(time, ["otherDate"], { date: "2026-11-20" }, nobody)).toBe("Tanggal lain, Tanggal: 20 November 2026");
  });

  test("a box hidden by the option picked says nothing, though typed in before", () => {
    const nobody = { name: null, number: null };
    const time = cardFor({ kind: "eventTime" }, EMPTY_CONTENT, context);
    const typed = { date: "2026-11-20", hour: "21:31" };
    expect(lineOf(time, ["today"], typed, nobody)).toBe("Hari ini, Jam: 21.31");
    expect(lineOf(time, ["today", "hourUnknown"], typed, nobody)).toBe("Hari ini, Tidak tahu jamnya");
    expect(lineOf(time, ["olderThan30Days"], typed, nobody)).toBe("Sudah lebih dari 30 hari");
    const flood = { ...EMPTY_CONTENT, states: { hazardType: tapped("flood") } };
    const needs = cardFor({ kind: "multiChoice", fieldId: "urgentNeeds" }, flood, context);
    expect(lineOf(needs, ["unknown"], { other: "perahu karet" }, nobody)).toBe("Tidak tahu");
    expect(lineOf(needs, ["other"], { other: "perahu karet" }, nobody)).toContain("perahu karet");
  });

  test("comes part by part too, for a page in another language; words typed alone read the same in each", () => {
    const uji = { name: "Uji Satu", number: null };
    expect(answerLine(card, ["allNone"], { dead: "2", extra: "Uji Satu" }, uji).parts).toEqual([
      { labelKey: "common.allNone" },
      { labelKey: "field.dead.label", typed: "2" },
      { labelKey: null, typed: "[nama pelapor]" },
    ]);
    const time = cardFor({ kind: "eventTime" }, EMPTY_CONTENT, context);
    const { parts = [] } = answerLine(time, ["otherDate"], { date: "2026-05-03", hour: "21:31" }, uji);
    expect(answerText(makeText(TRANSLATIONS.get("en") ?? {}), parts)).toBe(
      "Another date, Date: 3 May 2026, Time: 21.31",
    );
    const shelters = cardFor({ kind: "textQuestion", fieldId: "shelters" }, EMPTY_CONTENT, context);
    expect(answerLine(shelters, [], { shelters: "balai desa" }, uji)).toEqual({ textMasked: "balai desa" });
    // A day no calendar holds is refused after this: it is said as it came.
    expect(lineOf(time, ["otherDate"], { date: "2026-13-40" }, uji)).toBe("Tanggal lain, Tanggal: 2026-13-40");
  });
});

describe("ports chosen by the settings", () => {
  const { bindings } = testBindings();
  test("files in a bucket in memory with no S3, else in the S3 named, signed with its key", async () => {
    const memory = photoStoreOf(bindings.settings);
    await memory.put("k", new Uint8Array([1]));
    expect(await memory.get("k")).toEqual(new Uint8Array([1]));
    const s3 = {
      endpoint: "http://127.0.0.1:9",
      region: "garage",
      bucket: "respon-files",
      accessKeyId: "GK1",
      secretAccessKey: "s",
    };
    await expect(photoStoreOf({ ...bindings.settings, s3 }).get("k")).rejects.toThrow();
  });

  test("off, recorded and live models; the seeded identity; the upstream identity is not built", async () => {
    expect(createServices(bindings.settings, bindings.log, bindings.db, testBucket(), bindings.clock).model).toBe(
      modelOff,
    );
    expect(
      await modelOff.extract(
        modelRequest(maskText("x", { name: null, number: null }), {}),
        new AbortController().signal,
      ),
    ).toBeNull();
    const recorded = createServices(
      { ...bindings.settings, model: { mode: "recorded", baseUrl: "http://localhost:8790", name: "recorded" } },
      bindings.log,
      bindings.db,
      testBucket(),
      bindings.clock,
    );
    expect(recorded.model).not.toBe(modelOff);
    const live = createServices(
      { ...bindings.settings, model: { mode: "live", baseUrl: "https://api.anthropic.com", apiKey: "k", name: "m" } },
      bindings.log,
      bindings.db,
      testBucket(),
      bindings.clock,
    );
    expect(live.model).not.toBe(modelOff);
    expect(Object.keys(seededIdentity(bindings.db, bindings.clock)).sort()).toEqual(["officers", "resolve"]);
    const auth = {
      ...bindings.settings,
      identityAdapter: "auth" as const,
      auth: { issuer: "https://auth.example.test", clientId: "respon", clientSecret: "x".repeat(32) },
    };
    const withAuth = createServices(auth, bindings.log, bindings.db, testBucket(), bindings.clock);
    expect(Object.keys(withAuth.identity).sort()).toEqual(["officers", "resolve"]);
    expect(Object.keys(withAuth.signIn ?? {}).sort()).toEqual(["claimsNow", "endUrl", "finish", "start"]);
    expect(
      createServices(bindings.settings, bindings.log, bindings.db, testBucket(), bindings.clock).signIn,
    ).toBeNull();
  });
});

describe("the model over HTTP", () => {
  const request = modelRequest(maskText("air naik", { name: null, number: null }), {});
  const signal = new AbortController().signal;
  test("sends the masked request with the key when there is one, and reads the structured answer", async () => {
    const seen: RequestInit[] = [];
    const fetchFn = (async (_url: string, init: RequestInit) => {
      seen.push(init);
      return Response.json({ content: [{ type: "thinking" }, { type: "text", text: '{"topic":"disaster"}' }] });
    }) as typeof fetch;
    expect(
      await httpModel({ baseUrl: "https://api.anthropic.com", name: "m", apiKey: "k" }, fetchFn).extract(
        request,
        signal,
      ),
    ).toEqual({ topic: "disaster" });
    expect(new Headers(seen[0]?.headers).get("x-api-key")).toBe("k");
    await httpModel({ baseUrl: "http://localhost:8790", name: "m", apiKey: null }, fetchFn).extract(request, signal);
    expect(new Headers(seen[1]?.headers).has("x-api-key")).toBe(false);
    expect(JSON.parse(seen[1]?.body as string)).toMatchObject({
      model: "m",
      messages: [{ role: "user", content: request.user }],
      thinking: { type: "between_tools" },
      output_config: { format: { type: "json_schema" } },
    });
    // Haiku refuses "between_tools" and turns thinking off with "disabled".
    await httpModel({ baseUrl: "http://localhost:8790", name: "claude-haiku-5-5", apiKey: null }, fetchFn).extract(
      request,
      signal,
    );
    expect(JSON.parse(seen[2]?.body as string)).toMatchObject({ thinking: { type: "disabled" } });
  });

  test("a failure, an answer with no text, a text that is not JSON, or an abort is no answer", async () => {
    const answering = (response: () => Response) =>
      httpModel({ baseUrl: "x", name: "m", apiKey: null }, (async () => response()) as unknown as typeof fetch);
    expect(await answering(() => new Response("", { status: 500 })).extract(request, signal)).toBeNull();
    expect(await answering(() => Response.json({ content: [] })).extract(request, signal)).toBeNull();
    expect(await answering(() => Response.json({})).extract(request, signal)).toBeNull();
    expect(
      await answering(() => Response.json({ content: [{ type: "text", text: "Laporan lengkap" }] })).extract(
        request,
        signal,
      ),
    ).toBeNull();
    const aborted = httpModel({ baseUrl: "x", name: "m", apiKey: null }, (async () => {
      throw new DOMException("aborted", "AbortError");
    }) as unknown as typeof fetch);
    expect(await aborted.extract(request, signal)).toBeNull();
  });

  test("a refusal is logged as an error, an empty credit balance named apart; a call with no answer as a warning", async () => {
    const lines: (readonly [string, LogLine])[] = [];
    const log = createLogger("debug", (level, line) => lines.push([level, line]));
    const via = (fetchFn: () => Promise<Response>) =>
      httpModel({ baseUrl: "x", name: "m", apiKey: null }, fetchFn as unknown as typeof fetch, log).extract(
        request,
        signal,
      );
    const noCredit = {
      type: "error",
      error: { type: "invalid_request_error", message: "Your credit balance is too low" },
    };
    expect(await via(async () => Response.json(noCredit, { status: 400 }))).toBeNull();
    expect(await via(async () => new Response("overloaded", { status: 529 }))).toBeNull();
    expect(await via(async () => Response.json({ content: [{ type: "thinking" }] }))).toBeNull();
    const usage = {
      input_tokens: 120,
      output_tokens: 40,
      cache_read_input_tokens: 900,
      cache_creation_input_tokens: 0,
    };
    expect(await via(async () => Response.json({ content: [{ type: "text", text: '{"a":1}' }], usage }))).toEqual({
      a: 1,
    });
    // A model that declines the words is told apart from one that could not answer.
    expect(await via(async () => Response.json({ content: [], stop_reason: "refusal" }))).toBe(DECLINED);
    expect(await via(async () => Response.json({ content: [{ type: "text", text: "bukan JSON" }] }))).toBeNull();
    for (const error of [
      new DOMException("late", "TimeoutError"),
      new DOMException("stopped", "AbortError"),
      new TypeError("fetch failed"),
    ])
      expect(
        await via(async () => {
          throw error;
        }),
      ).toBeNull();
    expect(lines).toEqual([
      ["error", { event: "model.refused", status: 400, errorCode: "model.noCredit" }],
      ["error", { event: "model.refused", status: 529, errorCode: "model.refused" }],
      [
        "info",
        {
          event: "model.answered",
          model: "m",
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        },
      ],
      ["warn", { event: "model.failed", errorCode: "model.noText" }],
      [
        "info",
        {
          event: "model.answered",
          model: "m",
          inputTokens: 120,
          outputTokens: 40,
          cacheReadTokens: 900,
          cacheWriteTokens: 0,
        },
      ],
      [
        "info",
        {
          event: "model.answered",
          model: "m",
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        },
      ],
      ["warn", { event: "model.declined" }],
      [
        "info",
        {
          event: "model.answered",
          model: "m",
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        },
      ],
      ["warn", { event: "model.failed", errorCode: "model.badAnswer" }],
      ["warn", { event: "model.failed", errorCode: "model.timeout" }],
      ["warn", { event: "model.failed", errorCode: "model.timeout" }],
      ["warn", { event: "model.failed", errorCode: "model.unreachable" }],
    ]);
  });
});

describe("platform helpers", () => {
  test("a driver error is reduced to its SQL state, anything else to nothing", () => {
    const unique = Object.assign(new Error("duplicate key value (number)=(+62...)"), { code: "23505" });
    expect(sqlState(unique)).toBe("23505");
    expect(sqlState(new Error("Failed query", { cause: unique }))).toBe("23505");
    expect(sqlState(new Error("Failed query", { cause: new Error("plain") }))).toBeNull();
    expect(sqlState(Object.assign(new Error("write EPIPE"), { code: "EPIPE" }))).toBeNull();
    expect(sqlState(new Error("connect ECONNREFUSED"))).toBeNull();
    expect(sqlState({ code: 5 })).toBeNull();
    expect(sqlState(null)).toBeNull();
  });

  test("the fixed clock starts at its setting and runs with real time; with none it is real time", () => {
    let real = 1_000;
    const fixed = createClock(Date.parse("2026-11-23T03:00:00.000Z"), () => real);
    real += 4_000;
    expect(fixed.now()).toBe(Date.parse("2026-11-23T03:00:04.000Z"));
    expect(createClock(null, () => 42).now()).toBe(42);
    expect(Math.abs(createClock(null).now() - Date.now())).toBeLessThan(1000);
  });
});
