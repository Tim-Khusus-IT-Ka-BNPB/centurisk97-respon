import { describe, expect, test } from "vitest";
import { createLogger, type LogLine } from "../../platform/log";
import type { EstimateAnswer, EstimateQuestion, ReportAnswer, ReportQuestion } from "../../ports/signals";
import { httpSignals, signalsOff } from "./http";

const SIGNAL = {
  seq: 8,
  source: "quakes",
  key: "q1",
  kind: "quake",
  startsAt: "2026-12-02T12:00:00.000Z",
  endsAt: null,
  lat: -8.5,
  lon: 116,
  areas: [],
  value: { magnitude: 4.1, felt: null },
  version: 1,
};
const FEED = {
  sources: [{ name: "quakes", credit: "BMKG, USGS", maxAgeMinutes: 30, asOf: "2026-12-02T12:00:00Z", okSince: null }],
  signals: [SIGNAL],
  more: false,
  last: 9,
};
const SINCE = new Date("2026-11-22T00:00:00Z");

function asked(answer: Response | Error) {
  const calls: [string, RequestInit][] = [];
  const lines: LogLine[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push([url, init]);
    if (answer instanceof Error) throw answer;
    return answer;
  }) as typeof fetch;
  const log = createLogger("debug", (_level, line) => lines.push(line));
  const port = httpSignals({ url: "http://data-processor:3000", secret: "s" }, log, fetchFn);
  return {
    calls,
    lines,
    read: () => port.after(7, SINCE),
    check: () => port.check(QUESTION),
    estimate: () => port.estimate(ESTIMATE_QUESTION),
  };
}

const QUESTION: ReportQuestion = {
  hazard: "flood",
  subtype: "riverOverflow",
  district: "11.08.03",
  point: { lat: 5.1, lon: 97 },
  told: { from: "2026-12-02T12:00:00.000Z", to: "2026-12-02T12:00:00.000Z" },
  sent: "2026-12-02T12:10:00.000Z",
  base: 45,
  words: { hazard: "flood", place: "Contoh", eventTime: "not told", values: {}, words: ["banjir"] },
};
const ANSWER: ReportAnswer = {
  rules: 2,
  group: "B",
  backing: {
    state: "data",
    items: [
      {
        strength: "data",
        source: "pusdalops",
        credit: "Pusdalops BNPB",
        key: "k",
        kind: "record",
        startsAtMs: 1,
        endsAtMs: null,
        km: null,
        more: 0,
        value: { hazard: "flood", label: "Banjir" },
      },
    ],
    asked: ["BMKG"],
    silent: [],
  },
  judgement: { plausible: "likely", concerns: ["pastEvent"] },
  model: "a-model",
  base: 55,
  score: 70,
};

const ESTIMATE_QUESTION: EstimateQuestion = {
  hazard: "flood",
  district: "11.08.03",
  point: { lat: 5.1, lon: 97 },
  told: null,
  sent: "2026-12-02T12:10:00.000Z",
  report: { hazard: "flood", place: "Contoh", eventTime: "not told", values: {}, written: ["banjir"] },
  behind: { otherSenders: 1, photoAtPlace: false, place: "gps", past: "none" },
};
const ESTIMATE: EstimateAnswer = {
  estimate: { guideline: 1, model: "a-model", percent: 88, reason: "Hujan lebat tercatat di sana." },
  shown: {
    quake: { atMs: Date.UTC(2026, 11, 2, 5), magnitude: 5.1, km: 80, shaking: "none", credit: "BMKG" },
    rainForecast: { day: "2026-12-02", mm: 80.5, credit: "Open-Meteo" },
    lightning: null,
    history: null,
  },
};

describe("data-processor over the server's network", () => {
  test("is asked for what is after a place in its line, with the secret they share", async () => {
    const { calls, read, lines } = asked(Response.json(FEED));
    expect(await read()).toEqual(FEED);
    expect(calls[0]?.[0]).toBe("http://data-processor:3000/signals?after=7&since=2026-11-22T00:00:00.000Z");
    expect(calls[0]?.[1]).toMatchObject({ headers: { authorization: "Bearer s" } });
    expect(lines).toEqual([]);
  });

  test("a kind respon does not know yet is read like any other", async () => {
    const river = { ...SIGNAL, kind: "tideGauge" };
    const { read } = asked(Response.json({ ...FEED, signals: [river, SIGNAL] }));
    expect((await read())?.signals).toEqual([river, SIGNAL]);
  });

  test("whatever goes wrong there is no answer, and is logged", async () => {
    const wrong = async (answer: Response | Error) => {
      const { read, lines } = asked(answer);
      expect(await read()).toBeNull();
      return lines;
    };
    expect(await wrong(new Response("no", { status: 401 }))).toEqual([{ event: "signals.refused", status: 401 }]);
    expect(await wrong(Response.json({ ...FEED, signals: [{ ...SIGNAL, seq: "8" }] }))).toEqual([
      { event: "signals.failed", errorCode: "signals.shape" },
    ]);
    expect(await wrong(new TypeError("fetch failed"))).toEqual([
      { event: "signals.failed", errorCode: "signals.unreachable" },
    ]);
    expect(await wrong(new Response("<html>"))).toEqual([
      { event: "signals.failed", errorCode: "signals.unreachable" },
    ]);
  });

  test("is asked how real a report is, and what it answers is checked", async () => {
    const { calls, check, lines } = asked(Response.json(ANSWER));
    expect(await check()).toEqual(ANSWER);
    const [url, init] = calls[0] as [string, RequestInit];
    expect(url).toBe("http://data-processor:3000/report-check");
    expect(init).toMatchObject({
      method: "POST",
      headers: { authorization: "Bearer s", "content-type": "application/json" },
      body: JSON.stringify(QUESTION),
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(lines).toEqual([]);
    const unasked = { ...ANSWER, judgement: null, model: null };
    expect(await asked(Response.json(unasked)).check()).toEqual(unasked);
    for (const broken of [
      { score: 101 },
      { score: -1 },
      { group: "D" },
      { judgement: { plausible: "yes", concerns: [] } },
      { backing: { ...ANSWER.backing, state: "perhaps" } },
    ]) {
      const refused = asked(Response.json({ ...ANSWER, ...broken }));
      expect(await refused.check(), JSON.stringify(broken)).toBeNull();
      expect(refused.lines).toEqual([{ event: "signals.failed", errorCode: "signals.shape" }]);
    }
    expect(await asked(new TypeError("fetch failed")).check()).toBeNull();
  });

  test("is asked how likely the SI finds a report, and what it answers is checked", async () => {
    const { calls, estimate, lines } = asked(Response.json(ESTIMATE));
    expect(await estimate()).toEqual(ESTIMATE);
    const [url, init] = calls[0] as [string, RequestInit];
    expect(url).toBe("http://data-processor:3000/report-estimate");
    expect(init).toMatchObject({
      method: "POST",
      headers: { authorization: "Bearer s", "content-type": "application/json" },
      body: JSON.stringify(ESTIMATE_QUESTION),
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(lines).toEqual([]);
    const none = { ...ESTIMATE, estimate: null };
    expect(await asked(Response.json(none)).estimate()).toEqual(none);
    // No estimate says "surely".
    for (const percent of [0, 100]) {
      const refused = asked(Response.json({ ...ESTIMATE, estimate: { ...ESTIMATE.estimate, percent } }));
      expect(await refused.estimate(), String(percent)).toBeNull();
      expect(refused.lines).toEqual([{ event: "signals.failed", errorCode: "signals.shape" }]);
    }
    // A data-processor from before estimates does not know the address.
    const older = asked(new Response("no", { status: 404 }));
    expect(await older.estimate()).toBeNull();
    expect(older.lines).toEqual([{ event: "signals.refused", status: 404 }]);
  });

  test("with none, nothing is asked", async () => {
    expect(await signalsOff.after(0, SINCE)).toBeNull();
    expect(await signalsOff.check(QUESTION)).toBeNull();
    expect(await signalsOff.estimate(ESTIMATE_QUESTION)).toBeNull();
  });
});
