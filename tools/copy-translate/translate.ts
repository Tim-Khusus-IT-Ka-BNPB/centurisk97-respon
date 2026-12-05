// pnpm copy:translate <language> [key or prefix ...]: drafts src/copy/tr/<language>.json, the report
// pages' words in one of the offered languages, with the model and the key in .env. With names given
// only those keys are filled: a name ending in a dot is a prefix, any other is the key itself, so one
// task's words are translated without another's. Lines already in the file are kept, so a speaker's
// corrections stay. Each line must pass translationProblem() or it is left out and the page shows the
// Indonesian. A draft until a speaker of the language has read it (Q44).
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isTranslated, translationProblem } from "../../src/copy/translated.ts";
import { ask, modelFromEnv, NAMES } from "./model.ts";

const BATCH = 60;

const [language = "", ...only] = process.argv.slice(2);
const name = NAMES[language];
if (name === undefined) {
  process.stderr.write(`Usage: pnpm copy:translate <${Object.keys(NAMES).join("|")}> [key or prefix ...]\n`);
  process.exit(1);
}
const model = modelFromEnv();
const named = (key: string) =>
  only.length === 0 || only.some((one) => (one.endsWith(".") ? key.startsWith(one) : key === one));

const source: Record<string, string> = {};
for (const file of readdirSync("src/copy/id"))
  Object.assign(source, JSON.parse(readFileSync(join("src/copy/id", file), "utf8")));
const target = `src/copy/tr/${language}.json`;
const kept: Record<string, string> = existsSync(target) ? JSON.parse(readFileSync(target, "utf8")) : {};
const wanted = Object.keys(source).filter((key) => isTranslated(key) && kept[key] === undefined && named(key));

const SYSTEM = `You translate the interface of BNPB's disaster report service from Indonesian into ${name}, for residents of Indonesia reporting a disaster.
Rules: translate meaning only, add nothing, keep the register plain and polite. Keep every {placeholder} exactly as written. Keep every number exactly as written, as digits. Keep these unchanged: BNPB, BPBD, Respon Bencana, SI (Super Intelligence), RT, RW, 112, 117, Desa/Kel., Kec. Keep line breaks. Never say that a place or a person is safe. If a word has no good equivalent, keep the Indonesian word.
Answer with a JSON object of the same keys.`;

let added = 0;
const refused: string[] = [];
for (let at = 0; at < wanted.length; at += BATCH) {
  const keys = wanted.slice(at, at + BATCH);
  const translated = await ask(model, SYSTEM, Object.fromEntries(keys.map((key) => [key, source[key] as string])));
  if (typeof translated === "number") {
    process.stderr.write(`Batch ${at / BATCH + 1}: the model answered ${translated}\n`);
    continue;
  }
  for (const key of keys) {
    const line = translated[key] ?? "";
    if (translationProblem(source[key] as string, line) === null) {
      kept[key] = line;
      added += 1;
    } else refused.push(key);
  }
  process.stdout.write(`${Math.min(at + BATCH, wanted.length)} of ${wanted.length}\n`);
}
const ordered = Object.fromEntries([
  ["app.lang", language],
  ...Object.keys(source).flatMap((key) => (kept[key] === undefined ? [] : [[key, kept[key]]])),
]);
writeFileSync(target, `${JSON.stringify(ordered, null, 2)}\n`);
process.stdout.write(`${target}: ${added} lines added, ${refused.length} left in Indonesian\n`);
