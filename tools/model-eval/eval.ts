// pnpm model:eval [case id...] [--raw] (MODEL_NAME=... to try another model): sends each case in cases.ts to the model with the key in
// .env, through respon's own request and validation, and scores what the chat would keep. A guide
// for prompt changes, never part of the tests: it costs a call per case, three for a
// long one, and the answers vary.
import { readFileSync } from "node:fs";
import { httpModel } from "../../src/adapters/model/http.ts";
import { validateExtraction } from "../../src/domain/extraction.ts";
import type { FieldStates } from "../../src/domain/fieldState.ts";
import { FIELDS } from "../../src/domain/fields/catalogue.ts";
import { HAZARD_TYPE_IDS, subtypeChoices } from "../../src/domain/hazards.ts";
import { maskText } from "../../src/domain/masking.ts";
import { joinedAnswer, modelRequests } from "../../src/domain/modelRequest.ts";
import { templateParse, withWordGuesses } from "../../src/domain/templateParse.ts";
import { deadlineOf } from "../../src/services/modelCall.ts";
import { CASES, type EvalCase } from "./cases.ts";
import { COVERAGE } from "./coverage.ts";

const settings = Object.fromEntries(
  readFileSync(".env", "utf8")
    .split("\n")
    .flatMap((line) =>
      /^[A-Z_]+=/.test(line) ? [[line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]] : [],
    ),
);
if (!settings.MODEL_API_KEY) {
  process.stderr.write("No MODEL_API_KEY in .env\n");
  process.exit(1);
}
const model = httpModel({
  baseUrl: settings.MODEL_BASE_URL || "https://api.anthropic.com",
  // MODEL_NAME in the environment wins, to compare models without editing .env.
  name: process.env.MODEL_NAME || settings.MODEL_NAME || "claude-sonnet-5-5",
  apiKey: settings.MODEL_API_KEY,
});

const args = process.argv.slice(2);
const raw = args.includes("--raw");
const only = args.filter((arg) => !arg.startsWith("--"));
const ALL = [...CASES, ...COVERAGE];
const cases = only.length === 0 ? ALL : ALL.filter((one) => only.includes(one.id));

// What no case asks the model for: an option, a count or name, or a subtype. Not knowing and a free
// "other" are never the model's to pick.
const wanted = new Set(
  ALL.flatMap((one) => [
    ...Object.entries(one.expect.fields ?? {}).flatMap(([field, want]) =>
      Array.isArray(want) ? want.map((id) => `${field}.${id}`) : [field],
    ),
    ...(one.expect.absent ?? []).map((field) => `${field}`),
    `${one.expect.hazard}.${one.expect.subtype}`,
  ]),
);
const uncovered = [
  ...FIELDS.flatMap((field) =>
    "options" in field && (field.kind === "choice" || field.kind === "multiChoice")
      ? field.options.filter((o) => o.id !== "unknown" && o.id !== "other").map((o) => `${field.id}.${o.id}`)
      : field.kind === "count" || field.kind === "text"
        ? [field.id]
        : [],
  ),
  ...HAZARD_TYPE_IDS.filter((id) => id !== "other").flatMap((id) =>
    subtypeChoices(id)
      .filter((sub) => sub !== "unknown")
      .map((sub) => `${id}.${sub}`),
  ),
].filter((key) => !wanted.has(key));
if (uncovered.length > 0) process.stdout.write(`not covered by any case: ${uncovered.join(", ")}\n`);

type Check = { readonly kind: string; readonly ok: boolean; readonly detail: string };

// What the validated extraction holds for a field, in the shape the case states it.
function heldValue(held: unknown): number | string | readonly string[] | undefined {
  const one = held as { kind?: string; count?: number; text?: string; optionIds?: readonly string[] } | undefined;
  if (one?.kind === "count") return one.count;
  if (one?.kind === "text") return one.text;
  if (one?.optionIds) return one.optionIds;
  return undefined;
}

function fieldCheck(field: string, want: number | string | readonly string[], held: unknown): Check {
  const got = heldValue(held);
  const shown = JSON.stringify(got);
  if (typeof want === "number") return { kind: "count", ok: got === want, detail: `${field}=${want} got ${shown}` };
  if (Array.isArray(want)) {
    const ok = Array.isArray(got) && want.every((id) => got.includes(id));
    return { kind: "multi", ok, detail: `${field}⊇${JSON.stringify(want)} got ${shown}` };
  }
  if (Array.isArray(got)) return { kind: "choice", ok: got[0] === want, detail: `${field}=${want} got ${shown}` };
  const ok = typeof got === "string" && got.toLowerCase().includes(String(want).toLowerCase());
  return { kind: "text", ok, detail: `${field}~${want} got ${shown}` };
}

async function run(one: EvalCase) {
  const answered = (one.answered ?? []).map((id) => [id, { state: "confirmedUnknown", origin: "tappedOption" }]);
  const states: FieldStates = {
    ...Object.fromEntries(answered),
    ...(one.hazardType && { hazardType: { state: "value", value: one.hazardType, origin: "tappedOption" } }),
  };
  const masked = (text: string) => maskText(text, { name: null, number: null });
  const message = masked(one.message);
  const started = performance.now();
  // As the chat asks: a long story in parts, each within its time.
  const requests = modelRequests(message, states, (one.earlier ?? []).map(masked));
  const signal = AbortSignal.timeout(deadlineOf(requests));
  const answers = await Promise.all(requests.map((request) => model.extract(request, signal)));
  const output = answers.some(Boolean) ? joinedAnswer(answers, () => templateParse(message)) : null;
  const ms = Math.round(performance.now() - started);
  // With what code hears in the words, as the chat does.
  const read = output ? withWordGuesses(output, message) : output;
  const extraction = validateExtraction(read, message, one.hazardType) as ReturnType<typeof validateExtraction> & {
    readonly indonesian?: string | null;
  };
  const checks: Check[] = [];
  const { expect } = one;
  const top = extraction.hazardGuesses[0];
  if (expect.hazard)
    checks.push({ kind: "hazard", ok: top?.hazardType === expect.hazard, detail: `hazard ${top?.hazardType}` });
  if (expect.subtype)
    checks.push({ kind: "subtype", ok: top?.subtype === expect.subtype, detail: `subtype ${top?.subtype}` });
  for (const [field, want] of Object.entries(expect.fields ?? {}))
    checks.push(fieldCheck(field, want, (extraction.fields as Record<string, unknown>)[field]));
  for (const field of expect.exact ?? []) {
    const want = [...((expect.fields?.[field] ?? []) as readonly string[])].sort();
    const got = heldValue((extraction.fields as Record<string, unknown>)[field]);
    const ok = Array.isArray(got) && JSON.stringify([...got].sort()) === JSON.stringify(want);
    checks.push({ kind: "exact", ok, detail: `${field} only ${JSON.stringify(want)} got ${JSON.stringify(got)}` });
  }
  for (const field of expect.absent ?? [])
    checks.push({
      kind: "absent",
      ok: !(field in extraction.fields),
      detail: `${field} must stay empty, got ${JSON.stringify(heldValue((extraction.fields as Record<string, unknown>)[field]))}`,
    });
  for (const [field, want] of Object.entries(expect.orNone ?? {})) {
    const got = heldValue((extraction.fields as Record<string, unknown>)[field]);
    checks.push({
      kind: "orNone",
      ok: got === undefined || got === want,
      detail: `${field}=${want} or none, got ${got}`,
    });
  }
  if (expect.lifeAtRisk !== undefined)
    checks.push({
      kind: "life",
      ok: extraction.lifeAtRisk === expect.lifeAtRisk,
      detail: `life ${extraction.lifeAtRisk}`,
    });
  if (expect.correction !== undefined)
    checks.push({
      kind: "correction",
      ok: extraction.correction === expect.correction,
      detail: `correction ${extraction.correction}`,
    });
  if (expect.place !== undefined)
    checks.push({ kind: "place", ok: extraction.place === expect.place, detail: `place ${extraction.place}` });
  if (expect.topic)
    checks.push({ kind: "topic", ok: extraction.topic === expect.topic, detail: `topic ${extraction.topic}` });
  for (const word of expect.indonesian ?? [])
    checks.push({
      kind: "translation",
      ok: (extraction.indonesian ?? "").toLowerCase().includes(word),
      detail: `translation has "${word}": ${JSON.stringify(extraction.indonesian ?? null)}`,
    });
  for (const word of expect.notIndonesian ?? [])
    checks.push({
      kind: "translation",
      ok: !JSON.stringify([extraction.indonesian, extraction.fields]).toLowerCase().includes(word),
      detail: `translation without "${word}": ${JSON.stringify(extraction.indonesian ?? null)}`,
    });
  return { one, ms, checks, output, answered: output !== null };
}

const results = [];
for (let at = 0; at < cases.length; at += 4)
  results.push(...(await Promise.all(cases.slice(at, at + 4).map((one) => run(one)))));

const totals = new Map<string, { ok: number; all: number }>();
for (const { one, ms, checks, output, answered } of results) {
  const failed = checks.filter((check) => !check.ok);
  for (const check of checks) {
    const total = totals.get(check.kind) ?? { ok: 0, all: 0 };
    totals.set(check.kind, { ok: total.ok + (check.ok ? 1 : 0), all: total.all + 1 });
  }
  const mark = !answered ? "NO ANSWER" : failed.length === 0 ? "ok" : `${failed.length} wrong`;
  process.stdout.write(`${one.id.padEnd(22)} ${one.language.padEnd(4)} ${String(ms).padStart(5)}ms  ${mark}\n`);
  for (const check of failed) process.stdout.write(`    - ${check.kind}: ${check.detail}\n`);
  // Of cases asked by name, the right ones too.
  if (raw && (failed.length > 0 || only.length > 0)) process.stdout.write(`    raw: ${JSON.stringify(output)}\n`);
}
let ok = 0;
let all = 0;
for (const [kind, total] of totals) {
  ok += total.ok;
  all += total.all;
  process.stdout.write(`${kind.padEnd(12)} ${total.ok}/${total.all}\n`);
}
process.stdout.write(`score        ${ok}/${all} (${Math.round((ok / all) * 100)}%)\n`);
const times = results.map(({ ms }) => ms).sort((a, b) => a - b);
const at = (part: number) => times[Math.min(times.length - 1, Math.floor(times.length * part))];
process.stdout.write(`time         median ${at(0.5)} ms, 95th percentile ${at(0.95)} ms, slowest ${at(1)} ms\n`);
